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
});

describe("avcıyla doğrudan anlaşma (mock)", () => {
  it("aday listesi yalnızca sahibine; aday sayısı scout ağından, hepsi boşta", async () => {
    const other = (await api.listScouts()).find((s) => s.clubId !== ownId)!.clubId!;
    await expect(api.getScoutShortlist({ params: { clubId: other } })).rejects.toMatchObject({
      status: 403,
    });
    const list = await api.getScoutShortlist({ params: { clubId: ownId } });
    const facilities = await api.getClubFacilities({ params: { clubId: ownId } });
    const level = facilities.scoutNetwork!.level;
    expect(list.candidates).toHaveLength(
      facilities.scoutNetwork!.levels[level - 1]!.shortlist!.candidates,
    );
    expect(list.signedThisWeek).toBe(false);
    const own = await api.getClubScout({ params: { clubId: ownId } });
    for (const c of list.candidates) {
      expect(c.scout.clubId).toBeNull();
      expect(c.signingFee).toBeGreaterThan(0);
      expect(c.outlook).toEqual(scoutOutlook(c.scout.ability, own.outlook.intakeCount));
    }
    expect(list.replaceCost).toBe(own.contract!.fireCost);
  });

  it("imza: ücret ve eski avcının tazminatı düşer; haftada bir; olmayan aday 404", async () => {
    const before = await api.getClubFinance({ params: { clubId: ownId } });
    const list = await api.getScoutShortlist({ params: { clubId: ownId } });
    const [first, second] = list.candidates;
    const signed = await api.signScout({
      params: { clubId: ownId, candidateId: first!.id },
      body: { contractSeasons: 2 },
    });
    expect(signed.scout).toMatchObject({ id: first!.scout.id, clubId: ownId });
    expect(signed.contract).toMatchObject({ salary: first!.salary, seasonsLeft: 2 });
    expect(signed.outlook).toEqual(first!.outlook);
    const fin = await api.getClubFinance({ params: { clubId: ownId } });
    expect(fin.summary.budget).toBe(before.summary.budget - first!.signingFee - list.replaceCost!);

    const after = await api.getScoutShortlist({ params: { clubId: ownId } });
    expect(after.signedThisWeek).toBe(true);
    expect(after.candidates.map((c) => c.id)).not.toContain(first!.id);
    await expect(
      api.signScout({
        params: { clubId: ownId, candidateId: second!.id },
        body: { contractSeasons: 1 },
      }),
    ).rejects.toMatchObject({ status: 409, code: "already_signed_this_week" });
    await expect(
      api.signScout({
        params: { clubId: ownId, candidateId: "yok-boyle-aday" },
        body: { contractSeasons: 1 },
      }),
    ).rejects.toMatchObject({ status: 404, code: "candidate_not_found" });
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
  it("avcı, gelecek gençler, adaylar ve lig geneli görünür; gönderme onay ister", async () => {
    const own = await api.getClubScout({ params: { clubId: ownId } });
    const scout = own.scout!;
    renderWithQuery(<ScoutPage />);

    expect(await screen.findByText(`${scout.firstName} ${scout.lastName}`)).toBeTruthy();
    expect(screen.getByText("Gelecek genç")).toBeTruthy();
    const pool = await screen.findByRole("list", { name: "Avcı adayları" });
    expect(within(pool).getAllByRole("listitem")).toHaveLength(
      (await api.getScoutShortlist({ params: { clubId: ownId } })).candidates.length,
    );
    const league = await screen.findByRole("list", { name: "Kulüplerin avcıları" });
    expect(within(league).getAllByText("Avcı yok").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "Avcıyı gönder" }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText(formatMoney(own.contract!.fireCost))).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Evet, gönder" }));
    expect(await screen.findByText("Avcın yok")).toBeTruthy();
  });

  it("adayla anlaşma: süre seçilir, toplam gösterilir, imzalanınca avcı değişir", async () => {
    const list = await api.getScoutShortlist({ params: { clubId: ownId } });
    const cand = list.candidates[0]!;
    const name = `${cand.scout.firstName} ${cand.scout.lastName}`;
    renderWithQuery(<ScoutPage />);
    const card = (await screen.findByText(name)).closest("li")!;
    fireEvent.click(within(card).getByRole("button", { name: "Bu avcıyla gelecek gençler" }));
    expect(within(card).getByText("Ort. potansiyel")).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: "Anlaş" }));
    const dialog = within(card).getByRole("alertdialog", { name: `${name} ile anlaşma` });
    expect(within(dialog).getByText(formatMoney(cand.signingFee + list.replaceCost!))).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("radio", { name: "3 sezon" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "İmzala" }));
    expect(await screen.findByText(/Bu hafta avcı imzaladın/)).toBeTruthy();
    const own = await api.getClubScout({ params: { clubId: ownId } });
    expect(own.scout!.id).toBe(cand.scout.id);
    expect(own.contract!.seasonsLeft).toBe(3);
    for (const btn of screen.getAllByRole("button", { name: "Anlaş" })) {
      expect(btn).toBeDisabled();
    }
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
