import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  APPLAUSE_URL,
  OPENING_URL,
  SCENE_RELEASE_MS,
  SoundEngine,
  type SoundEngineDeps,
} from "./engine";
import { SOUND_PREFS_KEY } from "./prefs";

/** Web Audio'nun test için yeten kadarı: düğümler bağlanır, kaç tane kurulduğu sayılır. */
function fakeParam() {
  return {
    value: 0,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  };
}

function fakeContext() {
  const created: string[] = [];
  const nodes: {
    kind: string;
    gain: ReturnType<typeof fakeParam>;
    stop: ReturnType<typeof vi.fn>;
  }[] = [];
  const node = (kind: string) => {
    created.push(kind);
    const n = {
      kind,
      connect: (next: unknown) => next,
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      onended: null as (() => void) | null,
      gain: fakeParam(),
      frequency: fakeParam(),
      Q: fakeParam(),
      type: "",
      buffer: null as unknown,
      loop: false,
    };
    nodes.push(n);
    return n;
  };
  const ctx = {
    created,
    nodes,
    currentTime: 0,
    sampleRate: 4000,
    state: "running" as AudioContextState,
    destination: node("destination"),
    createGain: () => node("gain"),
    createBiquadFilter: () => node("filter"),
    createOscillator: () => node("oscillator"),
    createBufferSource: () => node("bufferSource"),
    createConvolver: () => node("convolver"),
    createMediaElementSource: () => node("mediaElement"),
    createBuffer: (_channels: number, length: number, rate: number) => ({
      duration: length / rate,
      getChannelData: () => new Float32Array(length),
    }),
    resume: vi.fn(async () => {
      ctx.state = "running";
    }),
    suspend: vi.fn(async () => {
      ctx.state = "suspended";
    }),
  };
  return ctx;
}

function fakeMusic() {
  const el = {
    paused: true,
    src: "",
    preload: "",
    play: vi.fn(() => {
      el.paused = false;
      return Promise.resolve();
    }),
    pause: vi.fn(() => {
      el.paused = true;
    }),
    addEventListener: vi.fn(),
  };
  return el;
}

function setup(stored?: object, fetchBuffer?: SoundEngineDeps["fetchBuffer"]) {
  const ctx = fakeContext();
  const music = fakeMusic();
  localStorage.clear();
  if (stored) localStorage.setItem(SOUND_PREFS_KEY, JSON.stringify(stored));
  const createContext = vi.fn(() => ctx as unknown as AudioContext);
  const deps: SoundEngineDeps = {
    createContext,
    createMusicElement: () => music as unknown as HTMLAudioElement,
    storage: () => localStorage,
    fetchBuffer: fetchBuffer ?? (() => Promise.resolve({ duration: 8 } as AudioBuffer)),
    document,
  };
  return { engine: new SoundEngine(deps), ctx, music, createContext };
}

