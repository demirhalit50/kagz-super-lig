import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { formatMoney, formatRemaining } from "@/lib/format";
import { rivalBid, setLotEndsAt } from "@/mocks/auction";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { AuctionPage } from "@/pages/AuctionPage";
import { parseAmount, quickBids } from "./auction-utils";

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

const state = () => api.getAuction();
/** Henüz teklif almamış ilk oyuncu. */
const freeLot = async (skip = 0) =>
  (await state()).lots.filter((l) => l.highestBid === null)[skip]!;
const bid = (lotId: string, amount: number) =>
  api.placeBid({ params: { lotId }, body: { amount } });

describe("açık artırma yardımcıları", () => {
  it("para ve süre biçimi", () => {
    expect(formatMoney(1_250_000)).toBe("€1,25 mn");
    expect(formatMoney(850_000)).toBe("€850 bin");
    expect(formatMoney(900)).toBe("€900");
    expect(formatRemaining(41 * 3600_000 + 12 * 60_000)).toBe("1 g 17 sa");
    expect(formatRemaining(2 * 3600_000 + 5 * 60_000)).toBe("2 sa 5 dk");
    expect(formatRemaining(9 * 60_000 + 5_000)).toBe("9:05");
    expect(formatRemaining(0)).toBe("Bitti");
  });

  it("tutar girdisi ve hızlı teklifler", () => {
    expect(parseAmount("1.250.000")).toBe(1_250_000);
    expect(parseAmount("€ 80 000")).toBe(80_000);
    expect(parseAmount("1,5")).toBeNull();
    expect(quickBids({ minNextBid: 80_000 }).map((q) => q.amount)).toEqual([
      80_000, 90_000, 100_000,
    ]);
  });
});

describe("teklif kuralları (mock)", () => {
  it("en yüksek teklif görünür, kimin verdiği görünmez; bloke ve geri dönüş", async () => {
    const lot = await freeLot();
    await expect(bid(lot.id, lot.basePrice - 1)).rejects.toMatchObject({
      status: 409,
      code: "bid_too_low",
      details: { minNextBid: lot.basePrice },
    });

    const res = await bid(lot.id, lot.basePrice);
    expect(res.lot).toMatchObject({ leading: true, highestBid: lot.basePrice, bidCount: 1 });
    expect(res.lot.winnerClubId).toBeNull();
    expect(res.finance).toMatchObject({ blocked: lot.basePrice, leadingCount: 1 });
    await expect(bid(lot.id, res.lot.minNextBid)).rejects.toMatchObject({
      code: "already_leading",
    });

    rivalBid(lot.id);
    const after = (await state()).lots.find((l) => l.id === lot.id)!;
    // Geçilen teklif kulübün kendi teklifi olarak kalır.
    expect(after).toMatchObject({ leading: false, bidCount: 2, myBid: lot.basePrice });
    expect(after.highestBid).toBe(Math.ceil(lot.basePrice * 1.05));
    expect(after).not.toHaveProperty("leaderClubId");
    expect((await state()).finance).toMatchObject({ blocked: 0, leadingCount: 0 });
  });

  it("son 10 dakikada gelen teklif süreyi 10 dakika uzatır", async () => {
    const lot = await freeLot();
    setLotEndsAt(lot.id, Date.now() + 60_000);
    const res = await bid(lot.id, lot.basePrice);
    const left = Date.parse(res.lot.endsAt) - Date.now();
    expect(left).toBeGreaterThan(9 * 60_000);
    expect(left).toBeLessThanOrEqual(10 * 60_000);
  });

  it("bütçe ve kadro sınırı", async () => {
    const lot = await freeLot();
    await expect(bid(lot.id, 50_000_000)).rejects.toMatchObject({ code: "insufficient_funds" });
    // Kadro 20; 5 oyuncuda önde olunca 6. teklif reddedilir.
    for (let i = 0; i < 5; i++) {
      const l = await freeLot(0);
      await bid(l.id, l.basePrice);
    }
    const sixth = await freeLot(0);
    await expect(bid(sixth.id, sixth.basePrice)).rejects.toMatchObject({ code: "squad_full" });
  });
});

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <AuctionPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("açık artırma ekranı", () => {
  it("oyuncu seçilir, teklif verilir, kart 'Öndesin' olur", async () => {
    const lot = await freeLot();
    renderPage();
    const name = `${lot.player.firstName} ${lot.player.lastName}`;
    fireEvent.click(await screen.findByRole("button", { name }));
    const form = screen.getByRole("form", { name: "Teklif" });
    expect(within(form).getByRole("textbox")).toHaveValue(
      new Intl.NumberFormat("tr-TR").format(lot.basePrice),
    );

    fireEvent.change(within(form).getByRole("textbox"), { target: { value: "1" } });
    expect(within(form).getByRole("button", { name: /Teklif ver/ })).toBeDisabled();
    fireEvent.click(within(form).getByRole("button", { name: /En düşük/ }));
    fireEvent.click(within(form).getByRole("button", { name: /Teklif ver/ }));

    await waitFor(() =>
      expect(within(screen.getByRole("button", { name })).getByLabelText("Öndesin")).toBeVisible(),
    );
    expect(within(form).getByText(/şu an öndesin/)).toBeInTheDocument();
    expect(screen.getByText(formatMoney(lot.basePrice), { selector: "dd" })).toBeInTheDocument();
  });

  it("Teklif verdiklerim: önde olunanlar ve geçilenler; geçilenler üstte ve sayılı", async () => {
    const ahead = await freeLot();
    const passed = await freeLot(1);
    await bid(ahead.id, ahead.basePrice);
    await bid(passed.id, passed.basePrice);
    rivalBid(passed.id);
    renderPage();
    await screen.findByRole("list", { name: "Havuz" });
    const filter = screen.getByRole("button", { name: /^Teklif verdiklerim/ });
    expect(filter).toHaveTextContent("1 oyuncuda teklifin geçildi");
    fireEvent.click(filter);
    const items = within(screen.getByRole("list", { name: "Havuz" })).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    // Transfer pazarı kartı (2026-12-21): durum kartın köşesinde simgeyle.
    expect(within(items[0]!).getByLabelText("Teklifin geçildi")).toBeInTheDocument();
    expect(items[0]).toHaveTextContent(passed.player.lastName);
    expect(within(items[1]!).getByLabelText("Öndesin")).toBeInTheDocument();
  });
});

