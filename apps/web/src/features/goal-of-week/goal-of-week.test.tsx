import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { SHOT_KMH_MAX, shotReadings, toShotSpeedEvent } from "@kagz/shared";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { fixtures, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { weekStart } from "@/mocks/goal-of-week";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { HardestShotCard } from "./HardestShotCard";
import { GoalOfWeekPage } from "@/pages/GoalOfWeekPage";
import { PlayerPage } from "@/pages/PlayerPage";

const realFetch = globalThis.fetch;
const server = setupServer(...handlers);
beforeAll(() => {
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    realFetch(typeof input === "string" ? new URL(input, location.origin) : input, init),
  );
  server.listen({ onUnhandledRequest: "error" });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => {
  resetMockSession();
  server.close();
  vi.unstubAllGlobals();
});
beforeEach(async () => {
  resetMockSession();
  await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
});

/** Sonraki haftanın ilk maçını başlamış sayar (oylama kapanır); geri almak için döner. */
function closeCurrentWeek(from: string) {
  const next = fixtures.filter((f) => weekStart(f.scheduledAt) > from);
  const first = next.reduce((a, b) =>
    Date.parse(a.scheduledAt) <= Date.parse(b.scheduledAt) ? a : b,
  );
  const prev = first.status;
  first.status = "locked";
  return () => {
    first.status = prev;
  };
}

describe("haftanın en sert şutu (mock)", () => {
  it("bitmiş haftanın lig maçından; maç kaydındaki okumayla aynı ve ondan hızlısı yok", async () => {
    const { current, hardestShot } = await api.getGoalOfWeek();
    expect(hardestShot).toMatchObject({ season: current!.season, week: current!.week });
    const week = fixtures.filter(
      (f) => f.status === "played" && weekStart(f.scheduledAt) === current!.from,
    );
    expect(week.map((f) => f.id)).toContain(hardestShot!.fixtureId);
    const all = [];
    for (const f of week) {
      const m = await api.getMatch({ params: { fixtureId: f.id } });
      all.push(...shotReadings(m.events.map(toShotSpeedEvent), m.shotPowers));
    }
    expect(Math.max(...all.map((r) => r.kmh ?? 0))).toBe(hardestShot!.kmh);
    expect(hardestShot!.kmh).toBeLessThanOrEqual(SHOT_KMH_MAX);
  });

  it("kart: oyuncu, hız, mesafe ve izle bağlantısı; şut yoksa kart yok", async () => {
    const { hardestShot } = await api.getGoalOfWeek();
    const view = render(
      <MemoryRouter>
        <HardestShotCard shot={{ ...hardestShot!, outcome: "save" }} clubs={new Map()} />
      </MemoryRouter>,
    );
    const card = screen.getByRole("region", { name: "Haftanın en sert şutu" });
    expect(card).toHaveTextContent(hardestShot!.playerName);
    expect(card).toHaveTextContent(`${hardestShot!.kmh} km/sa`);
    expect(card).toHaveTextContent(`${hardestShot!.meters} m`);
    expect(within(card).getByRole("link", { name: "Şutu izle" })).toHaveAttribute(
      "href",
      expect.stringContaining(`/matches/${hardestShot!.fixtureId}?t=`),
    );
    view.rerender(
      <MemoryRouter>
        <HardestShotCard shot={null} clubs={new Map()} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("region")).toBeNull();
  });
});

describe("haftanın golü (mock)", () => {
  it("haftanın en zor 5 golü aday; oylar gizli; penaltı ve kendi kalesine yok", async () => {
    const { current, winners } = await api.getGoalOfWeek();
    expect(current).not.toBeNull();
    expect(current!.status).toBe("open");
    expect(current!.candidates).toHaveLength(5);
    expect(current!.candidates.every((c) => c.votes === null)).toBe(true);
    const d = current!.candidates.map((c) => c.difficulty);
    expect([...d].sort((a, b) => b - a)).toEqual(d);
    expect(current!.totalVotes).toBeNull();
    expect(winners).toEqual([]);
  });

  it("oy verilir, değiştirilir; kendi takımının golüne verilemez", async () => {
    const { current } = await api.getGoalOfWeek();
    const w = current!;
    const others = w.candidates.filter((c) => c.clubId !== mockUser.clubId);
    const body = (candidateId: string) => ({ season: w.season, week: w.week, candidateId });
    expect((await api.voteGoalOfWeek({ body: body(others[0]!.id) })).myVoteId).toBe(others[0]!.id);
    expect((await api.voteGoalOfWeek({ body: body(others[1]!.id) })).myVoteId).toBe(others[1]!.id);
    const own = w.candidates.find((c) => c.clubId === mockUser.clubId);
    if (own) {
      await expect(api.voteGoalOfWeek({ body: body(own.id) })).rejects.toMatchObject({
        status: 409,
        code: "own_club_goal",
      });
    }
    await expect(api.voteGoalOfWeek({ body: body("yok") })).rejects.toMatchObject({
      status: 404,
      code: "not_candidate",
    });
  });

  it("sonraki hafta başlayınca kapanır: oylar açıklanır, kazanan belli, oy verilemez", async () => {
    const open = (await api.getGoalOfWeek()).current!;
    const pick = open.candidates.find((c) => c.clubId !== mockUser.clubId)!;
    await api.voteGoalOfWeek({
      body: { season: open.season, week: open.week, candidateId: pick.id },
    });
    const restore = closeCurrentWeek(open.from);
    try {
      const { current, winners } = await api.getGoalOfWeek();
      expect(current!.status).toBe("closed");
      expect(current!.totalVotes).toBe(current!.candidates.reduce((s, c) => s + (c.votes ?? 0), 0));
      expect(current!.candidates.find((c) => c.id === pick.id)!.votes).toBeGreaterThan(0);
      const max = Math.max(...current!.candidates.map((c) => c.votes!));
      const winner = current!.candidates.find((c) => c.id === current!.winnerId)!;
      expect(winner.votes).toBe(max);
      expect(winners[0]).toMatchObject({ week: open.week, candidate: { id: winner.id } });
      await expect(
        api.voteGoalOfWeek({
          body: { season: open.season, week: open.week, candidateId: pick.id },
        }),
      ).rejects.toMatchObject({ status: 409, code: "voting_closed" });
    } finally {
      restore();
    }
  });
});

describe("Haftanın golü ekranı", () => {
  const renderPage = () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/goal-of-week"]}>
          <GoalOfWeekPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  };

  it("adaylar listelenir, oy verilir, kendi golü kilitli", async () => {
    renderPage();
    const list = await screen.findByRole("list", { name: "Adaylar" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(5);
    const { current } = await api.getGoalOfWeek();
    const idx = current!.candidates.findIndex((c) => c.clubId !== mockUser.clubId);
    fireEvent.click(within(items[idx]!).getByRole("button", { name: /Oy ver/ }));
    expect(await within(items[idx]!).findByText("Oyun burada")).toBeTruthy();
    const ownIdx = current!.candidates.findIndex((c) => c.clubId === mockUser.clubId);
    if (ownIdx >= 0) {
      expect(within(items[ownIdx]!).getByText("Kendi golün")).toBeTruthy();
    }
    expect(screen.getByText(/Oylar kapanınca açıklanır/)).toBeTruthy();
  });

  it("kapanan haftada oy sayıları ve kazanan görünür", async () => {
    const open = (await api.getGoalOfWeek()).current!;
    const restore = closeCurrentWeek(open.from);
    try {
      renderPage();
      expect(await screen.findByText("Kazanan")).toBeTruthy();
      expect(screen.queryAllByRole("button", { name: /Oy ver/ })).toHaveLength(0);
      expect(screen.getAllByText(/oy$/).length).toBeGreaterThan(0);
    } finally {
      restore();
    }
  });
});

describe("Oyuncu profili", () => {
  it("kazanan golün sahibi profilinde haftanın golü rozeti görünür", async () => {
    const open = (await api.getGoalOfWeek()).current!;
    const restore = closeCurrentWeek(open.from);
    try {
      const { winners } = await api.getGoalOfWeek();
      const w = winners[0]!;
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={[`/players/${w.candidate.playerId}`]}>
            <Routes>
              <Route path="/players/:playerId" element={<PlayerPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
      const link = await screen.findByRole("link", { name: `${w.week}. haftanın golü` });
      expect(link.getAttribute("href")).toBe(
        `/matches/${w.candidate.fixtureId}?t=${Math.max(0, Math.floor(w.candidate.t) - 12)}`,
      );
    } finally {
      restore();
    }
  });
});
