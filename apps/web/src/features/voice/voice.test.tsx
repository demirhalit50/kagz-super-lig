import { LEAGUE_VOICE_ROOM_ID, matchVoiceRoomId } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { soundEngine } from "@/lib/audio/engine";
import { clubs, fixtures, LIVE_FIXTURE_ID, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { banFromVoice } from "@/mocks/voice";
import { VoicePage } from "@/pages/VoicePage";
import { voiceChime } from "./chime";
import { FakeVoiceSession } from "./session";
import { VoiceProvider } from "./VoiceProvider";
import { VoiceBar } from "./VoiceUi";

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

const liveRoomId = matchVoiceRoomId(LIVE_FIXTURE_ID);

describe("sesli odalar (mock)", () => {
  it("lig odası her zaman açık; canlı maçın odası açık, menajer konuşur", async () => {
    const rooms = await api.listVoiceRooms();
    expect(rooms[0]).toMatchObject({ id: LEAGUE_VOICE_ROOM_ID, open: true, canSpeak: true });
    const live = rooms.find((r) => r.id === liveRoomId);
    expect(live).toMatchObject({ kind: "match", open: true, canSpeak: true });
    // 24 saatten uzak maçlar listede yok; oynanmışlar kapalı sayılır.
    const played = fixtures.find((f) => f.status === "played")!;
    expect(rooms.some((r) => r.fixtureId === played.id)).toBe(false);
  });

  it("başkalarının maç odasında seyirci de konuşur", async () => {
    const other = fixtures.find(
      (f) =>
        f.status === "scheduled" &&
        f.homeClubId !== mockUser.clubId &&
        f.awayClubId !== mockUser.clubId,
    )!;
    const saved = { status: other.status, at: other.scheduledAt };
    other.status = "live";
    try {
      const rooms = await api.listVoiceRooms();
      expect(rooms.find((r) => r.fixtureId === other.id)).toMatchObject({
        open: true,
        canSpeak: true,
      });
      const t = await api.joinVoiceRoom({ params: { roomId: matchVoiceRoomId(other.id) } });
      expect(t.canSpeak).toBe(true);
    } finally {
      other.status = saved.status;
      other.scheduledAt = saved.at;
    }
  });

  it("açılmamış maç odasına girilemez", async () => {
    const next = fixtures.find((f) => f.status === "scheduled")!;
    const saved = next.scheduledAt;
    // 2 saat sonra başlıyor: oda 15 dk önce açılır.
    next.scheduledAt = new Date(Date.now() + 2 * 3_600_000).toISOString();
    try {
      const room = (await api.listVoiceRooms()).find((r) => r.fixtureId === next.id)!;
      expect(room.open).toBe(false);
      expect(Date.parse(room.opensAt!)).toBe(Date.parse(next.scheduledAt) - 15 * 60_000);
      await expect(api.joinVoiceRoom({ params: { roomId: room.id } })).rejects.toMatchObject({
        status: 409,
        code: "room_closed",
      });
    } finally {
      next.scheduledAt = saved;
    }
  });

  it("token LiveKit anahtarı taşımaz; çıkarılan kişi giremez", async () => {
    const t = await api.joinVoiceRoom({ params: { roomId: LEAGUE_VOICE_ROOM_ID } });
    expect(Object.keys(t).sort()).toEqual(
      ["canSpeak", "expiresAt", "identity", "roomId", "token", "url"].sort(),
    );
    banFromVoice(LEAGUE_VOICE_ROOM_ID, mockUser.id, Date.now() + 60_000);
    await expect(
      api.joinVoiceRoom({ params: { roomId: LEAGUE_VOICE_ROOM_ID } }),
    ).rejects.toMatchObject({ status: 403, code: "voice_kicked" });
  });

  it("admin çıkarınca kişi düşer ve işlem kaydına yazılır", async () => {
    await api.adminKickVoiceParticipant({
      params: { roomId: LEAGUE_VOICE_ROOM_ID },
      body: { userId: "user-2", reason: "Odada küfür etti" },
    });
    const log = (await api.getAuditLog({ query: { limit: 1 } })).entries[0]!;
    expect(log).toMatchObject({
      action: "voice.kick",
      target: LEAGUE_VOICE_ROOM_ID,
      after: { userId: "user-2", reason: "Odada küfür etti", minutes: 60 },
    });
    const rooms = await api.listVoiceRooms();
    expect(rooms[0]!.participantCount).toBe(2);
    await expect(
      api.adminKickVoiceParticipant({
        params: { roomId: LEAGUE_VOICE_ROOM_ID },
        body: { userId: "user-2", reason: "Yine küfür etti" },
      }),
    ).rejects.toMatchObject({ status: 404, code: "not_found" });
  });
  it("admin ekran paylaşımını durdurur: kişi odada kalır, işlem kaydına yazılır", async () => {
    await api.adminStopVoiceShare({
      params: { roomId: LEAGUE_VOICE_ROOM_ID },
      body: { userId: "user-3", reason: "Uygunsuz görüntü paylaştı" },
    });
    const log = (await api.getAuditLog({ query: { limit: 1 } })).entries[0]!;
    expect(log).toMatchObject({
      action: "voice.stopShare",
      target: LEAGUE_VOICE_ROOM_ID,
      after: { userId: "user-3", reason: "Uygunsuz görüntü paylaştı" },
    });
    expect((await api.listVoiceRooms())[0]!.participantCount).toBe(3);
    await expect(
      api.adminStopVoiceShare({
        params: { roomId: LEAGUE_VOICE_ROOM_ID },
        body: { userId: "user-yok", reason: "Uygunsuz görüntü" },
      }),
    ).rejects.toMatchObject({ status: 404, code: "not_found" });
  });
});

const renderVoice = (qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) =>
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/voice"]}>
        <VoiceProvider>
          <Routes>
            <Route path="/voice" element={<VoicePage />} />
          </Routes>
          <VoiceBar />
        </VoiceProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );

