import { CoachPublicSchema, coachProfile } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { rivalCoachBid } from "@/mocks/coach";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { CoachPage } from "@/pages/CoachPage";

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
const freeLot = async () => (await api.getCoachAuction()).lots.find((l) => l.highestBid === null)!;

describe("antrenör uçları (mock)", () => {
  it("hocalar herkese açık; 2 güçlü 1 zayıf yön; maaş ve sözleşme yok", async () => {
    const list = await api.listCoaches();
    expect(list.length).toBeGreaterThan(1);
    for (const c of list) {
      expect(c).not.toHaveProperty("salary");
      expect(CoachPublicSchema.safeParse({ ...c, salary: 1 }).success).toBe(false);
      const { strengths, weakness } = coachProfile(c.attributes);
      expect(strengths).not.toContain(weakness);
      expect(c.attributes[weakness]).toBeLessThan(c.attributes[strengths[1]]);
    }
  });

  it("başka kulübün sözleşmesi ve kovma 403", async () => {
    const other = (await api.listCoaches()).find((c) => c.clubId !== ownId)!.clubId!;
    await expect(api.getClubCoach({ params: { clubId: other } })).rejects.toMatchObject({
      status: 403,
    });
    await expect(api.fireCoach({ params: { clubId: other } })).rejects.toMatchObject({
      status: 403,
    });
  });

  it("kovma: tazminat kalan maaşın yarısı, bütçeden düşer; ikinci kez no_coach", async () => {
    const before = await api.getClubFinance({ params: { clubId: ownId } });
    const own = await api.getClubCoach({ params: { clubId: ownId } });
    const { salary, seasonsLeft, fireCost } = own.contract!;
    expect(fireCost).toBe(Math.round((salary * seasonsLeft) / 2));

    const after = await api.fireCoach({ params: { clubId: ownId } });
    expect(after).toEqual({ clubId: ownId, coach: null, contract: null });
    const fin = await api.getClubFinance({ params: { clubId: ownId } });
    expect(fin.summary.budget).toBe(before.summary.budget - fireCost);
    expect(fin.transactions.some((t) => t.amount === -fireCost)).toBe(true);
    expect((await api.listCoaches()).some((c) => c.clubId === ownId)).toBe(false);
    await expect(api.fireCoach({ params: { clubId: ownId } })).rejects.toMatchObject({
      status: 409,
      code: "no_coach",
    });
  });

  it("hoca teklifi oyuncu teklifleriyle aynı bloke kuralını izler", async () => {
    const lot = await freeLot();
    await expect(
      api.placeCoachBid({ params: { lotId: lot.id }, body: { amount: lot.basePrice - 1 } }),
    ).rejects.toMatchObject({ code: "bid_too_low", details: { minNextBid: lot.basePrice } });

    const res = await api.placeCoachBid({
      params: { lotId: lot.id },
      body: { amount: lot.basePrice },
    });
    expect(res.lot).toMatchObject({ leading: true, highestBid: lot.basePrice });
    expect(res.finance.blocked).toBe(lot.basePrice);
    // Bloke ortak: oyuncu açık artırması ve finans aynı tutarı görür.
    expect((await api.getAuction()).finance!.blocked).toBe(lot.basePrice);
    expect((await api.getClubFinance({ params: { clubId: ownId } })).blocked).toBe(lot.basePrice);

    rivalCoachBid(lot.id);
    expect((await api.getCoachAuction()).finance!.blocked).toBe(0);
  });

  it("kazanınca eski hoca kovulacağı için tazminatı kullanılabilir paradan ayrılır", async () => {
    const state = await api.getCoachAuction();
    const cost = state.replaceCost!;
    expect(cost).toBe((await api.getClubCoach({ params: { clubId: ownId } })).contract!.fireCost);
    const lot = state.lots.find((l) => l.highestBid === null)!;
    const tooMuch = state.finance!.available - cost + 1;
    await expect(
      api.placeCoachBid({ params: { lotId: lot.id }, body: { amount: tooMuch } }),
    ).rejects.toMatchObject({ code: "insufficient_funds" });
  });
});

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <CoachPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("doğrudan anlaşma (mock)", () => {
  it("aday listesi yalnızca sahibine; scout ağı 1. seviyede 3 aday, hepsi boşta", async () => {
    const other = (await api.listCoaches()).find((c) => c.clubId !== ownId)!.clubId!;
    await expect(api.getCoachShortlist({ params: { clubId: other } })).rejects.toMatchObject({
      status: 403,
    });
    const list = await api.getCoachShortlist({ params: { clubId: ownId } });
    const facilities = await api.getClubFacilities({ params: { clubId: ownId } });
    const level = facilities.scoutNetwork!.level;
    expect(list.candidates).toHaveLength(
      facilities.scoutNetwork!.levels[level - 1]!.shortlist!.candidates,
    );
    expect(list.signedThisWeek).toBe(false);
    for (const c of list.candidates) {
      expect(c.coach.clubId).toBeNull();
      expect(c.signingFee).toBeGreaterThan(0);
    }
    expect(list.replaceCost).toBe(
      (await api.getClubCoach({ params: { clubId: ownId } })).contract!.fireCost,
    );
  });

  it("imza: ücret ve eski hocanın tazminatı düşer; haftada bir; olmayan aday 404", async () => {
    const before = await api.getClubFinance({ params: { clubId: ownId } });
    const list = await api.getCoachShortlist({ params: { clubId: ownId } });
    const [first, second] = list.candidates;
    const signed = await api.signCoach({
      params: { clubId: ownId, candidateId: first!.id },
      body: { contractSeasons: 2 },
    });
    expect(signed.coach).toMatchObject({ id: first!.coach.id, clubId: ownId });
    expect(signed.contract).toMatchObject({ salary: first!.salary, seasonsLeft: 2 });
    const fin = await api.getClubFinance({ params: { clubId: ownId } });
    expect(fin.summary.budget).toBe(before.summary.budget - first!.signingFee - list.replaceCost!);

    const after = await api.getCoachShortlist({ params: { clubId: ownId } });
    expect(after.signedThisWeek).toBe(true);
    expect(after.candidates.map((c) => c.id)).not.toContain(first!.id);
    await expect(
      api.signCoach({
        params: { clubId: ownId, candidateId: second!.id },
        body: { contractSeasons: 1 },
      }),
    ).rejects.toMatchObject({ status: 409, code: "already_signed_this_week" });
    await expect(
      api.signCoach({
        params: { clubId: ownId, candidateId: "yok-boyle-aday" },
        body: { contractSeasons: 1 },
      }),
    ).rejects.toMatchObject({ status: 404, code: "candidate_not_found" });
  });

  it("scout ağı tesislerde üçüncü tesis; yükseltme inşaat başlatır", async () => {
    const res = await api.upgradeScoutNetwork({ params: { clubId: ownId } });
    expect(res.scoutNetwork).toMatchObject({ kind: "scoutNetwork", construction: { toLevel: 2 } });
    await expect(api.upgradeScoutNetwork({ params: { clubId: ownId } })).rejects.toMatchObject({
      status: 409,
      code: "under_construction",
    });
  });
});

