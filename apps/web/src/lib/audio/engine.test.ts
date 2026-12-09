import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SCENE_RELEASE_MS, SoundEngine, type SoundEngineDeps } from "./engine";
import { SOUND_PREFS_KEY } from "./prefs";

/** Web Audio'nun test için yeten kadarı: düğümler bağlanır, kaç tane kurulduğu sayılır. */
function fakeParam() {
  return {
    value: 0,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  };
}

function fakeContext() {
  const created: string[] = [];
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
    return n;
  };
  const ctx = {
    created,
    currentTime: 0,
    sampleRate: 4000,
    state: "running" as AudioContextState,
    destination: node("destination"),
    createGain: () => node("gain"),
    createBiquadFilter: () => node("filter"),
    createOscillator: () => node("oscillator"),
    createBufferSource: () => node("bufferSource"),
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

function setup(stored?: object) {
  const ctx = fakeContext();
  const music = fakeMusic();
  localStorage.clear();
  if (stored) localStorage.setItem(SOUND_PREFS_KEY, JSON.stringify(stored));
  const createContext = vi.fn(() => ctx as unknown as AudioContext);
  const deps: SoundEngineDeps = {
    createContext,
    createMusicElement: () => music as unknown as HTMLAudioElement,
    storage: () => localStorage,
    fetchBuffer: () => Promise.resolve({ duration: 8 } as AudioBuffer),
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
});
