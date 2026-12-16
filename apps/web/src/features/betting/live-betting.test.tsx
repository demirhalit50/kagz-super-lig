import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { matchClock, matchPeriods } from "@kagz/shared";
import { api } from "@/lib/api";
import { fixtures, getResult, LIVE_FIXTURE_ID, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { BettingPage } from "@/pages/BettingPage";

const realFetch = globalThis.fetch;
const server = setupServer(...handlers);
const live = fixtures.find((f) => f.id === LIVE_FIXTURE_ID)!;
const own = live.homeClubId === mockUser.clubId ? "home" : "away";
const ownWin = own === "home" ? "1" : "2";

beforeAll(() => {
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    realFetch(typeof input === "string" ? new URL(input, location.origin) : input, init),
  );
  server.listen({ onUnhandledRequest: "error" });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  live.status = "live";
  vi.useRealTimers();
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

const board = async () => (await api.getLiveBoard()).fixtures.find((f) => f.fixtureId === live.id)!;
const ownWinOdds = async () =>
  (await board()).markets
    .find((m) => m.market === "result")!
    .options.find((o) => o.pick === ownWin)!.odds;

describe("canlı iddia (mock)", () => {
  it("bülten: açık, düşük oranlar, kendi maçında yalnızca lehine; skor önden söylenmez", async () => {
    const f = await board();
    expect(f).toMatchObject({ open: true, ownMatch: true });
    const result = f.markets.find((m) => m.market === "result")!;
    // %60 oran: olasılık toplamı 1'in epey üstünde.
    expect(result.options.reduce((a, o) => a + 1 / o.odds, 0)).toBeGreaterThan(1.3);
    expect(result.options.find((o) => o.pick === ownWin)!.restricted).toBe(false);
    expect(result.options.find((o) => o.pick === "X")!.restricted).toBe(true);
    for (const m of f.markets.filter((x) => x.market === "totalGoals")) {
      expect(m.options.every((o) => o.restricted)).toBe(true);
    }
    // Gösterilen skor ekrandaki dakikayı aşmaz (gelecek gol önceden söylenmez).
    const events = getResult(live).events;
    const periods = matchPeriods(events);
    const goals = events.filter(
      (e) => e.type === "goal" && matchClock(e.t, periods).minute <= f.minute,
    );
    expect(f.score.home + f.score.away).toBeLessThanOrEqual(goals.length);
  });

  it("bahis: jeton düşer; oran düştüyse, aleyhine ve sınır dışı reddedilir", async () => {
    const before = (await api.getWallet()).balance;
    const odds = await ownWinOdds();
    const body = { fixtureId: live.id, market: "result" as const, pick: ownWin, stake: 50, odds };
    await expect(api.placeLiveBet({ body: { ...body, odds: odds + 1 } })).rejects.toMatchObject({
      code: "odds_changed",
    });
    await expect(api.placeLiveBet({ body: { ...body, pick: "X" } })).rejects.toMatchObject({
      code: "own_match_restricted",
    });
    await expect(api.placeLiveBet({ body: { ...body, stake: 5 } })).rejects.toMatchObject({
      code: "invalid_bet",
    });
    const bet = await api.placeLiveBet({ body });
    expect(bet).toMatchObject({ status: "open", stake: 50, payout: null });
    expect((await api.getWallet()).balance).toBe(before - 50);
  });

  it("maç bitince sonuçlanır, kazanırsa ödeme cüzdana", async () => {
    const odds = await ownWinOdds();
    await api.placeLiveBet({
      body: { fixtureId: live.id, market: "result", pick: ownWin, stake: 100, odds },
    });
    live.status = "played";
    const [bet] = await api.listLiveBets();
    const r = getResult(live).events;
    const end = r.findIndex((e) => e.type === "fullTime");
    const g = r.slice(0, end).filter((e) => e.type === "goal");
    const mine = g.filter((e) => e.side === own).length;
    const won = mine > g.length - mine;
    expect(bet!.status).toBe(won ? "won" : "lost");
    expect(bet!.payout).toBe(won ? Math.round(100 * bet!.odds) : 0);
  });

  it("80. dakikadan sonra kapanır", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(live.scheduledAt) + 28.5 * 60_000 });
    const f = await board();
    expect(f.minute).toBeGreaterThanOrEqual(80);
    expect(f.open).toBe(false);
  });
});

describe("canlı iddia arayüzü", () => {
  it("Canlı sekmesinden kendi galibiyetine bahis", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <BettingPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole("tab", { name: "Canlı" }, { timeout: 10_000 }));
    const card = await screen.findByRole("article", { name: /^Canlı:/ }, { timeout: 10_000 });
    const opt = within(card)
      .getAllByRole("button", { pressed: false })
      .find((b) => b.textContent?.startsWith(ownWin))!;
    fireEvent.click(opt);
    fireEvent.click(within(card).getByRole("button", { name: /Oyna/ }));
    expect(await within(card).findByText("Canlı bahis alındı.")).toBeTruthy();
    const mine = screen.getByRole("region", { name: "Canlı bahislerim" });
    expect(await within(mine).findByText("Bekliyor")).toBeTruthy();
  }, 30_000);
});
