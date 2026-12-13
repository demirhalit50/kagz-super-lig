import { computeStandings } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { clubs, fixtures, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, MOCK_TOTP_CODE, resetMockSession } from "@/mocks/handlers";
import { AdminPage } from "@/pages/AdminPage";
import { toLocalInput } from "./admin-time";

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
const reason = "test gerekçesi";
const open = () => fixtures.filter((f) => f.status === "scheduled");
/** Mock'ta hep bir canlı maç var; lig işlemleri canlı maç bitince yapılır. */
const finishLive = () => {
  for (const f of fixtures) if (f.status === "live") f.status = "played";
};

function renderAdmin(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <AdminPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("maç iptali (mock)", () => {
  it("oynanmamış say: maç İptal olur, kimse puan almaz", async () => {
    const f = open()[0]!;
    const res = await api.adminCancelFixture({
      params: { fixtureId: f.id },
      body: { mode: "void", reason },
    });
    expect(res).toMatchObject({ status: "cancelled", score: null });
    expect(await lastAudit()).toMatchObject({
      action: "fixture.cancel",
      target: f.id,
      after: { mode: "void", reason },
    });
  });

  it("hükmen: kazanan 3-0 alır ve puan tablosuna yazılır", async () => {
    const f = open()[0]!;
    const res = await api.adminCancelFixture({
      params: { fixtureId: f.id },
      body: { mode: "forfeit", winner: "away", reason },
    });
    expect(res).toMatchObject({ status: "played", forfeit: true, score: { home: 0, away: 3 } });
    const row = computeStandings([f.homeClubId, f.awayClubId], [res]).find(
      (r) => r.clubId === f.awayClubId,
    );
    expect(row).toMatchObject({ points: 3, goalsFor: 3 });
    const detail = await api.getMatch({ params: { fixtureId: f.id } });
    expect(detail.events).toEqual([]);
  });

  it("kazanansız hükmen 400; oynanmış maç 409", async () => {
    const f = open()[0]!;
    await expect(
      api.adminCancelFixture({ params: { fixtureId: f.id }, body: { mode: "forfeit", reason } }),
    ).rejects.toMatchObject({ status: 400 });
    const played = fixtures.find((x) => x.status === "played" && !x.forfeit)!;
    await expect(
      api.adminCancelFixture({
        params: { fixtureId: played.id },
        body: { mode: "void", reason },
      }),
    ).rejects.toMatchObject({ status: 409, code: "fixture_not_cancellable" });
  });

  it("ekranda saati değiştir: daha erken saat öne alma uyarısı gösterir", async () => {
    renderAdmin("/admin?tab=matches");
    const f = open()[0]!;
    await screen.findByRole("option", { name: `${f.round}. hafta` });
    fireEvent.change(screen.getByLabelText("Hafta"), { target: { value: String(f.round) } });
    const [btn] = await screen.findAllByRole("button", { name: "Saati değiştir" });
    fireEvent.click(btn!);
    const dialog = await screen.findByRole("dialog", { name: "Maçın saatini değiştir" });
    const earlier = toLocalInput(new Date(Date.parse(f.scheduledAt) - 3600_000).toISOString());
    fireEvent.change(within(dialog).getByLabelText(/Yeni saat/), { target: { value: earlier } });
    expect(within(dialog).getByRole("note")).toHaveTextContent("öne alınıyor");
    expect(within(dialog).getByRole("button", { name: "Öne al" })).toBeEnabled();
  });

  it("ekranda hükmen iptal: kazanan ve gerekçe seçilince gönderilir", async () => {
    renderAdmin("/admin?tab=matches");
    const f = open()[0]!;
    await screen.findByRole("option", { name: `${f.round}. hafta` });
    fireEvent.change(screen.getByLabelText("Hafta"), { target: { value: String(f.round) } });
    const [btn] = await screen.findAllByRole("button", { name: "İptal et" });
    fireEvent.click(btn!);
    const dialog = await screen.findByRole("dialog", { name: "Maçı iptal et" });
    fireEvent.click(within(dialog).getByRole("radio", { name: "Hükmen" }));
    const submit = within(dialog).getByRole("button", { name: "İptal et" });
    fireEvent.change(within(dialog).getByLabelText(/Gerekçe/), { target: { value: reason } });
    expect(submit).toBeDisabled(); // kazanan seçilmedi
    const [home] = within(dialog).getAllByRole("radio").slice(2);
    fireEvent.click(home!);
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await lastAudit()).toMatchObject({
      action: "fixture.cancel",
      after: { mode: "forfeit" },
    });
  });
});

