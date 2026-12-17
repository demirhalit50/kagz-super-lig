import { ClubFinanceSummarySchema } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { FinancePage } from "@/pages/FinancePage";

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

const ownId = mockUser.clubId!;

describe("finans uçları (mock)", () => {
  it("lig özeti herkese açık ama bloke tutarı içermez", async () => {
    const list = await api.listFinances();
    expect(list.length).toBeGreaterThan(1);
    for (const s of list) {
      expect(s).not.toHaveProperty("blocked");
      expect(ClubFinanceSummarySchema.safeParse({ ...s, blocked: 0 }).success).toBe(false);
    }
  });

  it("başka kulübün ayrıntısı 403", async () => {
    const other = (await api.listFinances()).find((s) => s.clubId !== ownId)!;
    await expect(api.getClubFinance({ params: { clubId: other.clubId } })).rejects.toMatchObject({
      status: 403,
    });
  });

  it("bütçe hareketlerin toplamıdır; kullanılabilir = bütçe − bloke", async () => {
    const d = await api.getClubFinance({ params: { clubId: ownId } });
    expect(d.transactions.reduce((s, t) => s + t.amount, 0)).toBe(d.summary.budget);
    expect(d.available).toBe(Math.max(0, d.summary.budget - d.blocked));
    const summary = (await api.listFinances()).find((s) => s.clubId === ownId)!;
    expect(summary).toEqual(d.summary);
  });

  it("açık artırmada önde olunan teklif bloke olur", async () => {
    const lot = (await api.getAuction()).lots.find((l) => l.highestBid === null)!;
    await api.placeBid({ params: { lotId: lot.id }, body: { amount: lot.basePrice } });
    const d = await api.getClubFinance({ params: { clubId: ownId } });
    expect(d.blocked).toBe(lot.basePrice);
    expect(d.available).toBe(d.summary.budget - lot.basePrice);
  });
});

describe("finans ekranı", () => {
  it("kendi kulübün ayrıntısı ve lig geneli görünür", async () => {
    const d = await api.getClubFinance({ params: { clubId: ownId } });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <FinancePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    // Özet sekmesi: gelir ve gider; hareketler, maaşlar ve lig kendi sekmesinde.
    expect(await screen.findByText(`${d.season}. sezon gelir ve gider`)).toBeTruthy();
    expect(screen.getAllByText(formatMoney(d.summary.budget)).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("meter").length).toBeGreaterThan(0);
    expect(screen.queryByRole("list", { name: "Oyuncu maaşları" })).toBeNull();
    const tabs = within(screen.getByRole("tablist", { name: "Finans bölümleri" }));

    fireEvent.click(tabs.getByRole("tab", { name: "Maaşlar" }));
    const wages = screen.getByRole("list", { name: "Oyuncu maaşları" });
    expect(within(wages).getAllByRole("link")).toHaveLength(d.wages.length);
    expect(within(wages).getAllByRole("link")[0]!.getAttribute("href")).toBe(
      `/players/${d.wages[0]!.playerId}`,
    );

    fireEvent.click(tabs.getByRole("tab", { name: "Hareketler" }));
    const tx = screen.getByRole("list", { name: "Bütçe hareketleri" });
    expect(within(tx).getAllByRole("listitem").length).toBe(Math.min(15, d.transactions.length));
    // Bütçe ve maaş tavanı her sekmede üstte durur.
    expect(screen.getAllByText(formatMoney(d.summary.budget)).length).toBeGreaterThan(0);

    fireEvent.click(tabs.getByRole("tab", { name: "Lig" }));
    const league = await screen.findByRole("list", { name: "Kulüplerin finansı" });
    const rows = within(league).getAllByRole("listitem");
    expect(rows.length).toBe((await api.listFinances()).length);
  });
});
