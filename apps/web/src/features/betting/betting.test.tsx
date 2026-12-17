import type { BettingBoard, CouponPick } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { fixtures, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { BettingPage } from "@/pages/BettingPage";

const realFetch = globalThis.fetch;
const server = setupServer(...handlers);
const initialStatus = fixtures.map((f) => f.status);

beforeAll(() => {
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    realFetch(typeof input === "string" ? new URL(input, location.origin) : input, init),
  );
  server.listen({ onUnhandledRequest: "error" });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  fixtures.forEach((f, i) => (f.status = initialStatus[i]!));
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

/** Bültende kendi maçı olmayan bir maçın maç sonucu seçimi. */
const neutralPick = (board: BettingBoard, i = 0, pick = "1"): CouponPick => {
  const f = board.fixtures.filter((x) => !x.ownMatch)[i]!;
  return { fixtureId: f.fixtureId, market: "result", pick, banko: true };
};

describe("iddia (mock)", () => {
  it("cüzdan: başlangıç + kulübün galibiyet ve beraberlikleri", async () => {
    const w = await api.getWallet();
    const kinds = w.transactions.map((t) => t.kind);
    expect(kinds).toContain("start");
    const sum = w.transactions.reduce((a, t) => a + t.amount, 0);
    expect(w.balance).toBe(sum);
    for (const t of w.transactions) {
      if (t.kind === "matchWin") expect(t.amount).toBe(1500);
      if (t.kind === "matchDraw") expect(t.amount).toBe(1000);
      if (t.kind === "matchLoss") expect(t.amount).toBe(600);
    }
  });

  it("bülten: yalnızca sıradaki hafta, cömert oranlar, kendi maçında aleyhine seçim kapalı", async () => {
    const b = await api.getBettingBoard();
    expect(b.fixtures.length).toBeGreaterThan(0);
    expect(new Set(b.fixtures.map((f) => f.scheduledAt)).size).toBe(1);
    for (const f of b.fixtures) {
      const result = f.markets.find((m) => m.market === "result")!;
      // %10 cömert: olasılıkların toplamı ~1/1,1.
      const implied = result.options.reduce((a, o) => a + 1 / o.odds, 0);
      expect(implied).toBeGreaterThan(0.85);
      expect(implied).toBeLessThan(0.95);
      expect(
        f.markets.find((m) => m.market === "anytimeScorer")!.options[0]!.playerName,
      ).toBeTruthy();
    }
    const own = b.fixtures.find((f) => f.ownMatch)!;
    expect(own).toBeTruthy();
    const side = own.homeClubId === mockUser.clubId ? "1" : "2";
    const result = own.markets.find((m) => m.market === "result")!.options;
    expect(result.find((o) => o.pick === side)!.restricted).toBe(false);
    expect(result.find((o) => o.pick === "X")!.restricted).toBe(true);
    expect(
      own.markets.find((m) => m.market === "totalGoals")!.options.every((o) => o.restricted),
    ).toBe(true);
  });

  it("kupon: jeton düşer, kurallar sunucuda da denetlenir", async () => {
    const b = await api.getBettingBoard();
    const before = (await api.getWallet()).balance;
    const own = b.fixtures.find((f) => f.ownMatch)!;
    await expect(
      api.placeCoupon({ body: { stake: 100, picks: [{ ...neutralPick(b), banko: false }] } }),
    ).rejects.toMatchObject({ status: 400, code: "invalid_coupon" });
    await expect(
      api.placeCoupon({
        body: {
          stake: 100,
          picks: [{ fixtureId: own.fixtureId, market: "result", pick: "X", banko: true }],
        },
      }),
    ).rejects.toMatchObject({ status: 409, code: "own_match_restricted" });
    await expect(
      api.placeCoupon({
        body: { stake: 100, picks: [{ ...neutralPick(b), pick: "9-9" }] },
      }),
    ).rejects.toMatchObject({ status: 400, code: "invalid_coupon" });

    const c = await api.placeCoupon({
      body: { stake: 100, picks: [neutralPick(b, 0), { ...neutralPick(b, 1, "X"), banko: false }] },
    });
    expect(c.status).toBe("open");
    expect(c.guaranteedPayout).toBeCloseTo(100 * c.selections[0]!.odds, 0);
    expect((await api.getWallet()).balance).toBe(before - 100);
    expect(await api.listCoupons()).toHaveLength(1);
  });

  it("jeton yetmezse kupon oynanmaz", async () => {
    const b = await api.getBettingBoard();
    let balance = (await api.getWallet()).balance;
    while (balance >= 500) {
      await api.placeCoupon({ body: { stake: 500, picks: [neutralPick(b)] } });
      balance -= 500;
    }
    await expect(
      api.placeCoupon({ body: { stake: 500, picks: [neutralPick(b)] } }),
    ).rejects.toMatchObject({ status: 409, code: "insufficient_balance" });
  });

  it("maç oynanınca kupon sonuçlanır; kazanırsa ödeme cüzdana girer", async () => {
    const b = await api.getBettingBoard();
    const p = neutralPick(b);
    // Üç sonucu da ayrı kuponlarla oyna: biri mutlaka kazanır.
    for (const pick of ["1", "X", "2"]) {
      await api.placeCoupon({ body: { stake: 10, picks: [{ ...p, pick }] } });
    }
    fixtures.find((f) => f.id === p.fixtureId)!.status = "played";
    const coupons = await api.listCoupons();
    expect(coupons.filter((c) => c.status === "won")).toHaveLength(1);
    expect(coupons.filter((c) => c.status === "lost")).toHaveLength(2);
    const won = coupons.find((c) => c.status === "won")!;
    expect(won.payout).toBe(Math.floor(10 * won.selections[0]!.odds));
    const w = await api.getWallet();
    expect(w.transactions.some((t) => t.kind === "payout" && t.refId === won.id)).toBe(true);
  });
});

describe("iddia sayfası", () => {
  it("orana dokun → banko olarak kupona girer → kupon oynanır", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <BettingPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const cards = await screen.findAllByRole("article", {}, { timeout: 10_000 });
    const card = cards[cards.length - 1]!;
    const first = within(card)
      .getAllByRole("button", { pressed: false })
      .find((b) => !(b as HTMLButtonElement).disabled)!;
    fireEvent.click(first);
    expect(first.getAttribute("aria-pressed")).toBe("true");
    const slip = screen.getByRole("region", { name: "Kuponum" });
    expect(within(slip).getByRole("button", { name: "Banko" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    // Öbür pazarlar tek başlık altında; Gelişmiş sekmesi onun içinde.
    expect(within(card).getByText("Diğer pazarlar")).toBeTruthy();
    fireEvent.click(within(card).getByRole("tab", { name: "Gelişmiş" }));
    expect(within(card).getByText("Golü kim atar")).toBeTruthy();

    fireEvent.click(within(slip).getByRole("button", { name: /Kuponu oyna/ }));
    expect(await screen.findByText("Kupon oynandı. İyi şanslar!")).toBeTruthy();
    expect(await screen.findByText("Bekliyor")).toBeTruthy();
  }, 30_000);
});