describe("kupa maçları (mock)", () => {
  const cupList = () => api.listFixtures({ query: { competition: "cup" } });
  const tieOf = async (fixtureId: string) =>
    (await api.getCup({ query: {} })).rounds
      .flatMap((r) => r.ties)
      .find((t) => t.fixtureId === fixtureId)!;

  it("ayrı listelenir; saati öne alınır, yalnızca hükmen iptal edilir, yeniden oynatılmaz", async () => {
    const league = await api.listFixtures({ query: {} });
    expect(league.every((f) => (f.competition ?? "league") === "league")).toBe(true);
    const list = await cupList();
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((f) => f.competition === "cup")).toBe(true);
    const played = list.find((f) => f.status === "played")!;
    expect(played.score).not.toBeNull();
    const [next, other] = list.filter((f) => f.status === "scheduled");

    const soon = new Date(Date.now() + 5 * 60_000).toISOString();
    const moved = await api.adminPostponeFixture({
      params: { fixtureId: next!.id },
      body: { scheduledAt: soon, reason },
    });
    expect(moved).toMatchObject({ id: next!.id, scheduledAt: soon, competition: "cup" });
    expect((await tieOf(next!.id)).scheduledAt).toBe(soon);
    expect(await lastAudit()).toMatchObject({ action: "fixture.postpone", target: next!.id });

    await expect(
      api.adminCancelFixture({ params: { fixtureId: other!.id }, body: { mode: "void", reason } }),
    ).rejects.toMatchObject({ status: 409, code: "fixture_not_cancellable" });
    const cancelled = await api.adminCancelFixture({
      params: { fixtureId: other!.id },
      body: { mode: "forfeit", winner: "away", reason },
    });
    expect(cancelled).toMatchObject({
      status: "played",
      forfeit: true,
      score: { home: 0, away: 3 },
    });
    expect((await tieOf(other!.id)).winnerClubId).toBe(other!.awayClubId);

    await expect(
      api.adminReplayFixture({
        params: { fixtureId: played.id },
        body: { scheduledAt: soon, reason },
      }),
    ).rejects.toMatchObject({ status: 409, code: "fixture_not_replayable" });
  });

  it("ekranda Kupa seçilir: tur adıyla listelenir, saat öne alınır; oynanmışta yeniden oynat yok", async () => {
    renderAdmin("/admin?tab=matches");
    await screen.findByRole("option", { name: "1. hafta" });
    fireEvent.click(screen.getByRole("radio", { name: "Kupa" }));
    // İlk oynanmamış tur seçilir.
    const list = await cupList();
    const next = list.find((f) => f.status === "scheduled")!;
    const select = await screen.findByLabelText("Tur");
    await screen.findByRole("option", { name: "1. tur" });
    await waitFor(() => expect(select).toHaveValue(String(next.round)));

    const [btn] = await screen.findAllByRole("button", { name: "Saati değiştir" });
    fireEvent.click(btn!);
    const dialog = await screen.findByRole("dialog", { name: "Maçın saatini değiştir" });
    const earlier = toLocalInput(new Date(Date.parse(next.scheduledAt) - 3600_000).toISOString());
    fireEvent.change(within(dialog).getByLabelText(/Yeni saat/), { target: { value: earlier } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Öne al" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await lastAudit()).toMatchObject({ action: "fixture.postpone" });
    expect(list.map((f) => f.id)).toContain((await lastAudit()).target);

    // 1. tur oynandı: yeniden oynatma ve iptal yok.
    fireEvent.change(select, { target: { value: "1" } });
    await waitFor(() =>
      expect(screen.queryAllByRole("button", { name: "Saati değiştir" })).toEqual([]),
    );
    expect(screen.queryByRole("button", { name: "Yeniden oynat" })).not.toBeInTheDocument();
  });

  it("ekranda kupa maçı iptali: yalnızca hükmen, kazanan turu geçer", async () => {
    renderAdmin("/admin?tab=matches");
    await screen.findByRole("option", { name: "1. hafta" });
    fireEvent.click(screen.getByRole("radio", { name: "Kupa" }));
    const [btn] = await screen.findAllByRole("button", { name: "İptal et" });
    fireEvent.click(btn!);
    const dialog = await screen.findByRole("dialog", { name: "Maçı iptal et" });
    expect(within(dialog).queryByRole("radio", { name: "Oynanmamış say" })).not.toBeInTheDocument();
    expect(dialog).toHaveTextContent("turu geçer");
    fireEvent.change(within(dialog).getByLabelText(/Gerekçe/), { target: { value: reason } });
    const [home] = within(dialog).getAllByRole("radio");
    fireEvent.click(home!);
    fireEvent.click(within(dialog).getByRole("button", { name: "İptal et" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await lastAudit()).toMatchObject({
      action: "fixture.cancel",
      after: { mode: "forfeit", score: "3–0" },
    });
  });
});

describe("ligi yeniden başlat ve iptal et (mock)", () => {
  it("canlı maç ya da yanlış sezon numarası varken reddedilir", async () => {
    const season = fixtures[0]!.season;
    await expect(
      api.adminRestartSeason({ body: { season, startsOn: "2027-01-05", reason } }),
    ).rejects.toMatchObject({ status: 409, code: "match_live" });
    finishLive();
    await expect(
      api.adminCancelSeason({ body: { season: season + 1, reason } }),
    ).rejects.toMatchObject({ status: 409, code: "season_mismatch" });
  });

  it("yeniden başlatınca bütün sonuçlar silinir, maçlar yeni tarihten planlanır", async () => {
    finishLive();
    const season = fixtures[0]!.season;
    const res = await api.adminRestartSeason({
      body: { season, startsOn: "2027-01-05", reason },
    });
    expect(res).toEqual({ season, fixtureCount: fixtures.length });
    expect(fixtures.every((f) => f.status === "scheduled" && !f.score && !f.forfeit)).toBe(true);
    const first = Math.min(...fixtures.map((f) => Date.parse(f.scheduledAt)));
    expect(new Date(first).toISOString().slice(0, 10)).toBe("2027-01-05");
    expect(await lastAudit()).toMatchObject({ action: "season.restart", target: String(season) });
  });

  it("ekranda ligi iptal et: sezon numarası yazılmadan gönderilmez", async () => {
    finishLive();
    const season = fixtures[0]!.season;
    renderAdmin("/admin");
    fireEvent.click(await screen.findByRole("button", { name: /Ligi iptal et/ }));
    const dialog = await screen.findByRole("dialog", { name: "Ligi iptal et" });
    const submit = within(dialog).getByRole("button", { name: "Ligi iptal et" });
    fireEvent.change(within(dialog).getByLabelText(/Gerekçe/), { target: { value: reason } });
    expect(submit).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/sezon numarasını yaz/), {
      target: { value: String(season) },
    });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    expect(await screen.findByRole("status")).toHaveTextContent(`${season}. sezon iptal edildi`);
    expect(fixtures.some((f) => f.status === "scheduled" || f.status === "locked")).toBe(false);
    expect(await lastAudit()).toMatchObject({ action: "season.cancel" });
  });

  it("iptalden sonra yeni sezon: numara seçilir (iptal edilen yeniden), bot varsayılanı 0", async () => {
    finishLive();
    const season = fixtures[0]!.season;
    await api.adminCancelSeason({ body: { season, reason } });
    renderAdmin("/admin");
    fireEvent.click(await screen.findByRole("button", { name: /Yeni sezon başlat/ }));
    const dialog = await screen.findByRole("dialog", { name: "Yeni sezon başlat" });
    const number = await within(dialog).findByLabelText("Sezon numarası");
    expect(number).toHaveValue(String(season + 1));
    const bots = within(dialog).getByLabelText("Kaç bot eklensin?");
    expect(bots).toHaveValue(0);
    expect(within(dialog).queryByRole("alert")).toBeNull();

    fireEvent.change(number, { target: { value: String(season) } });
    expect(within(dialog).getByRole("alert")).toHaveTextContent(/silinir/);
    const submit = within(dialog).getByRole("button", { name: "Başlat" });
    fireEvent.change(bots, { target: { value: "999" } });
    expect(submit).toBeDisabled();
    fireEvent.change(bots, { target: { value: "1" } });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    expect(await screen.findByRole("status")).toHaveTextContent(`${season}. sezon başladı`);
  });

  it("ligi sıfırla: canlı maçta 409; ekranda gerekçe ve SIFIRLA yazılmadan gönderilmez", async () => {
    const before = fixtures[0]!.status;
    fixtures[0]!.status = "live";
    await expect(
      api.adminResetLeague({ body: { confirm: "SIFIRLA", reason } }),
    ).rejects.toMatchObject({ status: 409, code: "match_live" });
    fixtures[0]!.status = before;
    renderAdmin("/admin");
    fireEvent.click(await screen.findByRole("button", { name: /Ligi sıfırla/ }));
    const dialog = await screen.findByRole("dialog", { name: "Ligi sıfırla" });
    expect(dialog).toHaveTextContent(/Geri alınamaz/);
    const submit = within(dialog).getByRole("button", { name: "Ligi sıfırla" });
    fireEvent.change(within(dialog).getByLabelText(/Gerekçe/), { target: { value: reason } });
    fireEvent.change(within(dialog).getByLabelText(/SIFIRLA yaz/), {
      target: { value: "sıfırla" },
    });
    expect(submit).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/SIFIRLA yaz/), {
      target: { value: "SIFIRLA" },
    });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    expect(await screen.findByRole("status")).toHaveTextContent(/Lig sıfırlandı/);
    expect(await lastAudit()).toMatchObject({ action: "league.reset" });
  });

  it("iptal edilmemiş sezonun numarası ve sınırı aşan bot sayısı reddedilir", async () => {
    finishLive();
    for (const f of fixtures) if (f.status !== "played") f.status = "cancelled";
    const season = fixtures[0]!.season;
    const startsOn = "2027-01-05";
    await expect(api.adminStartSeason({ body: { startsOn, season } })).rejects.toMatchObject({
      status: 409,
      code: "season_not_reusable",
    });
    await expect(api.adminStartSeason({ body: { startsOn, bots: 24 } })).rejects.toMatchObject({
      status: 409,
      code: "league_full",
    });
    expect(await api.adminStartSeason({ body: { startsOn, bots: 0 } })).toMatchObject({
      season: season + 1,
    });
  });
});

