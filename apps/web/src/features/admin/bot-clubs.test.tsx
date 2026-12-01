import { BOT_STRENGTHS } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, MOCK_TOTP_CODE, resetMockSession } from "@/mocks/handlers";
import { AdminPage } from "@/pages/AdminPage";
import { botClubBody } from "./BotClubsAdmin";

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
  resetMockSession();
  server.close();
  vi.unstubAllGlobals();
});
beforeEach(async () => {
  resetMockSession();
  await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
  await api.adminTotpVerify({ body: { code: MOCK_TOTP_CODE } });
});

const body = {
  name: "Ege Fırtınası",
  shortName: "egf",
  primaryColor: "#123456",
  secondaryColor: "#FFFFFF",
  stadiumName: "Ege Arena",
};

describe("bot takım (mock)", () => {
  it("oluşturulan bot sonraki sezon katılır; lig ve kupa değişmez; kayda düşer", async () => {
    const before = await api.getStandings({ query: {} });
    const cupBefore = await api.getCup({ query: {} });
    const r = await api.adminCreateBotClub({ body: { ...body, strength: "strong" } });
    expect(r.club).toMatchObject({ isBot: true, ownerName: null, shortName: "EGF" });
    expect(r.joinsSeason).toBe(before.season + 1);
    expect(r.club.joinsSeason).toBe(before.season + 1);
    expect(Math.abs(r.startingElevenAbility - 64)).toBeLessThan(2.5);

    const detail = await api.getClub({ params: { clubId: r.club.id } });
    expect(detail.players).toHaveLength(r.playerCount);
    expect((await api.listClubs()).some((c) => c.id === r.club.id)).toBe(true);
    const after = await api.getStandings({ query: {} });
    expect(after.rows).toHaveLength(before.rows.length);
    const cupAfter = await api.getCup({ query: {} });
    expect(cupAfter.rounds[0]!.ties.length).toBe(cupBefore.rounds[0]!.ties.length);

    const log = (await api.getAuditLog({ query: { limit: 1 } })).entries[0]!;
    expect(log).toMatchObject({
      action: "club.create",
      target: r.club.id,
      after: { strength: "strong", joinsSeason: before.season + 1 },
    });
  });

  it("aynı ad 409, kulüp sınırı 409", async () => {
    await api.adminCreateBotClub({ body: { ...body, strength: "weak" } });
    await expect(
      api.adminCreateBotClub({ body: { ...body, shortName: "XYZ", strength: "weak" } }),
    ).rejects.toMatchObject({ status: 409, code: "club_name_taken" });
    await api.adminUpdateSetting({ params: { key: "league.maxClubs" }, body: { value: 13 } });
    await expect(
      api.adminCreateBotClub({
        body: { ...body, name: "Başka", shortName: "BSK", strength: "weak" },
      }),
    ).rejects.toMatchObject({ status: 409, code: "league_full" });
  });

  it("form gövdesi: eksik ya da bozuk alan null", () => {
    expect(botClubBody(body, "average")).toMatchObject({ shortName: "EGF", strength: "average" });
    expect(botClubBody({ ...body, name: " " }, "average")).toBeNull();
    expect(botClubBody({ ...body, shortName: "ABCDE" }, "average")).toBeNull();
    expect(botClubBody({ ...body, primaryColor: "#12" }, "average")).toBeNull();
  });
});

describe("Admin › Lig › Bot takımlar", () => {
  it("formdan bot oluşturulur ve listede 'sezon katılır' ile görünür", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/admin"]}>
          <AdminPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: /Bot takım oluştur/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getAllByRole("radio")).toHaveLength(BOT_STRENGTHS.length);
    expect(await within(dialog).findByText("ilk 11 ort. MY 70")).toBeTruthy();
    const submit = within(dialog).getByRole("button", { name: "Oluştur" });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText("Kulüp adı"), {
      target: { value: body.name },
    });
    fireEvent.change(within(dialog).getByLabelText("Kısaltma (2–4)"), {
      target: { value: "EGF" },
    });
    fireEvent.change(within(dialog).getByLabelText("Stadyum"), {
      target: { value: body.stadiumName },
    });
    fireEvent.click(within(dialog).getByLabelText(/Çok güçlü/));
    fireEvent.click(submit);
    expect((await screen.findByRole("status")).textContent).toMatch(/Ege Fırtınası oluşturuldu/);
    const list = screen.getByRole("list", { name: "Bot takımlar" });
    expect(await within(list).findByText(/sezon katılır/)).toBeTruthy();
  });
});
