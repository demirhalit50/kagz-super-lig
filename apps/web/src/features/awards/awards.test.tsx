import { AWARD_KINDS, type AwardCandidate } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { statLine } from "@/features/awards/Awards";
import { api } from "@/lib/api";
import { setAwardsRevealed } from "@/mocks/awards";
import { fixtures, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { AwardsPage } from "@/pages/AwardsPage";
import { PlayerPage } from "@/pages/PlayerPage";

const realFetch = globalThis.fetch;
const server = setupServer(...handlers);
const initialStatus = fixtures.map((f) => f.status);
/** Ligi bitmiş sayar (bütün lig maçları oynanmış). */
const finishLeague = () => fixtures.forEach((f) => (f.status = "played"));
const restoreLeague = () => fixtures.forEach((f, i) => (f.status = initialStatus[i]!));

beforeAll(() => {
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    realFetch(typeof input === "string" ? new URL(input, location.origin) : input, init),
  );
  server.listen({ onUnhandledRequest: "error" });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  restoreLeague();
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

const get = () => api.getSeasonAwards({ query: {} });

describe("sezon sonu ödülleri (mock)", () => {
  it("lig sürerken oylama yok", async () => {
    const a = await get();
    expect(a.status).toBe("notStarted");
    expect(a.awards).toEqual([]);
    expect(a.championClubId).toBeNull();
    await expect(
      api.voteAward({ body: { season: a.season, kind: "kurdondor", candidateId: "x" } }),
    ).rejects.toMatchObject({ status: 409, code: "voting_closed" });
  });

  it("lig bitince dört ödülde adaylar; oylar gizli; kurallara uyuyor", async () => {
    finishLeague();
    const a = await get();
    expect(a.status).toBe("voting");
    expect(a.closesAt).not.toBeNull();
    expect(a.championClubId).not.toBeNull();
    expect(a.awards.map((x) => x.kind)).toEqual([...AWARD_KINDS]);
    const byKind = Object.fromEntries(a.awards.map((x) => [x.kind, x]));
    expect(byKind.kurdondor!.candidates).toHaveLength(5);
    const ratings = byKind.kurdondor!.candidates.map((c) => c.averageRating!);
    expect([...ratings].sort((x, y) => y - x)).toEqual(ratings);
    expect(byKind.youngPlayer!.candidates.every((c) => c.age <= a.rules.youngMaxAge)).toBe(true);
    expect(byKind.puskas!.candidates.length).toBeGreaterThan(0);
    expect(byKind.puskas!.candidates.every((c) => c.goal !== null)).toBe(true);
    expect(byKind.flop!.candidates.every((c) => c.transferFee !== null)).toBe(true);
    for (const x of a.awards) {
      expect(x.totalVotes).toBeNull();
      expect(x.candidates.every((c) => c.votes === null)).toBe(true);
    }
  }, 60_000);

  it("oy verilir ve değiştirilir; kendi oyuncusuna oy yok; tören açıklanınca kazanan belli", async () => {
    finishLeague();
    const a = await get();
    const k = a.awards.find((x) => x.kind === "kurdondor")!;
    const others = k.candidates.filter((c) => c.clubId !== mockUser.clubId);
    const vote = (candidateId: string, kind = "kurdondor" as const) =>
      api.voteAward({ body: { season: a.season, kind, candidateId } });
    expect((await vote(others[0]!.id)).awards[0]!.myVoteId).toBe(others[0]!.id);
    expect((await vote(others[1]!.id)).awards[0]!.myVoteId).toBe(others[1]!.id);
    const own = a.awards.flatMap((x) =>
      x.candidates.filter((c) => c.clubId === mockUser.clubId).map((c) => ({ x, c })),
    )[0];
    if (own) {
      await expect(
        api.voteAward({ body: { season: a.season, kind: own.x.kind, candidateId: own.c.id } }),
      ).rejects.toMatchObject({ status: 409, code: "own_club_player" });
    }
    await expect(vote("yok")).rejects.toMatchObject({ status: 404, code: "not_candidate" });

    setAwardsRevealed(true);
    const r = await get();
    expect(r.status).toBe("revealed");
    for (const x of r.awards) {
      if (x.candidates.length === 0) continue;
      const max = Math.max(...x.candidates.map((c) => c.votes!));
      expect(x.candidates.find((c) => c.id === x.winnerId)!.votes).toBe(max);
      expect(x.totalVotes).toBe(x.candidates.reduce((s, c) => s + c.votes!, 0));
    }
    expect(r.awards[0]!.candidates.find((c) => c.id === others[1]!.id)!.votes).toBeGreaterThan(0);
    await expect(vote(others[0]!.id)).rejects.toMatchObject({
      status: 409,
      code: "voting_closed",
    });
  }, 60_000);
});

const renderAt = (path: string) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/awards" element={<AwardsPage />} />
          <Route path="/players/:playerId" element={<PlayerPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

describe("Ödül ekranı", () => {
  it("lig sürerken ödüller ve kurallar anlatılır", async () => {
    renderAt("/awards");
    expect(await screen.findByText(/sezon sürüyor/)).toBeTruthy();
    expect(screen.getByText("Kürdon'dor")).toBeTruthy();
    expect(screen.getByText(/%25 ihtimalle \+3/)).toBeTruthy();
  });

  it("oylamada oy verilir; törende kazananlar ve oyuncu rozeti görünür", async () => {
    finishLeague();
    const { unmount } = renderAt("/awards");
    const list = await screen.findByRole(
      "list",
      { name: "Kürdon'dor adayları" },
      { timeout: 20_000 },
    );
    const btn = within(list).getAllByRole("button", { name: /oy ver/i })[0]!;
    fireEvent.click(btn);
    expect(await within(list).findByText("Oyun burada")).toBeTruthy();
    unmount();

    setAwardsRevealed(true);
    const r = await get();
    const k = r.awards.find((x) => x.kind === "kurdondor")!;
    const winner = k.candidates.find((c) => c.id === k.winnerId)!;
    const view = renderAt("/awards");
    expect(await screen.findByLabelText("Tören özeti")).toBeTruthy();
    expect(screen.getAllByText("Kazanan").length).toBeGreaterThan(0);
    expect(screen.queryAllByRole("button", { name: /oy ver/i })).toHaveLength(0);
    view.unmount();

    renderAt(`/players/${winner.playerId}`);
    expect(await screen.findByRole("link", { name: `${r.season}. sezon Kürdon'dor` })).toBeTruthy();
  }, 60_000);
});

describe("aday satırı", () => {
  const puskas = (goal: AwardCandidate["goal"]): AwardCandidate => ({
    id: "c1",
    playerId: "p1",
    playerName: "Ali Yılmaz",
    clubId: "k1",
    age: 24,
    matches: 30,
    averageRating: 7.1,
    transferFee: null,
    goal,
    votes: null,
  });

  it("Puskás golünün dakikası; eklenen sürede 90+2'", () => {
    const goal = { fixtureId: "f1", week: 7, t: 1500, minute: 26, difficulty: 81 };
    expect(statLine(puskas(goal))).toBe("24 yaş · 30 maç · ort. 7,1 · 7. hafta, 26', zorluk 81");
    expect(statLine(puskas({ ...goal, t: 5520, minute: 90, added: 2 }))).toContain(
      "7. hafta, 90+2', zorluk 81",
    );
  });
});