describe("antrenör ekranı", () => {
  it("hoca, adaylar ve lig geneli görünür; kovma onay ister", async () => {
    const own = await api.getClubCoach({ params: { clubId: ownId } });
    const coach = own.coach!;
    renderPage();

    expect(await screen.findByText(`${coach.firstName} ${coach.lastName}`)).toBeTruthy();
    expect(screen.getAllByRole("meter", { name: "Taktik bilgisi" }).length).toBeGreaterThan(0);
    const list = await screen.findByRole("list", { name: "Antrenör adayları" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(
      (await api.getCoachShortlist({ params: { clubId: ownId } })).candidates.length,
    );
    const league = await screen.findByRole("list", { name: "Kulüplerin hocaları" });
    expect(within(league).getAllByRole("listitem").length).toBe((await api.listCoaches()).length);

    fireEvent.click(screen.getByRole("button", { name: "Hocayı kov" }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText(formatMoney(own.contract!.fireCost))).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Evet, kov" }));
    expect(await screen.findByText("Hocan yok")).toBeTruthy();
  });

  it("adayla anlaşma: süre seçilir, toplam gösterilir, imzalanınca hoca değişir", async () => {
    const list = await api.getCoachShortlist({ params: { clubId: ownId } });
    const cand = list.candidates[0]!;
    const name = `${cand.coach.firstName} ${cand.coach.lastName}`;
    renderPage();
    const card = (await screen.findByText(name)).closest("li")!;
    fireEvent.click(within(card).getByRole("button", { name: "Anlaş" }));
    const dialog = within(card).getByRole("alertdialog", { name: `${name} ile anlaşma` });
    expect(within(dialog).getByText(formatMoney(cand.signingFee + list.replaceCost!))).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("radio", { name: "3 sezon" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "İmzala" }));
    expect(await screen.findByText(/Bu hafta antrenör imzaladın/)).toBeTruthy();
    const own = await api.getClubCoach({ params: { clubId: ownId } });
    expect(own.coach!.id).toBe(cand.coach.id);
    expect(own.contract!.seasonsLeft).toBe(3);
    for (const btn of screen.getAllByRole("button", { name: "Anlaş" })) {
      expect(btn).toBeDisabled();
    }
  });
});
