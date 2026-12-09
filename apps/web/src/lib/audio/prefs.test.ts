import { describe, expect, it } from "vitest";
import {
  DEFAULT_SOUND_PREFS,
  SOUND_PREFS_KEY,
  loadSoundPrefs,
  saveSoundPrefs,
  volumeToGain,
} from "./prefs";

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, v),
  };
}

describe("ses tercihleri", () => {
  it("varsayılan kapalı", () => {
    expect(DEFAULT_SOUND_PREFS.enabled).toBe(false);
    expect(loadSoundPrefs(memoryStorage())).toEqual(DEFAULT_SOUND_PREFS);
    expect(loadSoundPrefs(null)).toEqual(DEFAULT_SOUND_PREFS);
  });

  it("kaydedilen tercih geri okunur", () => {
    const storage = memoryStorage();
    const prefs = { enabled: true, volume: 0.4, music: false, match: true };
    saveSoundPrefs(storage, prefs);
    expect(loadSoundPrefs(storage)).toEqual(prefs);
  });

  it("eksik alanlar varsayılandan, bozuk kayıt varsayılana döner", () => {
    expect(
      loadSoundPrefs(memoryStorage({ [SOUND_PREFS_KEY]: JSON.stringify({ enabled: true }) })),
    ).toEqual({ ...DEFAULT_SOUND_PREFS, enabled: true });
    expect(loadSoundPrefs(memoryStorage({ [SOUND_PREFS_KEY]: "{bozuk" }))).toEqual(
      DEFAULT_SOUND_PREFS,
    );
    expect(
      loadSoundPrefs(memoryStorage({ [SOUND_PREFS_KEY]: JSON.stringify({ volume: 7 }) })),
    ).toEqual(DEFAULT_SOUND_PREFS);
  });

  it("depo hata verirse sessizce geçer", () => {
    const broken = {
      ...memoryStorage(),
      getItem: () => {
        throw new Error("kapalı");
      },
      setItem: () => {
        throw new Error("dolu");
      },
    } as Storage;
    expect(loadSoundPrefs(broken)).toEqual(DEFAULT_SOUND_PREFS);
    expect(() => saveSoundPrefs(broken, DEFAULT_SOUND_PREFS)).not.toThrow();
  });

  it("ses seviyesi kazanca karesel çevrilir ve sınırlanır", () => {
    expect(volumeToGain(0)).toBe(0);
    expect(volumeToGain(0.5)).toBeCloseTo(0.25);
    expect(volumeToGain(1)).toBe(1);
    expect(volumeToGain(2)).toBe(1);
    expect(volumeToGain(-1)).toBe(0);
  });
});
