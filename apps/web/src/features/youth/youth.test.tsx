import { YOUTH_SQUAD_MAX, YouthLineupSchema } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockUser, playersByClub } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { YouthPage } from "@/pages/YouthPage";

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
const youth = (clubId = ownId) => api.getYouthSquad({ params: { clubId } });
const move = (playerId: string, to: "first" | "youth") =>
  api.moveSquadPlayer({ params: { clubId: ownId, playerId }, body: { to } });

describe("PAF uçları (mock)", () => {
  it("kadro herkese açık; maç kadrosu ve kararlar yalnızca sahibine", async () => {
    const own = await youth();
    expect(own.players.length).toBeLessThanOrEqual(YOUTH_SQUAD_MAX);
    expect(own.players.every((y) => y.player.age <= 21)).toBe(true);
    expect(own.decisions).toEqual({});
    const other = await youth("club-2");
    expect(other.players.length).toBeGreaterThan(0);
    expect(other.lineup).toBeNull();
    expect(other.decisions).toBeNull();
    await expect(
      api.saveYouthLineup({ params: { clubId: "club-2" }, body: { lineup: null } }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      api.moveSquadPlayer({
        params: { clubId: "club-2", playerId: other.players[0]!.player.id },
        body: { to: "first" },
      }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("maç kadrosu: 11 + en fazla 7, tekrar yok; null otomatiğe döner", async () => {
    const ids = (await youth()).players.map((y) => y.player.id);
    expect(YouthLineupSchema.safeParse({ starters: ids.slice(0, 10), bench: [] }).success).toBe(
      false,
    );
    expect(
      YouthLineupSchema.safeParse({ starters: ids.slice(0, 11), bench: [ids[0]!] }).success,
    ).toBe(false);
    const lineup = { starters: ids.slice(0, 11), bench: ids.slice(11) };
    const saved = await api.saveYouthLineup({ params: { clubId: ownId }, body: { lineup } });
    expect(saved.lineup).toEqual(lineup);
    const auto = await api.saveYouthLineup({ params: { clubId: ownId }, body: { lineup: null } });
    expect(auto.lineup).toBeNull();
  });

  it("A takıma alma: oyuncu başına haftada bir; ilk 11'den çıkan yerine yedek geçer", async () => {
    const ids = (await youth()).players.map((y) => y.player.id);
    await api.saveYouthLineup({
      params: { clubId: ownId },
      body: { lineup: { starters: ids.slice(0, 11), bench: [ids[11]!] } },
    });
    const firstBefore = playersByClub.get(ownId)!.length;
    const after = await move(ids[0]!, "first");
    expect(after.players.some((y) => y.player.id === ids[0])).toBe(false);
    expect(after.lineup!.starters).toContain(ids[11]);
    expect(after.lineup!.bench).toEqual([]);
    expect(playersByClub.get(ownId)!.length).toBe(firstBefore + 1);
    await expect(move(ids[0]!, "youth")).rejects.toMatchObject({ code: "moved_this_week" });
    await expect(move(ids[0]!, "first")).rejects.toMatchObject({ code: "already_there" });
  });

  it("PAF'a gönderme: 21 yaş sınırı ve 15 kişi", async () => {
    const first = playersByClub.get(ownId)!;
    const old = first.find((p) => p.age > 21)!;
    await expect(move(old.id, "youth")).rejects.toMatchObject({ code: "too_old" });

    const young = first.find((p) => p.age <= 21)!;
    let squad = await youth();
    // PAF'ı 15'e doldurmak için A takımdan genç oyuncu yoksa sahte genç ekle.
    while (squad.players.length < YOUTH_SQUAD_MAX - 1) {
      const filler = { ...young, id: `${ownId}-filler-${squad.players.length}` };
      first.push(filler);
      squad = await move(filler.id, "youth");
    }
    squad = await move(young.id, "youth");
    expect(squad.players).toHaveLength(YOUTH_SQUAD_MAX);
    const another = { ...young, id: `${ownId}-filler-x` };
    first.push(another);
    await expect(move(another.id, "youth")).rejects.toMatchObject({ code: "youth_full" });
  });

  it("PAF oyuncusu tazminatsız bırakılır; kadrodan, maç kadrosundan ve kararlardan çıkar", async () => {
    const ids = (await youth()).players.map((y) => y.player.id);
    const lineup = { starters: ids.slice(0, 11), bench: ids.slice(11) };
    await api.saveYouthLineup({ params: { clubId: ownId }, body: { lineup } });
    const leaving = lineup.starters[0]!;
    const budget = (await api.getClubFinance({ params: { clubId: ownId } })).summary.budget;
    const r = await api.releasePlayer({ params: { clubId: ownId, playerId: leaving } });
    expect(r).toMatchObject({ compensation: 0, summary: { budget } });
    const after = await youth();
    expect(after.players.some((y) => y.player.id === leaving)).toBe(false);
    expect(after.lineup!.starters[0]).toBe(lineup.bench[0]);
    await expect(
      api.releasePlayer({ params: { clubId: ownId, playerId: leaving } }),
    ).rejects.toMatchObject({ status: 404 });
    const theirs = (await youth("club-2")).players[0]!.player.id;
    await expect(
      api.releasePlayer({ params: { clubId: "club-2", playerId: theirs } }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("A takım 25'teyse alma reddedilir", async () => {
    const first = playersByClub.get(ownId)!;
    while (first.length < 25) first.push({ ...first[0]!, id: `${ownId}-pad-${first.length}` });
    const id = (await youth()).players[0]!.player.id;
    await expect(move(id, "first")).rejects.toMatchObject({ code: "first_squad_full" });
  });

  it("21 yaş kararı yalnızca sezon sonu 21'i geçecek oyuncuya", async () => {
    const squad = await youth();
    const out = squad.players.find((y) => y.agesOut)!;
    const stays = squad.players.find((y) => !y.agesOut)!;
    const save = (playerId: string, decision: "pool" | null) =>
      api.saveAgeOutDecision({ params: { clubId: ownId, playerId }, body: { decision } });
    expect((await save(out.player.id, "pool")).decisions).toEqual({ [out.player.id]: "pool" });
    expect((await save(out.player.id, null)).decisions).toEqual({});
    await expect(save(stays.player.id, "pool")).rejects.toMatchObject({ code: "not_aging_out" });
  });

  it("PAF'ın antrenman odağı A takımdan ayrı; yalnızca sahibi", async () => {
    const p = { params: { clubId: ownId } };
    expect((await api.getYouthTraining(p)).focus).toBe("balanced");
    const saved = await api.saveYouthTraining({ ...p, body: { focus: "physical" } });
    expect(saved.focus).toBe("physical");
    expect((await api.getYouthTraining(p)).focus).toBe("physical");
    expect((await api.getTraining(p)).focus).toBe("balanced");
    await expect(
      api.saveYouthTraining({ params: { clubId: "club-2" }, body: { focus: "mental" } }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("PAF ligi: tüm kulüpler tabloda; son hafta golcüleri skorla tutarlı", async () => {
    const league = await api.getYouthLeague();
    expect(league.rows).toHaveLength((await api.listClubs()).length);
    for (const r of league.lastRound!.results) {
      const home = r.scorers.filter((s) => s.clubId === r.homeClubId).length;
      const away = r.scorers.filter((s) => s.clubId === r.awayClubId).length;
      expect([home, away]).toEqual([r.score.home, r.score.away]);
    }
  });
});

function renderPage(path = "/youth") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/youth" element={<YouthPage />} />
          <Route path="/clubs/:clubId/youth" element={<YouthPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("PAF ekranı", () => {
  it("otomatik öneri dolu gelir; rol değişip kaydedilir", async () => {
    renderPage();
    const list = await screen.findByRole("list", { name: "PAF kadrosu" });
    const selects = within(list).getAllByRole("combobox") as HTMLSelectElement[];
    expect(selects.filter((s) => s.value === "starter")).toHaveLength(11);
    expect(screen.getByText(/Şu an otomatik/)).toBeTruthy();

    const save = screen.getByRole("button", { name: "Kadroyu kaydet" });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    const starter = selects.find((s) => s.value === "starter")!;
    const bench = selects.find((s) => s.value === "bench")!;
    fireEvent.change(starter, { target: { value: "bench" } });
    fireEvent.change(bench, { target: { value: "starter" } });
    fireEvent.click(save);
    expect(await screen.findByText("Kaydedildi")).toBeTruthy();
    expect((await youth()).lineup).not.toBeNull();
  });

  it("21 yaş kararları ve PAF ligi kendi sekmesinde görünür", async () => {
    renderPage();
    // Kadro sekmesi açılır; karar listesi ve lig tablosu başta yoktur.
    await screen.findByRole("list", { name: "PAF kadrosu" });
    expect(screen.queryByRole("list", { name: "21 yaş kararları" })).toBeNull();
    expect(screen.queryByRole("table", { name: "PAF ligi puan durumu" })).toBeNull();
    const tabs = within(screen.getByRole("tablist", { name: "PAF bölümleri" }));

    fireEvent.click(tabs.getByRole("tab", { name: /^Sezon sonu/ }));
    const decisions = await screen.findByRole("list", { name: "21 yaş kararları" });
    const sel = within(decisions).getAllByRole("combobox")[0]!;
    fireEvent.change(sel, { target: { value: "release" } });
    await vi.waitFor(async () =>
      expect(Object.values((await youth()).decisions ?? {})).toContain("release"),
    );

    fireEvent.click(tabs.getByRole("tab", { name: "PAF ligi" }));
    expect(await screen.findByRole("table", { name: "PAF ligi puan durumu" })).toBeTruthy();
  });

  it("kaydedilmemiş 11 seçimi sekme değişince kaybolmaz", async () => {
    renderPage();
    const list = await screen.findByRole("list", { name: "PAF kadrosu" });
    const first = within(list).getAllByRole("combobox")[0] as HTMLSelectElement;
    const before = first.value;
    const next = before === "none" ? "bench" : "none";
    fireEvent.change(first, { target: { value: next } });
    const tabs = within(screen.getByRole("tablist", { name: "PAF bölümleri" }));
    fireEvent.click(tabs.getByRole("tab", { name: "PAF ligi" }));
    expect(screen.queryByRole("list", { name: "PAF kadrosu" })).toBeNull();
    fireEvent.click(tabs.getByRole("tab", { name: "Kadro" }));
    const again = within(screen.getByRole("list", { name: "PAF kadrosu" })).getAllByRole(
      "combobox",
    )[0] as HTMLSelectElement;
    expect(again.value).toBe(next);
  });

  it("başka kulübün PAF'ında düzenleme yok", async () => {
    renderPage("/clubs/club-2/youth");
    const list = await screen.findByRole("list", { name: "PAF kadrosu" });
    expect(within(list).queryAllByRole("combobox")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /A takıma al/ })).toBeNull();
    // Dolgu rozeti herkese görünür; kural açıklaması yalnızca kendi PAF'ında.
    expect(within(list).getAllByText("Dolgu").length).toBeGreaterThan(0);
    expect(screen.queryByText(/kadroyu 15'e tamamlamak için gelir/)).toBeNull();
    // Sezon sonu sekmesi yalnızca kendi kulübünde.
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Kadro", "PAF ligi"]);
  });

  it("serbest bırakma onaylanınca oyuncu listeden çıkar; vazgeçilebilir", async () => {
    const [first, second] = (await youth()).players;
    const name = (y: typeof first) => `${y!.player.firstName} ${y!.player.lastName}`;
    renderPage();
    const list = await screen.findByRole("list", { name: "PAF kadrosu" });

    fireEvent.click(within(list).getByRole("button", { name: `${name(second)}: serbest bırak` }));
    expect(screen.getByText(/serbest bırakılsın mı\? Tazminat yok/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Vazgeç" }));
    expect(screen.queryByText(/serbest bırakılsın mı/)).toBeNull();

    fireEvent.click(within(list).getByRole("button", { name: `${name(first)}: serbest bırak` }));
    fireEvent.click(screen.getByRole("button", { name: "Serbest bırak" }));
    expect(await screen.findByText(`${name(first)} serbest bırakıldı.`)).toBeTruthy();
    await vi.waitFor(() =>
      expect(
        within(list).queryByRole("button", { name: `${name(first)}: serbest bırak` }),
      ).toBeNull(),
    );
    expect((await youth()).players.some((y) => y.player.id === first!.player.id)).toBe(false);
  });

  it("dolgu gençler rozetle işaretli; kuralı kendi menajerine yazılır", async () => {
    const fillers = (await youth()).players.filter((y) => y.isFiller);
    expect(fillers.length).toBeGreaterThan(0);
    renderPage();
    const list = await screen.findByRole("list", { name: "PAF kadrosu" });
    expect(within(list).getAllByText("Dolgu")).toHaveLength(fillers.length);
    expect(screen.getByText(/kadroyu 15'e tamamlamak için gelir/)).toBeTruthy();
  });

  it("avcının önerileri: yer varken doğrudan alınır, kadro doluyken yerine gidecek seçilir", async () => {
    const prospects = () => api.getYouthProspects({ params: { clubId: ownId } });
    const nameOf = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;
    // Mock kadro 12 kişi: kullanıcının avcısı olduğu sürece her hafta en az 2 öneri gelir.
    const { prospects: offered, hasScout } = await prospects();
    expect(hasScout).toBe(true);
    expect(offered.length).toBeGreaterThanOrEqual(2);
    await expect(api.getYouthProspects({ params: { clubId: "club-2" } })).rejects.toMatchObject({
      status: 403,
    });

    renderPage();
    const list = await screen.findByRole("list", { name: "Avcının önerileri" });
    const [first, second] = offered.map((p) => p.player);
    fireEvent.click(within(list).getByRole("button", { name: `${nameOf(first!)}: al` }));
    await vi.waitFor(async () => expect((await youth()).players).toHaveLength(13));
    expect((await youth()).players.at(-1)).toMatchObject({ isWeekly: true, isNew: true });

    // Kadroyu 15'e doldur: artık yerine gidecek seçilmeden alınamaz.
    const firstTeam = playersByClub.get(ownId)!;
    const young = firstTeam.find((p) => p.age <= 21)!;
    for (const n of [1, 2]) {
      firstTeam.push({ ...young, id: `${ownId}-extra-${n}` });
      await move(`${ownId}-extra-${n}`, "youth");
    }
    await expect(
      api.acceptYouthProspect({
        params: { clubId: ownId, prospectId: second!.id },
        body: { releasePlayerId: null },
      }),
    ).rejects.toMatchObject({ code: "youth_full" });

    cleanup();
    renderPage();
    const again = await screen.findByRole("list", { name: "Avcının önerileri" });
    fireEvent.click(within(again).getByRole("button", { name: `${nameOf(second!)}: al` }));
    // En zayıf dolgu hazır seçili gelir.
    const select = screen.getByLabelText<HTMLSelectElement>("Kadron dolu. Yerine kim gitsin?");
    const leavingId = select.value;
    expect((await youth()).players.find((y) => y.player.id === leavingId)?.isFiller).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /gelsin, .* gitsin/ }));
    await vi.waitFor(async () => {
      const ids = (await youth()).players.map((y) => y.player.id);
      expect(ids).toContain(second!.id);
      expect(ids).not.toContain(leavingId);
      expect(ids).toHaveLength(YOUTH_SQUAD_MAX);
    });
  });
});
