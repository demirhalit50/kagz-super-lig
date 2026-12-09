import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { resetAuction } from "@/mocks/auction";
import { fixtures, MOCK_PASSWORD, mockUser, playersByClub } from "@/mocks/data";
import { handlers, MOCK_TOTP_CODE, resetMockSession } from "@/mocks/handlers";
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
  await api.adminTotpVerify({ body: { code: MOCK_TOTP_CODE } });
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

    // Varsayılana al: varsayılan yazılır, onaydan sonra değer geri döner ve kayda düşer.
    const changed = (await screen.findByText(/^Varsayılan:/)).closest("li")!;
    expect(changed).toHaveTextContent("league.squadMax");
    fireEvent.click(within(changed).getByRole("button", { name: "Varsayılana al" }));
    const confirm = await screen.findByRole("dialog", { name: "Varsayılana al" });
    fireEvent.click(within(confirm).getByRole("button", { name: "Varsayılana al" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await lastAudit()).toMatchObject({
      target: "league.squadMax",
      before: { value: 26 },
      after: { value: 25 },
    });
    await waitFor(() => expect(screen.queryByText(/^Varsayılan:/)).toBeNull());
  });
});

describe("süper admin oyuncu düzeltmesi", () => {
  const first = () => playersByClub.get("club-1")![0]!;

  it("değişen alanlar önceki/sonraki değerle kayda düşer, MY yeniden hesaplanır", async () => {
    const p = first();
    const attrs = structuredClone(p.attributes);
    attrs.technical.passing = attrs.technical.passing === 20 ? 1 : 20;
    const res = await api.adminUpdatePlayer({
      params: { playerId: p.id },
      body: { changes: { age: p.age + 1, attributes: attrs }, reason: "veri giriş hatası" },
    });
    expect(res.age).toBe(p.age);
    expect(res.attributes.technical.passing).toBe(attrs.technical.passing);
    const entry = await lastAudit();
    expect(entry).toMatchObject({ action: "player.update", target: p.id });
    expect(entry.before).toMatchObject({ age: res.age - 1 });
    expect(entry.after).toMatchObject({
      age: res.age,
      passing: attrs.technical.passing,
      reason: "veri giriş hatası",
    });
    // Gizli değerler ne yanıtta ne kayıtta.
    for (const k of ["potential", "growthRate", "agingProfile"]) {
      expect(res).not.toHaveProperty(k);
      expect(entry.after).not.toHaveProperty(k);
    }
  });

  it("başka kulübe taşır; kayıtta kulüp adı görünür", async () => {
    const p = first();
    await api.adminUpdatePlayer({
      params: { playerId: p.id },
      body: { changes: { clubId: "club-2", shirtNumber: 99 }, reason: "yanlış kulüpte" },
    });
    expect(playersByClub.get("club-2")!.some((x) => x.id === p.id)).toBe(true);
    expect(playersByClub.get("club-1")!.some((x) => x.id === p.id)).toBe(false);
    expect((await lastAudit()).after).toMatchObject({ club: "Ege Rüzgarı SK" });
  });

  it("dolu forma numarası 409, değişiklik yoksa 400", async () => {
    const [a, b] = playersByClub.get("club-1")!;
    await expect(
      api.adminUpdatePlayer({
        params: { playerId: a!.id },
        body: { changes: { shirtNumber: b!.shirtNumber }, reason: "numara düzeltme" },
      }),
    ).rejects.toMatchObject({ status: 409, code: "shirt_number_taken" });
    await expect(
      api.adminUpdatePlayer({
        params: { playerId: a!.id },
        body: { changes: { age: a!.age }, reason: "aynı değer" },
      }),
    ).rejects.toMatchObject({ status: 400, code: "no_changes" });
  });

  it("ekranda: yaşı düzeltir, gerekçe olmadan kaydetmez", async () => {
    renderAdmin("/admin?tab=players");
    const p = first();
    fireEvent.click(
      await screen.findByRole("button", { name: `${p.firstName} ${p.lastName} düzenle` }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Oyuncuyu düzelt" });
    const submit = within(dialog).getByRole("button", { name: "Kaydet" });
    fireEvent.change(within(dialog).getByLabelText("Yaş"), { target: { value: "30" } });
    expect(within(dialog).getByText(/1 alan değişecek/)).toBeInTheDocument();
    expect(submit).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/Gerekçe/), {
      target: { value: "yaş yanlış girilmiş" },
    });
    fireEvent.click(submit);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(first().age).toBe(30);
    expect(await lastAudit()).toMatchObject({ action: "player.update", after: { age: 30 } });
  });
});