describe("ses motoru", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("varsayılan kapalı: hiçbir ses grafiği kurulmaz", () => {
    const { engine, createContext } = setup();
    expect(engine.getPrefs().enabled).toBe(false);
    const release = engine.enterMatch();
    engine.holdCrowd();
    engine.cue("goal");
    release();
    vi.runAllTimers();
    expect(createContext).not.toHaveBeenCalled();
  });

  it("açılınca menüde müzik çalar; tercih cihazda saklanır", () => {
    const { engine, music } = setup();
    engine.update({ enabled: true });
    expect(music.play).toHaveBeenCalled();
    expect(music.paused).toBe(false);
    expect(JSON.parse(localStorage.getItem(SOUND_PREFS_KEY)!)).toMatchObject({ enabled: true });
  });

  it("maç ekranında müzik susar, çıkınca kısa gecikmeyle döner", () => {
    const { engine, music } = setup();
    engine.update({ enabled: true });
    const release = engine.enterMatch();
    vi.runAllTimers();
    expect(music.paused).toBe(true);
    release();
    vi.advanceTimersByTime(SCENE_RELEASE_MS - 10);
    expect(music.paused).toBe(true);
    vi.advanceTimersByTime(20);
    expect(music.paused).toBe(false);
  });

  it("menü müziği kapalıysa yalnızca maç sesleri", () => {
    const { engine, music, ctx } = setup();
    engine.update({ enabled: true, music: false });
    vi.runAllTimers();
    expect(music.paused).toBe(true);
    engine.enterMatch();
    const before = ctx.created.filter((k) => k === "oscillator").length;
    engine.cue("whistleShort");
    expect(ctx.created.filter((k) => k === "oscillator").length).toBeGreaterThan(before);
  });

  it("maç sesleri kapalıysa düdük çalmaz; aynı ses üst üste binmez", () => {
    const { engine, ctx } = setup();
    engine.update({ enabled: true, match: false });
    engine.enterMatch();
    const count = () => ctx.created.filter((k) => k === "oscillator").length;
    const before = count();
    engine.cue("whistleShort");
    expect(count()).toBe(before);

    engine.update({ match: true });
    engine.cue("whistleShort");
    const once = count();
    expect(once).toBeGreaterThan(before);
    engine.cue("whistleShort");
    expect(count()).toBe(once);
  });

  it("ses açıkken sayfa yüklendiyse ilk dokunuşta başlar", () => {
    const { createContext, music } = setup({ enabled: true });
    expect(createContext).not.toHaveBeenCalled();
    document.dispatchEvent(new Event("pointerup"));
    expect(createContext).toHaveBeenCalledTimes(1);
    expect(music.play).toHaveBeenCalled();
    document.dispatchEvent(new Event("pointerup"));
    expect(createContext).toHaveBeenCalledTimes(1);
  });

  it("tanıtımda müzik ve çıkış alkışı aynı saate bağlı, atlayınca ikisi de durur", async () => {
    const { engine, ctx } = setup();
    engine.update({ enabled: true });
    engine.enterMatch();
    const nodes = vi.spyOn(ctx, "createBufferSource");
    const stop = engine.startOpening(5, 13, 20);
    await vi.advanceTimersByTimeAsync(0);
    const sources = nodes.mock.results.map((r) => r.value);
    expect(sources).toHaveLength(2);
    expect(sources.some((n) => n.start.mock.calls[0][0] === 8)).toBe(true);
    expect(sources.some((n) => n.start.mock.calls[0][1] === 5)).toBe(true);
    stop();
    for (const n of sources) expect(n.stop).toHaveBeenCalledTimes(1);
  });

  it("müzik tercihi kapalıyken yalnızca alkış, maç sesleri kapalıyken hiçbiri indirilmez", async () => {
    const fetch = vi.fn(async () => ({ duration: 21 }) as AudioBuffer);
    const { engine } = setup(undefined, fetch);
    engine.update({ enabled: true, match: false, music: false });
    engine.enterMatch();
    const stop = engine.startOpening(0, 13, 20);
    expect(fetch).not.toHaveBeenCalled();
    engine.update({ match: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(expect.anything(), APPLAUSE_URL);
    engine.update({ music: true });
    expect(fetch).toHaveBeenCalledWith(expect.anything(), OPENING_URL);
    stop();
  });

  it("geç indirilen ses atlanan tanıtımdan sonra çalmaz", async () => {
    const { engine, ctx } = setup();
    engine.update({ enabled: true });
    engine.enterMatch();
    const nodes = vi.spyOn(ctx, "createBufferSource");
    engine.startOpening(0, 13, 20)();
    await vi.runAllTimersAsync();
    expect(nodes).not.toHaveBeenCalled();
  });

  it("uğultu gerilimi izler; duraklatınca ve maç sesleri kapalıyken güncellenmez", () => {
    const { engine, ctx } = setup();
    const danger = { home: 1, away: 0, hush: false };
    const sets = () => ctx.nodes.reduce((n, x) => n + x.gain.setTargetAtTime.mock.calls.length, 0);
    engine.update({ enabled: true });
    engine.enterMatch();
    engine.setTension(danger);
    expect(sets()).toBe(0);
    const pause = engine.holdCrowd();
    const peak = () =>
      Math.max(
        ...ctx.nodes.map((x) => (x.gain.setTargetAtTime.mock.calls.at(-1)?.[0] as number) ?? 0),
      );
    ctx.currentTime = 0.1;
    engine.setTension(danger);
    const early = peak();
    ctx.currentTime = 0.3;
    engine.setTension(danger);
    expect(peak()).toBeGreaterThan(early);
    pause();
    const before = sets();
    engine.setTension(danger);
    expect(sets()).toBe(before);
    engine.holdCrowd();
    engine.update({ match: false });
    engine.setTension(danger);
    expect(sets()).toBe(before);
  });

  it("gol müziği çalarken uğultu kısılır, bitince döner", async () => {
    const { engine, ctx } = setup();
    engine.update({ enabled: true });
    engine.enterMatch();
    await vi.runAllTimersAsync();
    const ducked = () =>
      ctx.nodes.filter((n) => n.gain.linearRampToValueAtTime.mock.calls.at(-1)?.[0] === 0.75);
    expect(ducked()).toHaveLength(0);
    engine.playClubSong("/goal.mp3");
    await vi.runAllTimersAsync();
    const [duck] = ducked();
    expect(duck).toBeDefined();
    engine.stopClubSong();
    expect(duck!.gain.linearRampToValueAtTime.mock.calls.at(-1)?.[0]).toBe(1);
  });

  describe("kulüp marşı ve gol müziği", () => {
    const sources = (ctx: ReturnType<typeof fakeContext>) =>
      ctx.created.filter((k) => k === "bufferSource").length;
    /** Kulüp parçası indirmeleri (alkış dosyası sayılmaz). */
    const songFetches = (fn: { mock: { calls: unknown[][] } }) =>
      fn.mock.calls.filter((c) => c[1] !== APPLAUSE_URL).length;

    it("maç ekranında çalar; yenisi gelince eskisi söner; ses kapalıyken çalmaz", async () => {
      const fetchBuffer = vi.fn(() => Promise.resolve({ duration: 30 } as AudioBuffer));
      const { engine, ctx } = setup(undefined, fetchBuffer);
      engine.playClubSong("/audio/club/anthem/hero.mp3");
      expect(songFetches(fetchBuffer)).toBe(0);

      engine.update({ enabled: true });
      engine.enterMatch();
      const before = sources(ctx);
      engine.playClubSong("/audio/club/anthem/hero.mp3");
      await vi.runAllTimersAsync();
      expect(sources(ctx)).toBe(before + 1);
      engine.playClubSong("/audio/club/goal/fever.mp3");
      await vi.runAllTimersAsync();
      expect(sources(ctx)).toBe(before + 2);
      // Aynı parça bir daha indirilmez.
      engine.playClubSong("/audio/club/anthem/hero.mp3");
      await vi.runAllTimersAsync();
      expect(songFetches(fetchBuffer)).toBe(2);

      engine.update({ match: false });
      engine.playClubSong("/audio/club/goal/fever.mp3");
      await vi.runAllTimersAsync();
      expect(sources(ctx)).toBe(before + 3);
    });

    it("geç yüklenen ya da arada durdurulan parça çalmaz; ekrandan çıkınca bellek boşalır", async () => {
      let resolve: (b: AudioBuffer) => void = () => undefined;
      const fetchBuffer = vi.fn(
        () => new Promise<AudioBuffer>((r) => (resolve = r)),
      ) as unknown as SoundEngineDeps["fetchBuffer"];
      const { engine, ctx } = setup(undefined, fetchBuffer);
      engine.update({ enabled: true });
      const release = engine.enterMatch();
      const before = sources(ctx);
      engine.playClubSong("/a.mp3");
      engine.stopClubSong();
      resolve({ duration: 30 } as AudioBuffer);
      await vi.runAllTimersAsync();
      expect(sources(ctx)).toBe(before);

      engine.playClubSong("/b.mp3");
      ctx.currentTime = 10;
      resolve({ duration: 30 } as AudioBuffer);
      await vi.runAllTimersAsync();
      expect(sources(ctx)).toBe(before);

      release();
      await vi.runAllTimersAsync();
      engine.enterMatch();
      engine.preloadClubSongs(["/b.mp3"]);
      expect(songFetches(fetchBuffer as unknown as { mock: { calls: unknown[][] } })).toBe(3);
    });

    it("sesli sohbette menü müziği ve maç sesleri kısılır, ayrılınca eski seviyesine döner", () => {
      const { engine, ctx } = setup();
      engine.update({ enabled: true });
      // Kurulum sırası: ana kazanç, müzik yolu, maç yolu.
      const [, musicBus, matchBus] = ctx.nodes.filter((n) => n.kind === "gain");
      const target = (n: (typeof ctx.nodes)[number] | undefined) =>
        n!.gain.linearRampToValueAtTime.mock.calls.at(-1)?.[0] as number;
      const music = target(musicBus);
      expect(music).toBeGreaterThan(0);

      const release = engine.holdVoice();
      expect(target(musicBus)).toBeCloseTo(music * 0.3);
      const leaveMatch = engine.enterMatch();
      expect(target(matchBus)).toBeCloseTo(0.5);

      release();
      release(); // ikinci çağrı bir şey yapmaz
      expect(target(matchBus)).toBeCloseTo(1);
      leaveMatch();
      vi.runAllTimers();
      expect(target(musicBus)).toBeCloseTo(music);
    });

    it("tribün marşı çalan parçanın arasına girmez; gol müziği marşı susturur", async () => {
      const fetchBuffer = vi.fn(() => Promise.resolve({ duration: 30 } as AudioBuffer));
      const { engine, ctx } = setup(undefined, fetchBuffer);
      expect(engine.playChant("/a.mp3")).toBe(false);
      engine.update({ enabled: true });
      engine.enterMatch();
      await vi.runAllTimersAsync();
      const before = sources(ctx);

      engine.playClubSong("/goal.mp3");
      // Gol müziği daha inerken de marş onun yerini almaz.
      expect(engine.playChant("/a.mp3")).toBe(false);
      await vi.runAllTimersAsync();
      expect(engine.playChant("/a.mp3")).toBe(false);
      expect(sources(ctx)).toBe(before + 1);

      engine.stopClubSong();
      expect(engine.playChant("/a.mp3")).toBe(true);
      await vi.runAllTimersAsync();
      expect(sources(ctx)).toBe(before + 2);
      const chant = ctx.nodes.filter((n) => n.kind === "bufferSource").at(-1)!;
      engine.playClubSong("/goal.mp3");
      await vi.runAllTimersAsync();
      expect(chant.stop).toHaveBeenCalled();
      expect(sources(ctx)).toBe(before + 3);
    });

    it("maçtaki ses düğmesi ilk kez açılınca menü müziğini açmaz, ayar varsa ona dokunmaz", () => {
      const first = setup();
      first.engine.setMatchSound(true);
      expect(first.engine.getPrefs()).toMatchObject({ enabled: true, match: true, music: false });
      first.engine.setMatchSound(false);
      expect(first.engine.getPrefs()).toMatchObject({ enabled: true, match: false });

      const saved = setup();
      saved.engine.update({ enabled: false, volume: 0 });
      saved.engine.setMatchSound(true);
      expect(saved.engine.getPrefs()).toMatchObject({ enabled: true, music: true, volume: 0.7 });
    });

    it("dinlerken menü müziği susar, bitince döner", () => {
      const { engine, music } = setup();
      engine.update({ enabled: true });
      const release = engine.holdMusic();
      vi.runAllTimers();
      expect(music.paused).toBe(true);
      release();
      expect(music.paused).toBe(false);
    });
  });
});
