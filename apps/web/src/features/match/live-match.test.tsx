import { GOAL_PAUSE_MS, type LiveMessage, type LiveState, type MatchEvent } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { clubs, fixtures, getResult, LIVE_FIXTURE_ID, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import {
  applyLiveMessage,
  emptyLiveStore,
  liveTimeNow,
  requestSecondsLeft,
  speedControlView,
} from "./live-store";
import { openingData } from "./MatchOpening";
import { LiveMatchViewer } from "./LiveMatchViewer";
import { liveRetryDelayMs } from "./useLiveMatch";

const START = Date.parse("2026-11-30T18:00:00.000Z");
const live = fixtures.find((f) => f.id === LIVE_FIXTURE_ID)!;
const result = getResult(live);
const side = live.homeClubId === mockUser.clubId ? "home" : "away";

function state(over: Partial<LiveState> = {}): LiveState {
  return {
    fixtureId: LIVE_FIXTURE_ID,
    phase: "live",
    serverNow: new Date(START + 60_000).toISOString(),
    clock: { startedAt: new Date(START).toISOString(), speedChanges: [], endMatchSeconds: 5400 },
    speed: 1,
    speedRequest: null,
    connected: { home: true, away: true },
    role: side,
    score: { home: 0, away: 0 },
    ...over,
  };
}
const ev = (seq: number, t: number, type: MatchEvent["type"] = "pass"): MatchEvent => ({
  ...result.events[0]!,
  seq,
  t,
  minute: Math.floor(t / 60),
  type,
});

describe("canlı depo", () => {
  it("sunucu saati farkını alır; saat sunucuya göre ilerler", () => {
    // Cihaz saati sunucudan 5 sn geride.
    const s = applyLiveMessage(emptyLiveStore, { type: "state", state: state() }, START + 55_000);
    expect(s.offsetMs).toBe(5_000);
    expect(liveTimeNow(s, START + 55_000)?.matchSeconds).toBeCloseTo(180);
  });

  it("saat farkı geciken mesajla geri gitmez; büyük düşüşte yenilenir", () => {
    let s = applyLiveMessage(emptyLiveStore, { type: "state", state: state() }, START + 55_000);
    expect(s.offsetMs).toBe(5_000);
    // Aynı serverNow, 300 ms geç gelen mesaj: fark 4,7 sn ölçülür ama 5 sn kalır.
    s = applyLiveMessage(s, { type: "state", state: state() }, START + 55_300);
    expect(s.offsetMs).toBe(5_000);
    // Daha az gecikmeli mesaj: fark büyür.
    s = applyLiveMessage(s, { type: "state", state: state() }, START + 54_900);
    expect(s.offsetMs).toBe(5_100);
    // Cihaz saati 10 sn ileri alındı: yeni fark alınır.
    s = applyLiveMessage(s, { type: "state", state: state() }, START + 65_000);
    expect(s.offsetMs).toBe(-5_000);
  });

  it("olayları seq'e göre tekilleştirir, konumları sıraya yazar, geçersizi yok sayar", () => {
    let s = applyLiveMessage(emptyLiveStore, { type: "events", events: [ev(0, 1), ev(1, 2)] }, 0);
    s = applyLiveMessage(s, { type: "events", events: [ev(1, 2), ev(2, 3)] }, 0);
    expect(s.events.map((e) => e.seq)).toEqual([0, 1, 2]);
    const f = result.frames.slice(0, 4);
    s = applyLiveMessage(s, { type: "frames", from: 0, frames: f.slice(0, 2) }, 0);
    s = applyLiveMessage(s, { type: "frames", from: 2, frames: f.slice(2) }, 0);
    expect(s.frames).toHaveLength(4);
    expect(applyLiveMessage(s, { type: "frames", from: 9, frames: f }, 0)).toBe(s);
    expect(applyLiveMessage(s, { type: "gizli", seed: "x" }, 0)).toBe(s);
  });

  it("açılmış gol saati duraklatır", () => {
    // serverNow = START+60 sn, cihaz START → fark 60 sn; gol (30. maç sn) = 10. gerçek sn.
    let s = applyLiveMessage(emptyLiveStore, { type: "state", state: state() }, START);
    s = applyLiveMessage(s, { type: "events", events: [ev(0, 30, "goal")] }, START);
    expect(liveTimeNow(s, START - 50_000)).toMatchObject({ goalPause: true });
    expect(liveTimeNow(s, START - 50_000 + GOAL_PAUSE_MS + 1)?.goalPause).toBe(false);
  });

  it("hız kontrolü görünümü", () => {
    const other = side === "home" ? "away" : "home";
    const req = (by: "home" | "away") => ({
      by,
      speed: 2 as const,
      expiresAt: new Date(START + 90_000).toISOString(),
    });
    expect(speedControlView(state({ role: "spectator" })).kind).toBe("spectator");
    expect(speedControlView(state()).kind).toBe("ask");
    expect(speedControlView(state({ speedRequest: req(side) })).kind).toBe("waiting");
    expect(speedControlView(state({ speedRequest: req(other) })).kind).toBe("answer");
    expect(speedControlView(state({ speed: 2 })).kind).toBe("fast");
    expect(speedControlView(state({ speed: 5, adminSpeed: 5 }))).toEqual({
      kind: "locked",
      speed: 5,
    });
    expect(speedControlView(state({ role: "spectator", adminSpeed: 60 })).kind).toBe("locked");
    expect(speedControlView(state({ adminSpeed: 1 })).kind).toBe("ask");
    const s = applyLiveMessage(
      emptyLiveStore,
      { type: "state", state: state({ speedRequest: req(other) }) },
      START + 60_000,
    );
    expect(requestSecondsLeft(s, START + 60_000)).toBe(30);
  });
});

// --- Ekran: sahte EventSource ile ---

class FakeEventSource {
  static last: FakeEventSource | null = null;
  static CLOSED = 2;
  readyState = 0;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((e: MessageEvent<string>) => void) | null = null;
  closed = false;
  constructor(public url: string) {
    FakeEventSource.last = this;
  }
  push(msg: LiveMessage) {
    act(() => this.onmessage?.({ data: JSON.stringify(msg) } as MessageEvent<string>));
  }
  close() {
    this.closed = true;
  }
  /** Sunucu bağlantıyı reddetti: tarayıcı vazgeçer, akış kapanır. */
  refuse() {
    this.readyState = FakeEventSource.CLOSED;
    act(() => this.onerror?.());
  }
}

const realFetch = globalThis.fetch;
const server = setupServer(...handlers);
beforeAll(() => {
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    realFetch(typeof input === "string" ? new URL(input, location.origin) : input, init),
  );
  vi.stubGlobal("EventSource", FakeEventSource);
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

function renderViewer() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <LiveMatchViewer
        opening={openingData(
          live,
          clubs.find((c) => c.id === live.homeClubId),
          clubs.find((c) => c.id === live.awayClubId),
          null,
          result.lineups,
        )}
        fixtureId={LIVE_FIXTURE_ID}
        lineups={result.lineups}
        homeName="Ev"
        awayName="Dep"
      />
    </QueryClientProvider>,
  );
}