const liveFixture = fixtures.find((f) => f.id === LIVE_FIXTURE_ID)!;
const short = (id: string) => clubs.find((c) => c.id === id)!.shortName;
const liveCard = async () =>
  (
    await screen.findByText(
      `Maç odası: ${short(liveFixture.homeClubId)} – ${short(liveFixture.awayClubId)}`,
      { selector: "ul span" },
    )
  ).closest("li")!;

const leagueCard = async () =>
  (await screen.findByText("Lig odası", { selector: "ul span" })).closest("li")!;

describe("Ses ekranı", () => {
  it("yalnızca menajerleri ve oyundaki son etkinliği gösterir", async () => {
    renderVoice();
    const panel = within(await screen.findByRole("region", { name: "Menajerler · Son görülme" }));
    expect(panel.getAllByRole("listitem")).toHaveLength(2);
    expect(panel.getByText("Çevrimiçi")).toBeInTheDocument();
    expect(panel.getByText("2 saat önce")).toBeInTheDocument();
  });
  it("göz simgesi kendi son görülmesini gizler ve geri açar", async () => {
    renderVoice();
    const panel = within(await screen.findByRole("region", { name: "Menajerler · Son görülme" }));
    fireEvent.click(panel.getByRole("button", { name: "Son görülmemi gizle" }));
    expect(await panel.findByText("—")).toBeInTheDocument();
    expect(panel.queryByText("Çevrimiçi")).toBeNull();
    expect(panel.getByText("2 saat önce")).toBeInTheDocument();
    fireEvent.click(panel.getByRole("button", { name: "Son görülmemi gizle", pressed: true }));
    expect(await panel.findByText("Çevrimiçi")).toBeInTheDocument();
  });
  it("odaya mikrofon kapalı girilir, aç-kapa çalışır, ayrılınca şerit kaybolur", async () => {
    renderVoice();
    fireEvent.click(within(await leagueCard()).getByRole("button", { name: "Katıl" }));
    const bar = await screen.findByRole("region", { name: "Ses odası" });
    const mic = await within(bar).findByRole("button", { name: "Mikrofonu aç" });
    expect(mic).toHaveAttribute("aria-pressed", "false");
    const list = screen.getByRole("list", { name: "Odadaki kişiler" });
    expect(within(list).getByText("(sen)")).toBeInTheDocument();
    expect(within(list).getByText("Hamıbıra")).toBeInTheDocument();
    expect(within(list).getAllByText("Mikrofon kapalı")).toHaveLength(1);

    fireEvent.click(mic);
    expect(await within(bar).findByRole("button", { name: "Mikrofonu kapat" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    fireEvent.click(within(bar).getByRole("button", { name: "Odadan ayrıl" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Ses odası" })).toBeNull());
  });

  it("birini yalnızca kendin için sessize alırsın", async () => {
    renderVoice();
    fireEvent.click(within(await leagueCard()).getByRole("button", { name: "Katıl" }));
    const btn = await screen.findByRole("button", { name: "Emre benim için sessize al" });
    fireEvent.click(btn);
    expect(screen.getByRole("button", { name: "Emre sesini aç" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByText(/senin için sessiz/)).toBeInTheDocument();
  });

  it("admin gerekçeyle çıkarır; kişi listeden düşer", async () => {
    renderVoice();
    fireEvent.click(within(await leagueCard()).getByRole("button", { name: "Katıl" }));
    fireEvent.click(await screen.findByRole("button", { name: "Kerem odadan çıkar" }));
    const dialog = screen.getByRole("dialog");
    const submit = within(dialog).getByRole("button", { name: "Çıkar" });
    expect(submit).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("Gerekçe"), {
      target: { value: "Sürekli bağırıyor" },
    });
    fireEvent.click(submit);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const list = screen.getByRole("list", { name: "Odadaki kişiler" });
    expect(within(list).queryByText("Kerem")).toBeNull();
  });

  it("çıkarılmış kişi girmeye çalışınca açıklama görür", async () => {
    banFromVoice(LEAGUE_VOICE_ROOM_ID, mockUser.id, Date.now() + 60_000);
    renderVoice();
    fireEvent.click(within(await leagueCard()).getByRole("button", { name: "Katıl" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Admin seni bu odadan çıkardı");
    expect(screen.queryByRole("region", { name: "Ses odası" })).toBeNull();
  });

  it("sunucu oturumu bitirince (çıkarma) şerit kapanır ve neden yazılır", async () => {
    const sessions: FakeVoiceSession[] = [];
    const orig = FakeVoiceSession.prototype.subscribe;
    const spy = vi.spyOn(FakeVoiceSession.prototype, "subscribe").mockImplementation(function (
      this: FakeVoiceSession,
      cb,
    ) {
      sessions.push(this);
      return orig.call(this, cb);
    });
    renderVoice();
    fireEvent.click(within(await leagueCard()).getByRole("button", { name: "Katıl" }));
    await screen.findByRole("region", { name: "Ses odası" });
    const bye = vi.spyOn(voiceChime, "leave").mockImplementation(() => undefined);
    act(() => sessions[0]!.end("kicked"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Admin seni odadan çıkardı.");
    expect(screen.queryByRole("region", { name: "Ses odası" })).toBeNull();
    expect(bye).toHaveBeenCalledTimes(1);
    bye.mockRestore();
    spy.mockRestore();
  });

  it("girişte ve çıkışta ses çalar; odadayken oyunun sesi kısılır", async () => {
    const sessions: FakeVoiceSession[] = [];
    const orig = FakeVoiceSession.prototype.subscribe;
    const sub = vi.spyOn(FakeVoiceSession.prototype, "subscribe").mockImplementation(function (
      this: FakeVoiceSession,
      cb,
    ) {
      sessions.push(this);
      return orig.call(this, cb);
    });
    const chime = vi.spyOn(voiceChime, "join").mockImplementation(() => undefined);
    const bye = vi.spyOn(voiceChime, "leave").mockImplementation(() => undefined);
    const release = vi.fn();
    const hold = vi.spyOn(soundEngine(), "holdVoice").mockImplementation(() => release);

    renderVoice();
    fireEvent.click(within(await leagueCard()).getByRole("button", { name: "Katıl" }));
    const bar = await screen.findByRole("region", { name: "Ses odası" });
    await waitFor(() => expect(hold).toHaveBeenCalledTimes(1));
    expect(chime).toHaveBeenCalledTimes(1);

    act(() => sessions[0]!.addParticipant({ identity: "u-new", name: "Yeni", canSpeak: true }));
    const list = screen.getByRole("list", { name: "Odadaki kişiler" });
    expect(await within(list).findByText("Yeni")).toBeInTheDocument();
    expect(chime).toHaveBeenCalledTimes(2);
    expect(bye).not.toHaveBeenCalled();

    // Biri çıkınca çıkış sesi; konuşan değişince ses yok.
    act(() => sessions[0]!.dropParticipant("u-new"));
    await waitFor(() => expect(within(list).queryByText("Yeni")).toBeNull());
    expect(bye).toHaveBeenCalledTimes(1);
    expect(chime).toHaveBeenCalledTimes(2);
    expect(release).not.toHaveBeenCalled();

    // Sen çıkınca da çalar.
    fireEvent.click(within(bar).getByRole("button", { name: "Odadan ayrıl" }));
    await waitFor(() => expect(release).toHaveBeenCalledTimes(1));
    expect(bye).toHaveBeenCalledTimes(2);
    sub.mockRestore();
    chime.mockRestore();
    bye.mockRestore();
    hold.mockRestore();
  });

  describe("ekran paylaşımı", () => {
    /** Bilgisayar tarayıcısı: ekran paylaşımı var (jsdom'da `mediaDevices` yok, telefon gibi). */
    const withDisplayMedia = () =>
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: { getDisplayMedia: vi.fn() },
      });
    afterEach(() => {
      Reflect.deleteProperty(navigator, "mediaDevices");
    });

    it("başkasının ekranı izlenir; admin durdurunca izleme kapanır, sonra sen paylaşırsın", async () => {
      withDisplayMedia();
      renderVoice();
      fireEvent.click(within(await leagueCard()).getByRole("button", { name: "Katıl" }));
      const bar = await screen.findByRole("region", { name: "Ses odası" });
      // Mock lig odasında Emre paylaşıyor: aynı anda tek paylaşım, sen paylaşamazsın.
      expect(
        await within(bar).findByRole("button", { name: "Başkası ekranını paylaşıyor" }),
      ).toBeDisabled();
      expect(within(bar).getByText("Emre ekranını paylaşıyor")).toBeInTheDocument();

      fireEvent.click(within(bar).getByRole("button", { name: "Emre ekranını izle" }));
      expect(screen.getByRole("dialog", { name: "Emre ekranı" })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "İzlemeyi kapat" }));
      expect(screen.queryByRole("dialog", { name: "Emre ekranı" })).toBeNull();

      // Listeden de izlenir; admin durdurunca izleme kendiliğinden kapanır.
      const list = screen.getByRole("list", { name: "Odadaki kişiler" });
      fireEvent.click(within(list).getByRole("button", { name: "Emre ekranını izle" }));
      expect(screen.getByRole("dialog", { name: "Emre ekranı" })).toBeInTheDocument();
      fireEvent.click(within(list).getByRole("button", { name: "Emre ekran paylaşımını durdur" }));
      const sheet = screen.getByRole("dialog", { name: "Emre ekran paylaşımı durdurulsun mu?" });
      fireEvent.change(within(sheet).getByLabelText("Gerekçe"), {
        target: { value: "Uygunsuz görüntü paylaştı" },
      });
      fireEvent.click(within(sheet).getByRole("button", { name: "Durdur" }));
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Emre ekranı" })).toBeNull());
      expect(within(list).getByText("Emre")).toBeInTheDocument();
      expect(within(list).queryByText(/ekranını paylaşıyor/)).toBeNull();

      const share = await within(bar).findByRole("button", { name: "Ekranını paylaş" });
      fireEvent.click(share);
      expect(
        await within(bar).findByRole("button", { name: "Ekran paylaşımını durdur" }),
      ).toHaveAttribute("aria-pressed", "true");
      expect(within(list).getByText(/ekranını paylaşıyor/)).toBeInTheDocument();
      // Kendi ekranını izleme düğmesi yok.
      expect(screen.queryByRole("button", { name: /ekranını izle/ })).toBeNull();
      fireEvent.click(within(bar).getByRole("button", { name: "Ekran paylaşımını durdur" }));
      expect(await within(bar).findByRole("button", { name: "Ekranını paylaş" })).toBeEnabled();
    });

    it("admin senin paylaşımını durdurursa bu bağlantıda yeniden paylaşamazsın", async () => {
      withDisplayMedia();
      const sessions: FakeVoiceSession[] = [];
      const orig = FakeVoiceSession.prototype.subscribe;
      const sub = vi.spyOn(FakeVoiceSession.prototype, "subscribe").mockImplementation(function (
        this: FakeVoiceSession,
        cb,
      ) {
        sessions.push(this);
        return orig.call(this, cb);
      });
      renderVoice();
      fireEvent.click(within(await liveCard()).getByRole("button", { name: "Katıl" }));
      const bar = await screen.findByRole("region", { name: "Ses odası" });
      fireEvent.click(await within(bar).findByRole("button", { name: "Ekranını paylaş" }));
      await within(bar).findByRole("button", { name: "Ekran paylaşımını durdur" });

      act(() => sessions[0]!.revokeShare());
      expect(
        await within(bar).findByRole("button", { name: "Admin paylaşımını durdurdu" }),
      ).toBeDisabled();
      sub.mockRestore();
    });

    it("paylaşım seçiminden vazgeçmek hata göstermez; başka hata gösterir", async () => {
      withDisplayMedia();
      const spy = vi
        .spyOn(FakeVoiceSession.prototype, "setScreenShare")
        .mockRejectedValueOnce(new DOMException("vazgeçti", "NotAllowedError"))
        .mockRejectedValueOnce(new Error("bozuk"));
      renderVoice();
      fireEvent.click(within(await liveCard()).getByRole("button", { name: "Katıl" }));
      const bar = await screen.findByRole("region", { name: "Ses odası" });
      fireEvent.click(await within(bar).findByRole("button", { name: "Ekranını paylaş" }));
      await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
      expect(screen.queryByRole("alert")).toBeNull();
      fireEvent.click(within(bar).getByRole("button", { name: "Ekranını paylaş" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("Ekran paylaşılamadı");
      spy.mockRestore();
    });

    it("telefonda (ekran paylaşımı yok) paylaş düğmesi görünmez, izlenir", async () => {
      renderVoice();
      fireEvent.click(within(await leagueCard()).getByRole("button", { name: "Katıl" }));
      const bar = await screen.findByRole("region", { name: "Ses odası" });
      expect(await within(bar).findByRole("button", { name: "Emre ekranını izle" })).toBeEnabled();
      expect(within(bar).queryByRole("button", { name: /paylaş/ })).toBeNull();
    });
  });

  it("maç bitip oda listeden düşünce bağlantı kapanır", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderVoice(qc);
    fireEvent.click(within(await liveCard()).getByRole("button", { name: "Katıl" }));
    await screen.findByRole("region", { name: "Ses odası" });
    const saved = liveFixture.status;
    liveFixture.status = "played";
    try {
      await act(() => qc.invalidateQueries({ queryKey: ["voice-rooms"] }));
      expect(await screen.findByRole("alert")).toHaveTextContent("Oda kapandı.");
      expect(screen.queryByRole("region", { name: "Ses odası" })).toBeNull();
    } finally {
      liveFixture.status = saved;
    }
  });

  it("maç odasının kapanış anı gelince bağlantı kapanır", async () => {
    const rooms = await api.listVoiceRooms();
    const closesAt = new Date(Date.now() + 300).toISOString();
    server.use(
      http.get("*/api/voice/rooms", () =>
        HttpResponse.json(rooms.map((r) => (r.id === liveRoomId ? { ...r, closesAt } : r))),
      ),
    );
    renderVoice();
    fireEvent.click(within(await liveCard()).getByRole("button", { name: "Katıl" }));
    await screen.findByRole("region", { name: "Ses odası" });
    expect(await screen.findByRole("alert", {}, { timeout: 3000 })).toHaveTextContent(
      "Oda kapandı.",
    );
    expect(screen.queryByRole("region", { name: "Ses odası" })).toBeNull();
  });
});