describe("dalgalı havuz (mock)", () => {
  it("yalnızca açılmış dalganın oyuncuları görünür; sıradaki dalga saati gelir", async () => {
    const s = await state();
    const waves = s.auction!.waves!;
    expect(waves).toMatchObject({ total: 6, current: { number: 1 } });
    expect(Date.parse(waves.nextOpensAt!)).toBeGreaterThan(Date.now());
    expect(s.lots.length).toBeGreaterThan(0);
    expect(s.lots.every((l) => l.wave === 1)).toBe(true);
  });

  it("dönem açıkken konan oyuncu sıradaki dalgaya girer, diğer kulüplere henüz görünmez", async () => {
    const clubId = mockUser.clubId!;
    const club = await api.getClub({ params: { clubId } });
    const { lot } = await api.listPlayer({ params: { clubId, playerId: club.players[0]!.id } });
    expect(lot.wave).toBe(2);
    expect((await state()).lots.some((l) => l.id === lot.id)).toBe(true);
  });

  it("bitmiş oyuncular (eski dalga) listede görünmez", async () => {
    const [ended, open] = (await state()).lots;
    setLotEndsAt(ended!.id, Date.now() - 1000);
    renderPage();
    const list = await screen.findByRole("list", { name: "Havuz" });
    const name = (l: typeof ended) => `${l!.player.firstName} ${l!.player.lastName}`;
    expect(within(list).getByRole("button", { name: name(open) })).toBeInTheDocument();
    expect(within(list).queryByRole("button", { name: name(ended) })).toBeNull();
  });

  it("ekranda dalga şeridi ve oyuncu kartında dalga numarası", async () => {
    renderPage();
    const strip = await screen.findByRole("region", { name: "Dalgalar" });
    expect(within(strip).getByText("Dalga 1 / 6")).toBeInTheDocument();
    expect(within(strip).getByText(/Sıradaki dalga/)).toBeInTheDocument();
    // Dalga numarası seçilen oyuncunun ayrıntısında yazar.
    const list = screen.getByRole("list", { name: "Havuz" });
    fireEvent.click(within(list).getAllByRole("button")[0]!);
    expect(within(list).getAllByText(/Dalga 1/).length).toBeGreaterThan(0);
  });
});

it("transfer araması seçimi temizler ve MY sırası yalnız görünür oyuncuları kullanır", async () => {
  const lot = await freeLot();
  renderPage();
  const name = lot.player.firstName + " " + lot.player.lastName;
  fireEvent.click(await screen.findByRole("button", { name }));
  const search = screen.getByLabelText("Futbolcu ara");
  fireEvent.change(search, { target: { value: "zzz-olmayan-ad" } });
  expect(screen.queryByRole("form", { name: "Teklif" })).toBeNull();
  expect(screen.queryByRole("list", { name: "Havuz" })).toBeNull();
  fireEvent.change(search, { target: { value: name } });
  expect(screen.getByRole("button", { name })).toHaveAttribute("aria-pressed", "false");
  fireEvent.change(search, { target: { value: "" } });
  fireEvent.change(screen.getByLabelText("Oyuncuları sırala"), { target: { value: "ability" } });
  const all = (await state()).lots.map((l) => l.player);
  const scores = within(screen.getByRole("list", { name: "Havuz" }))
    .getAllByRole("button")
    .map(
      (b) =>
        all.find((p) => p.firstName + " " + p.lastName === b.getAttribute("aria-label"))!
          .currentAbility,
    );
  expect(scores).toEqual([...scores].sort((a, b) => b - a));
});
