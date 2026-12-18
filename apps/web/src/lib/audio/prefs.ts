import { z } from "zod";

/**
 * Ses tercihleri (GAME_DESIGN › Ses ve müzik). Hesaba değil cihaza bağlıdır: tarayıcının yerel
 * deposunda tutulur. Varsayılan kapalıdır; kullanıcı üst çubuktaki hoparlör düğmesiyle açar.
 */
export const SoundPrefsSchema = z.object({
  /** Ana anahtar: kapalıyken hiçbir ses çalmaz ve ses dosyası indirilmez. */
  enabled: z.boolean(),
  /** Ses seviyesi, 0–1. */
  volume: z.number().min(0).max(1),
  /** Menülerde arka plan müziği. */
  music: z.boolean(),
  ui: z.boolean().optional(),
  /** Maç ekranında tribün, gol coşkusu ve düdük. */
  match: z.boolean(),
});
export type SoundPrefs = z.infer<typeof SoundPrefsSchema>;

export const DEFAULT_SOUND_PREFS: SoundPrefs = {
  enabled: false,
  volume: 0.7,
  music: true,
  match: true,
};

export const SOUND_PREFS_KEY = "kagz.sound";

/** Yerel depo yoksa (gizli sekme, kapalı site verisi) ya da bozuksa varsayılanlar döner. */
export function loadSoundPrefs(storage: Storage | null): SoundPrefs {
  try {
    const raw = storage?.getItem(SOUND_PREFS_KEY);
    if (!raw) return DEFAULT_SOUND_PREFS;
    const parsed = SoundPrefsSchema.partial().safeParse(JSON.parse(raw));
    return parsed.success ? { ...DEFAULT_SOUND_PREFS, ...parsed.data } : DEFAULT_SOUND_PREFS;
  } catch {
    return DEFAULT_SOUND_PREFS;
  }
}

/** Yazılamazsa sessizce geçer: tercih yalnızca bu oturumda kalır. */
export function saveSoundPrefs(storage: Storage | null, prefs: SoundPrefs): void {
  try {
    storage?.setItem(SOUND_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Depo dolu ya da kapalı.
  }
}

/** Kaydırıcıdaki doğrusal değer → kulağa eşit aralıklı gelen kazanç. */
export function volumeToGain(volume: number): number {
  const v = Math.min(1, Math.max(0, volume));
  return v * v;
}