describe("bekleyen kulüpleri lige al (mock)", () => {
  /** Maçları başlamamış sezona çevirir (yeniden başlatarak). */
  const freshSeason = async () => {
    finishLive();
    const season = fixtures[0]!.season;
    await api.adminRestartSeason({ body: { season, startsOn: "2027-01-05", reason } });
    return season;
  };

  it("bekleyen yoksa ya da sezon başladıysa düğme kapalı, nedeni yazılır", async () => {
    await freshSeason();
    renderAdmin("/admin");
    const button = await screen.findByRole("button", { name: /Bekleyen kulüpleri lige al/ });
    expect(await screen.findByText("Sırada bekleyen kulüp yok.")).toBeInTheDocument();
    expect(button).toBeDisabled();
    cleanup();

    // Ligin kalan maçı yoksa kapalı.
    clubs.at(-1)!.joinsSeason = fixtures[0]!.season + 1;
    const league = fixtures.filter((f) => !f.competition || f.competition === "league");
    const saved = league.map((f) => f.status);
    for (const f of league) f.status = "locked";
    renderAdmin("/admin");
    expect(await screen.findByText(/Ligin kalan maçı yok/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Bekleyen kulüpleri lige al/ })).toBeDisabled();
    league.forEach((f, i) => (f.status = saved[i]!));
    delete clubs.at(-1)!.joinsSeason;
  });

  it("sezon başladıysa ne olacağı yazılır ve kulüp ek maç günleriyle lige alınır", async () => {
    const season = await freshSeason();
    const newcomer = clubs.at(-1)!;
    newcomer.joinsSeason = season + 1;
    fixtures.find((f) => !f.competition || f.competition === "league")!.status = "played";
    renderAdmin("/admin");
    expect(await screen.findByText(/İlk 1 hafta yerinde kalır/)).toBeInTheDocument();
    const button = screen.getByRole("button", { name: /Bekleyen kulüpleri lige al/ });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    const dialog = await screen.findByRole("dialog", { name: "Bekleyen kulüpleri lige al" });
    expect(within(dialog).getByText(/Oynanmış maçlar kalır/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/Gerekçe/), { target: { value: reason } });
    fireEvent.change(within(dialog).getByLabelText(/sezon numarasını yaz/), {
      target: { value: String(season) },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Lige al" }));
    expect(await screen.findByRole("status")).toHaveTextContent(/ek maç günü/);
    expect(newcomer.joinsSeason).toBeUndefined();
    expect(await lastAudit()).toMatchObject({
      action: "season.admitJoining",
      after: { midSeason: { playedRounds: 1 } },
    });
  });

  it("ekranda gerekçe ve sezon numarasıyla bekleyen kulüp lige alınır", async () => {
    const season = await freshSeason();
    const newcomer = clubs.at(-1)!;
    newcomer.joinsSeason = season + 1;
    renderAdmin("/admin");
    expect(await screen.findByText(`Sırada bekleyen: ${newcomer.name}`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Bekleyen kulüpleri lige al/ }));
    const dialog = await screen.findByRole("dialog", { name: "Bekleyen kulüpleri lige al" });
    const submit = within(dialog).getByRole("button", { name: "Lige al" });
    fireEvent.change(within(dialog).getByLabelText(/Gerekçe/), { target: { value: reason } });
    expect(submit).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/sezon numarasını yaz/), {
      target: { value: String(season) },
    });
    fireEvent.click(submit);
    expect(await screen.findByRole("status")).toHaveTextContent(`1 kulüp ${season}. sezona alındı`);
    expect(newcomer.joinsSeason).toBeUndefined();
    expect(await lastAudit()).toMatchObject({
      action: "season.admitJoining",
      target: String(season),
    });
    await expect(api.adminAdmitJoiningClubs({ body: { season, reason } })).rejects.toMatchObject({
      status: 409,
      code: "no_joining_clubs",
    });
  });

  it("ekranda kalan maçlar yeni takvime taşınır; ikinci kez düğme kapalı", async () => {
    const season = await freshSeason();
    renderAdmin("/admin");
    const button = await screen.findByRole("button", { name: /Kalan maçları yeni takvime taşı/ });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    const dialog = await screen.findByRole("dialog", { name: "Kalan maçları yeni takvime taşı" });
    expect(dialog).toHaveTextContent(/Oynanmış ve kilitli maçlar yerinde kalır/);
    fireEvent.change(within(dialog).getByLabelText(/Gerekçe/), { target: { value: reason } });
    fireEvent.change(within(dialog).getByLabelText(/sezon numarasını yaz/), {
      target: { value: String(season) },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Taşı" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await lastAudit()).toMatchObject({
      action: "season.reschedule",
      target: String(season),
    });
    expect(await screen.findByText("Kalan maçlar zaten bugünkü takvimde.")).toBeInTheDocument();
  });
});