describe("süper admin kulüp düzeltmesi", () => {
  it("değişen alanlar kayda düşer; aynı ad 409, değişiklik yoksa 400", async () => {
    const res = await api.adminUpdateClub({
      params: { clubId: "club-1" },
      body: { changes: { stadiumName: "Yeni Arena" }, reason: "stadyum adı yanlış" },
    });
    expect(res.stadiumName).toBe("Yeni Arena");
    expect(await lastAudit()).toMatchObject({
      action: "club.update",
      target: "club-1",
      before: { stadiumName: "Boğaziçi Arena" },
      after: { stadiumName: "Yeni Arena", reason: "stadyum adı yanlış" },
    });
    await expect(
      api.adminUpdateClub({
        params: { clubId: "club-1" },
        body: { changes: { shortName: "ege" }, reason: "kısaltma deneme" },
      }),
    ).rejects.toMatchObject({ status: 409, code: "club_name_taken" });
    await expect(
      api.adminUpdateClub({
        params: { clubId: "club-1" },
        body: { changes: { stadiumName: "Yeni Arena" }, reason: "aynı değer" },
      }),
    ).rejects.toMatchObject({ status: 400, code: "no_changes" });
  });

  it("ekranda: seçili kulübün adını düzeltir", async () => {
    renderAdmin("/admin?tab=players");
    const open = await screen.findByRole("button", { name: "Kulübü düzenle" });
    await waitFor(() => expect(open).toBeEnabled());
    fireEvent.click(open);
    const dialog = await screen.findByRole("dialog", { name: "Kulübü düzelt" });
    fireEvent.change(within(dialog).getByLabelText("Kulüp adı"), {
      target: { value: "Boğaziçi Martıları SK" },
    });
    expect(within(dialog).getByText(/1 alan değişecek/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/Gerekçe/), {
      target: { value: "resmi ad eksik" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await lastAudit()).toMatchObject({
      action: "club.update",
      after: { name: "Boğaziçi Martıları SK" },
    });
  });
});

describe("kulübü bota devret", () => {
  /** Mock açık artırmayı geçmişe alır: transfer dönemi kapalı. */
  const closeWindow = () => resetAuction(Date.now() - 100 * 60 * 60 * 1000);

  it("dönem açıkken 409; kapanınca kulüp bot olur, menajer çıkar, kayda düşer", async () => {
    const body = { reason: "menajer ligden ayrıldı" };
    await expect(
      api.adminReleaseClub({ params: { clubId: "club-1" }, body }),
    ).rejects.toMatchObject({ status: 409, code: "transfer_window_open" });
    closeWindow();
    const club = await api.adminReleaseClub({ params: { clubId: "club-1" }, body });
    expect(club).toMatchObject({ id: "club-1", isBot: true, ownerName: null });
    expect((await api.me()).user?.clubId).toBeNull();
    expect(await lastAudit()).toMatchObject({
      action: "club.release",
      target: "club-1",
      before: { owner: mockUser.displayName },
      after: { reason: "menajer ligden ayrıldı" },
    });
    await expect(
      api.adminReleaseClub({ params: { clubId: "club-1" }, body }),
    ).rejects.toMatchObject({ status: 409, code: "club_not_managed" });
  });

  it("ekranda: gerekçe ve onay olmadan gönderilmez; bot kulüpte düğme yok", async () => {
    closeWindow();
    renderAdmin("/admin?tab=players");
    fireEvent.click(await screen.findByRole("button", { name: "Bota devret" }));
    const dialog = await screen.findByRole("dialog", { name: "Kulübü bota devret" });
    const submit = within(dialog).getByRole("button", { name: "Bota devret" });
    fireEvent.change(within(dialog).getByLabelText(/Gerekçe/), {
      target: { value: "menajer ayrıldı" },
    });
    expect(submit).toBeDisabled();
    fireEvent.click(within(dialog).getByRole("checkbox"));
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await lastAudit()).toMatchObject({ action: "club.release", target: "club-1" });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Bota devret" })).toBeNull());
  });
});
