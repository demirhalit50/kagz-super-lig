import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { fixtures, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { AdminPage } from "@/pages/AdminPage";
import { fromLocalInput, toLocalInput } from "./admin-time";
import { parseSettingInput } from "./SettingsAdmin";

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
});

const lastAudit = async () => (await api.getAuditLog({ query: { limit: 1 } })).entries[0]!;
const AT = "2026-12-15T21:00:00+03:00";

describe("admin yardımcıları", () => {
  it("tarih-saat girişi İstanbul saatiyle gidip gelir", () => {
    expect(toLocalInput("2026-12-15T18:00:00.000Z")).toBe("2026-12-15T21:00");
    expect(fromLocalInput("2026-12-15T21:00")).toBe(AT);
    expect(fromLocalInput("bozuk")).toBeNull();
  });

  it("ayar girdisini türüne çevirir", () => {
    expect(parseSettingInput(60, "75")).toBe(75);
    expect(parseSettingInput(0.5, "0,25")).toBe(0.25);
    expect(parseSettingInput(60, "abc")).toBeUndefined();
    expect(parseSettingInput("x", "0 21 * * 5")).toBe("0 21 * * 5");
    expect(parseSettingInput({ a: 1 }, '{"a":2}')).toEqual({ a: 2 });
  });
});

describe("admin uçları (mock)", () => {
  it("erteleme: planlı maç ertelenir ve kayda düşer; oynanmış maç ertelenemez", async () => {
    const f = fixtures.find((x) => x.status === "scheduled")!;
    const res = await api.adminPostponeFixture({
      params: { fixtureId: f.id },
      body: { scheduledAt: AT, reason: "sunucu bakımı" },
    });
    expect(Date.parse(res.scheduledAt)).toBe(Date.parse(AT));
    expect(await lastAudit()).toMatchObject({ action: "fixture.postpone", target: f.id });
    const played = fixtures.find((x) => x.status === "played")!;
    await expect(
      api.adminPostponeFixture({ params: { fixtureId: played.id }, body: { scheduledAt: AT } }),
    ).rejects.toMatchObject({ status: 409, code: "fixture_not_postponable" });
  });

  it("ayar: türü tutan değer kaydedilir ve kayda düşer; yanlış tür 400", async () => {
    const s = await api.adminUpdateSetting({
      params: { key: "league.tacticLockMinutes" },
      body: { value: 90 },
    });
    expect(s).toMatchObject({ value: 90, isDefault: false });
    expect(await lastAudit()).toMatchObject({ action: "settings.update", after: { value: 90 } });
    await expect(
      api.adminUpdateSetting({ params: { key: "league.tacticLockMinutes" }, body: { value: "x" } }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("sezon sürerken yeni sezon başlatılamaz", async () => {
    await expect(api.adminStartSeason({ body: { startsOn: "2027-01-05" } })).rejects.toMatchObject({
      status: 409,
      code: "season_in_progress",
    });
  });
});

function renderAdmin(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <AdminPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("admin paneli ekranı", () => {
  it("yeniden oynatma: gerekçe zorunlu; yeni seed ile maç yeniden planlanır", async () => {
    renderAdmin("/admin?tab=matches");
    await screen.findByRole("option", { name: "1. hafta" }); // seçenekler yüklensin
    fireEvent.change(screen.getByLabelText("Hafta"), { target: { value: "1" } });
    const target = fixtures.find((f) => f.round === 1 && f.status === "played")!;
    const oldHash = target.seedHash;
    const [btn] = await screen.findAllByRole("button", { name: "Yeniden oynat" });
    fireEvent.click(btn!);

    const dialog = await screen.findByRole("dialog", { name: "Maçı yeniden oynat" });
    const submit = within(dialog).getByRole("button", { name: "Yeniden oynat" });
    expect(submit).toBeDisabled();
    expect(within(dialog).getByText(/işlem kaydına düşer/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/Gerekçe/), {
      target: { value: "motor hatası nedeniyle" },
    });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(target.status).toBe("scheduled");
    expect(target.seedHash).not.toBe(oldHash);
    const entry = await lastAudit();
    expect(entry).toMatchObject({ action: "match.replay", target: target.id });
    expect(entry.after).toMatchObject({ reason: "motor hatası nedeniyle" });
  });

  it("ayarlar sekmesi açıklamalarla listelenir ve değer değiştirilir", async () => {
    renderAdmin("/admin?tab=settings");
    expect(await screen.findByText("Taktik maçtan kaç dakika önce kilitlenir")).toBeInTheDocument();
    const row = screen.getByText("league.squadMax").closest("li")!;
    fireEvent.click(within(row).getByRole("button", { name: "Değiştir" }));
    const dialog = await screen.findByRole("dialog", { name: "Ayarı değiştir" });
    fireEvent.change(within(dialog).getByLabelText("Yeni değer"), { target: { value: "26" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await lastAudit()).toMatchObject({ target: "league.squadMax", after: { value: 26 } });
  });
});