describe("canlı maç ekranı", () => {
  it("yalnızca beklerken tanıtım gösterir ve canlı akış gelince anında kaldırır", () => {
    renderViewer();
    const es = FakeEventSource.last!;
    const intro = () => screen.queryByRole("region", { name: "Takım tanıtımı" });
    expect(intro()).toBeNull();
    es.push({
      type: "state",
      state: state({ phase: "waiting", serverNow: new Date().toISOString() }),
    });
    expect(intro()).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Tanıtımı beklet" }));
    es.push({
      type: "state",
      state: state({ phase: "live", serverNow: new Date().toISOString() }),
    });
    expect(intro()).toBeNull();
    expect(screen.getByText("CANLI")).toBeVisible();
  });
  it("akışa bağlanır; 2x isteği gönderir, onay beklerken vazgeçebilir", async () => {
    renderViewer();
    const es = FakeEventSource.last!;
    expect(es.url).toBe(`/api/matches/${LIVE_FIXTURE_ID}/live`);
    expect(screen.getByText("Canlı yayına bağlanılıyor…")).toBeInTheDocument();

    es.push({ type: "state", state: state({ serverNow: new Date().toISOString() }) });
    es.push({ type: "frames", from: 0, frames: result.frames.slice(0, 10) });
    expect(screen.getByText("CANLI")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Duraklat|Oynat|Sonuca atla/ })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "2x iste" }));
    expect(await screen.findByText(/Rakibin onayı bekleniyor/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Vazgeç" }));
    expect(await screen.findByRole("button", { name: "2x iste" })).toBeInTheDocument();
  });

  it("rakibin isteğini kabul edince 2x olur; seyirciye hız düğmesi çıkmaz", async () => {
    const { unmount } = renderViewer();
    const other = side === "home" ? "away" : "home";
    FakeEventSource.last!.push({
      type: "state",
      state: state({
        serverNow: new Date().toISOString(),
        speedRequest: {
          by: other,
          speed: 2,
          expiresAt: new Date(Date.now() + 20_000).toISOString(),
        },
      }),
    });
    // Makine yüklüyken geri sayım ekrana gelmeden 19'a düşebilir.
    expect(screen.getByText(/Rakip 2x istiyor \((19|20) sn\)/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Kabul" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reddet" })).toBeInTheDocument();
    unmount();
    expect(FakeEventSource.last!.closed).toBe(true);

    renderViewer();
    FakeEventSource.last!.push({
      type: "state",
      state: state({ role: "spectator", serverNow: new Date().toISOString() }),
    });
    expect(screen.getByText(/hızı menajerler seçer/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "2x iste" })).toBeNull();
  });
});

describe("canlı akış kapanınca", () => {
  it("bekleme artarak 30 sn'ye çıkar", () => {
    expect([0, 1, 2, 3, 4, 5].map(liveRetryDelayMs)).toEqual([
      2000, 4000, 8000, 16000, 30000, 30000,
    ]);
  });

  it("sunucu reddederse ekran yeniden bağlanır; ekrandan çıkınca deneme durur", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { unmount } = renderViewer();
      const first = FakeEventSource.last!;
      first.refuse();
      expect(first.closed).toBe(true);
      expect(screen.getByText(/yeniden bağlanılıyor/)).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(liveRetryDelayMs(0)));
      const second = FakeEventSource.last!;
      expect(second).not.toBe(first);
      act(() => second.onopen?.());
      expect(screen.queryByText(/yeniden bağlanılıyor/)).toBeNull();

      second.refuse();
      unmount();
      act(() => vi.advanceTimersByTime(60_000));
      expect(FakeEventSource.last).toBe(second);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("canlı kondisyon", () => {
  it("örnekler dakika sırasıyla birikir, tekrarlar atılır", () => {
    const sample = (minute: number) => ({
      minute,
      home: Array(11).fill(90),
      away: Array(11).fill(80),
    });
    let s = applyLiveMessage(
      emptyLiveStore,
      { type: "condition", samples: [sample(0), sample(1)] },
      0,
    );
    s = applyLiveMessage(s, { type: "condition", samples: [sample(1), sample(2)] }, 0);
    expect(s.condition.map((c) => c.minute)).toEqual([0, 1, 2]);
  });
});
