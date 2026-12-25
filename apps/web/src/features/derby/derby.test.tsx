import { RivalriesSchema, rivalryKey } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, clubs, mockUser } from "@/mocks/data";
import { nextFixture } from "@/mocks/condition";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { MatchTile } from "@/features/fixtures/MatchTiles";
import { RivalryCard } from "./Derby";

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
  server.close();
  vi.unstubAllGlobals();
});
beforeEach(async () => {
  resetMockSession();
  await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
});

const clubId = mockUser.clubId!;
const next = nextFixture(clubId)!;
const nextKey = rivalryKey(next.homeClubId, next.awayClubId);

describe("derbi uçları (mock)", () => {
  it("kural sayıları ve puanlar: kalemlerin toplamı gerginlik, eşikte derbi", async () => {
    const r = await api.listRivalries();
    expect(RivalriesSchema.safeParse(r).success).toBe(true);
    expect(r.rules).toEqual({ threshold: 10, attendanceBonus: 0.15, cardMultiplier: 1.25 });
    for (const x of r.rivalries) {
      expect(x.tension).toBeGreaterThan(0);
      expect(x.derby).toBe(x.tension >= 10);
      if (x.recent.length < 10) {
        expect(x.tension).toBe(x.recent.reduce((s, e) => s + e.points, 0));
      }
      for (const e of x.recent) {
        const per = { redCard: 3, closeResult: 1, lateGoal: 1, thrashing: 3 };
        if (e.reason in per) expect(e.points).toBe(e.count * per[e.reason as keyof typeof per]);
        // Sarı kart 0 puan: kalem yazılmaz.
        expect(e.reason).not.toBe("yellowCard");
      }
    }
    const mine = r.rivalries.find((x) => rivalryKey(...x.clubIds) === nextKey)!;
    expect(mine.derby).toBe(true);
    // Oynanmış maçlardan gelen kalemler de var (kart ya da skor).
    expect(r.rivalries.some((x) => x.recent.some((e) => e.fixtureId !== null))).toBe(true);
  });

  it("basında rakibe sert ya da trol cevap +1 gerginlik", async () => {
    const before = (await api.listRivalries()).rivalries.find(
      (x) => rivalryKey(...x.clubIds) === nextKey,
    )!.tension;
    const pc = (await api.getPressConference({ params: { clubId } }))!;
    for (const [i, tone] of (["harsh", "troll", "calm"] as const).entries()) {
      await api.answerPressQuestion({
        params: { clubId },
        body: { fixtureId: pc.fixtureId, questionId: pc.questions[i]!.id, tone },
      });
    }
    const after = (await api.listRivalries()).rivalries.find(
      (x) => rivalryKey(...x.clubIds) === nextKey,
    )!;
    expect(after.tension).toBe(before + 2);
    expect(after.recent[0]).toMatchObject({ reason: "pressRemark", points: 2, count: 2 });
  });
});

describe("derbi ekranları", () => {
  const wrap = (ui: React.ReactNode) =>
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter>{ui}</MemoryRouter>
      </QueryClientProvider>,
    );

  it("kulübün rekabetlerinde derbi işaretli; fikstürde DERBİ rozeti", async () => {
    wrap(
      <>
        <RivalryCard clubId={clubId} clubs={clubs} />
        <MatchTile fixture={next} clubs={new Map(clubs.map((c) => [c.id, c]))} />
      </>,
    );
    const list = await screen.findByRole("list", { name: "Rekabetler" });
    const opponentId = next.homeClubId === clubId ? next.awayClubId : next.homeClubId;
    const opponent = clubs.find((c) => c.id === opponentId)!;
    const row = within(list).getByText(opponent.name).closest("li")!;
    expect(within(row).getByText("DERBİ")).toBeTruthy();
    expect(within(row).getByRole("progressbar", { name: "Gerginlik" })).toBeTruthy();
    expect(within(row).getByText("Geçen sezondan (yarısı)")).toBeTruthy();
    const fixtureLink = screen.getByRole("link", { name: new RegExp(opponent.name) });
    expect(within(fixtureLink).getByText("DERBİ")).toBeTruthy();
  });
});
