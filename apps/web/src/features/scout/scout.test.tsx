import { ClubScoutSchema, ScoutPublicSchema } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { scoutOutlook } from "@/mocks/scout";
import { ScoutPage } from "@/pages/ScoutPage";
import { ScoutOutlookCard } from "./ScoutOutlook";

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
const freeLot = async () => (await api.getScoutAuction()).lots.find((l) => l.highestBid === null)!;

describe("yetenek avcısı uçları (mock)", () => {
  it("avcılar herkese açık; maaş ve sözleşme yok", async () => {
    const list = await api.listScouts();
    expect(list.length).toBeGreaterThan(1);
    for (const s of list) {
      expect(s).not.toHaveProperty("salary");
      expect(ScoutPublicSchema.safeParse({ ...s, salary: 1 }).success).toBe(false);
    }
  });

  it("gençlerin kalitesi avcının yeteneğiyle artar; avcısız en zayıf seviye", () => {
    expect(scoutOutlook(null, 3)).toEqual({
      averagePotential: 52,
      wonderkidChance: 0.01,
      intakeCount: 3,
    });
    expect(scoutOutlook(20, 3)).toMatchObject({ averagePotential: 65, wonderkidChance: 0.05 });
    expect(scoutOutlook(10, 3).averagePotential).toBeGreaterThan(52);
    expect(scoutOutlook(10, 3).averagePotential).toBeLessThan(65);
  });

  it("başka kulübün sözleşmesi ve gönderme 403", async () => {
    const other = (await api.listScouts()).find((s) => s.clubId !== ownId)!.clubId!;
    await expect(api.getClubScout({ params: { clubId: other } })).rejects.toMatchObject({
      status: 403,
    });
    await expect(api.fireScout({ params: { clubId: other } })).rejects.toMatchObject({
      status: 403,
    });
  });

  it("gönderme: tazminat kalan maaşın yarısı; sonra gençler en zayıf seviyede", async () => {
    const before = await api.getClubFinance({ params: { clubId: ownId } });
    const own = ClubScoutSchema.parse(await api.getClubScout({ params: { clubId: ownId } }));
    const { salary, seasonsLeft, fireCost } = own.contract!;
    expect(fireCost).toBe(Math.round((salary * seasonsLeft) / 2));

    const after = await api.fireScout({ params: { clubId: ownId } });
    expect(after).toMatchObject({ clubId: ownId, scout: null, contract: null });
    expect(after.outlook).toEqual(scoutOutlook(null, own.outlook.intakeCount));
    const fin = await api.getClubFinance({ params: { clubId: ownId } });
    expect(fin.summary.budget).toBe(before.summary.budget - fireCost);
    await expect(api.fireScout({ params: { clubId: ownId } })).rejects.toMatchObject({
      status: 409,
      code: "no_scout",
    });
  });

  it("avcı teklifi aynı bloke kuralını izler; eski avcının tazminatı ayrılır", async () => {
    const lot = await freeLot();
    await expect(
      api.placeScoutBid({ params: { lotId: lot.id }, body: { amount: lot.basePrice - 1 } }),
    ).rejects.toMatchObject({ code: "bid_too_low", details: { minNextBid: lot.basePrice } });

    const state = await api.getScoutAuction();
    const tooMuch = state.finance!.available - state.replaceCost! + 1;
    await expect(
      api.placeScoutBid({ params: { lotId: lot.id }, body: { amount: tooMuch } }),
    ).rejects.toMatchObject({ code: "insufficient_funds" });

    const res = await api.placeScoutBid({
      params: { lotId: lot.id },
      body: { amount: lot.basePrice },
    });
    expect(res.lot).toMatchObject({ leading: true, highestBid: lot.basePrice });
    expect(res.finance.blocked).toBe(lot.basePrice);
    expect((await api.getAuction()).finance!.blocked).toBe(lot.basePrice);
  });
});

function renderWithQuery(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("yetenek avcısı ekranı", () => {
  it("avcı, gelecek gençler, havuz ve lig geneli görünür; gönderme onay ister", async () => {
    const own = await api.getClubScout({ params: { clubId: ownId } });
    const scout = own.scout!;
    renderWithQuery(<ScoutPage />);

    expect(await screen.findByText(`${scout.firstName} ${scout.lastName}`)).toBeTruthy();
    expect(screen.getByText("Gelecek genç")).toBeTruthy();
    const pool = await screen.findByRole("list", { name: "Avcı havuzu" });
    expect(within(pool).getAllByRole("listitem")).toHaveLength(
      (await api.getScoutAuction()).lots.length,
    );
    const league = await screen.findByRole("list", { name: "Kulüplerin avcıları" });
    expect(within(league).getAllByText("Avcı yok").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "Avcıyı gönder" }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText(formatMoney(own.contract!.fireCost))).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Evet, gönder" }));
    expect(await screen.findByText("Avcın yok")).toBeTruthy();
  });

  it("havuzdan avcı seçilip teklif verilir", async () => {
    const lot = await freeLot();
    renderWithQuery(<ScoutPage />);
    const name = `${lot.scout.firstName} ${lot.scout.lastName}`;
    fireEvent.click(await screen.findByRole("button", { name }));
    const form = screen.getByRole("form", { name: "Teklif" });
    fireEvent.click(within(form).getByRole("button", { name: /Teklif ver/ }));
    expect(await screen.findByText(/şu an öndesin/)).toBeTruthy();
    expect((await api.getScoutAuction()).lots.find((l) => l.id === lot.id)!.leading).toBe(true);
  });

  it("PAF kartı avcıyı ve gelecek gençleri gösterir, avcı sayfasına götürür", async () => {
    const own = await api.getClubScout({ params: { clubId: ownId } });
    renderWithQuery(<ScoutOutlookCard data={own} />);
    const link = screen.getByRole("link", { name: "Yetenek avcısı ve gelecek gençler" });
    expect(link.getAttribute("href")).toBe("/scout");
    // Yetenek 100 üzerinden (×5).
    expect(within(link).getByText(new RegExp(`yetenek ${own.scout!.ability * 5}`))).toBeTruthy();
    expect(within(link).getByText(String(own.outlook.intakeCount))).toBeTruthy();
  });
});
