import { CupSchema, computeStandings } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { cup as mockCup, setCupProgress } from "@/mocks/cup";
import { MOCK_PASSWORD, clubs, fixturesWithScores, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { CupView, underdogText } from "./CupView";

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

const positions = () =>
  new Map(
    computeStandings(
      clubs.map((c) => c.id),
      fixturesWithScores(),
    ).map((r) => [r.clubId, r.position]),
  );

describe("lig kupası (mock)", () => {
  it("tüm takımlar 1. turda; galipler + 2 şanslı kaybeden çeyrek finalde", async () => {
    const cup = await api.getCup({ query: {} });
    expect(CupSchema.safeParse(cup).success).toBe(true);
    const [first, quarter, semi] = cup.rounds;
    expect(first!.ties).toHaveLength(6);
    const inFirst = first!.ties.flatMap((t) => [t.homeClubId, t.awayClubId]);
    expect(new Set(inFirst).size).toBe(clubs.length);
    const winners = first!.ties.map((t) => t.winnerClubId!);
    expect(first!.luckyLoserClubIds).toHaveLength(2);
    for (const id of first!.luckyLoserClubIds) expect(winners).not.toContain(id);
    expect(quarter!.drawn).toBe(true);
    expect(quarter!.ties.flatMap((t) => [t.homeClubId, t.awayClubId]).sort()).toEqual(
      [...winners, ...first!.luckyLoserClubIds].sort(),
    );
    expect(semi!.drawn).toBe(false);
    expect(cup.rules).toEqual({
      underdogGap: 4,
      underdogBonus: 0.5,
      extraTimeMinutes: 30,
      prizes: { roundWin: 500_000, runnerUp: 1_000_000, winner: 2_000_000 },
    });
  });

  it("ligde altta olan iç sahada; kupa ateşi yalnızca 4+ sıra farkta; beraberlik uzatma/penaltı", async () => {
    setCupProgress(4);
    const cup = await api.getCup({ query: {} });
    const pos = positions();
    expect(cup.rounds.map((r) => r.ties.length)).toEqual([6, 4, 2, 1]);
    expect(cup.championClubId).toBe(cup.rounds[3]!.ties[0]!.winnerClubId);
    for (const r of cup.rounds) {
      for (const t of r.ties) {
        const h = pos.get(t.homeClubId)!;
        const a = pos.get(t.awayClubId)!;
        expect(t.neutral).toBe(r.round === "final");
        if (!t.neutral) expect(h).toBeGreaterThanOrEqual(a);
        expect(t.underdogClubId !== null).toBe(Math.abs(h - a) >= 4);
        const s = t.score!;
        if (t.decidedBy === "penalties") {
          expect(s.home).toBe(s.away);
          expect(t.penalties!.home).not.toBe(t.penalties!.away);
        } else {
          expect(s.home).not.toBe(s.away);
          expect(t.penalties).toBeNull();
        }
      }
    }
  });

  it("kupa maçı maç ekranından açılır ve kupa olarak işaretli", async () => {
    const cup = await api.getCup({ query: {} });
    const tie = cup.rounds[0]!.ties[0]!;
    const m = await api.getMatch({ params: { fixtureId: tie.fixtureId } });
    expect(m.fixture.competition).toBe("cup");
    expect(m.fixture.status).toBe("played");
    // Kupa maçları lig fikstüründe ve puan tablosunda yok.
    const league = await api.listFixtures();
    expect(league.some((f) => f.competition === "cup")).toBe(false);
  });
});

describe("kupa takım sayısından bağımsız (mock kura)", () => {
  const rules = {
    underdogGap: 4,
    underdogBonus: 0.5,
    extraTimeMinutes: 30,
    prizes: { roundWin: 1, runnerUp: 1, winner: 1 },
  };
  it.each([
    [13, 6, 1, 4],
    [20, 10, 0, 5],
    [12, 6, 0, 4],
  ])("%i takım: 1. turda %i maç, %i bay, %i tur", (n, ties, byes, rounds) => {
    setCupProgress(0);
    const ids = Array.from({ length: n }, (_, i) => `t-${i + 1}`);
    const c = mockCup(rules, ids);
    expect(c.rounds).toHaveLength(rounds);
    const first = c.rounds[0]!;
    expect(first.ties).toHaveLength(ties);
    expect(first.byeClubIds).toHaveLength(byes);
    const seen = [...first.ties.flatMap((t) => [t.homeClubId, t.awayClubId]), ...first.byeClubIds];
    expect(new Set(seen).size).toBe(n);
    expect(c.rounds.at(-1)!.round).toBe("final");
  });
});

describe("kupa ekranı", () => {
  it("turlar, şanslı kaybedenler ve kural özeti görünür", async () => {
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter>
          <CupView />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const first = await screen.findByRole("region", { name: "1. tur" });
    expect(within(first).getAllByRole("link")).toHaveLength(6);
    expect(within(first).getByText(/Şanslı kaybeden:/)).toBeTruthy();
    expect(
      within(screen.getByRole("region", { name: "Çeyrek final" })).getAllByRole("link"),
    ).toHaveLength(4);
    expect(
      within(screen.getByRole("region", { name: "Yarı final" })).getByText(/Kura önceki tur/),
    ).toBeTruthy();
    expect(screen.getByText(/Beraberlikte 30 dakika uzatma/)).toBeTruthy();
  });

  it("kupa ateşi: kilitlenmemiş maçta o anki sıraya göre", () => {
    expect(underdogText({ status: "scheduled" }, "Kuzey")).toBe(
      "Kupa ateşi: Kuzey (şu anki sıraya göre)",
    );
    expect(underdogText({ status: "locked" }, "Kuzey")).toBe("Kupa ateşi: Kuzey");
    expect(underdogText({ status: "played" }, "Kuzey")).toBe("Kupa ateşi: Kuzey");
  });
});
