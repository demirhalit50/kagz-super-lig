import type { MatchEvent } from "@kagz/shared";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { cuesBetween } from "@/lib/audio/cues";
import { soundEngine } from "@/lib/audio/engine";
import type { SoundPrefs } from "@/lib/audio/prefs";

/** Ses tercihleri (değişince yeniden çizer). */
export function useSoundPrefs(): SoundPrefs {
  const engine = soundEngine();
  return useSyncExternalStore(engine.subscribe, engine.getPrefs, engine.getPrefs);
}

/**
 * Maç ekranı (2D ya da 3D): açık kaldığı sürece menü müziği susar; `playing` iken tribün
 * uğultusu gelir.
 */
export function useMatchSoundscape(playing: boolean): void {
  useEffect(() => soundEngine().enterMatch(), []);
  useEffect(() => (playing ? soundEngine().holdCrowd() : undefined), [playing]);
}

/**
 * 2D maç ekranı: açılan olay sayısı arttıkça yeni olayların sesleri çalar (gol, düdük, kaçan
 * fırsat). Zaman çubuğuyla atlanınca ya da duraklatılmışken çalmaz.
 */
export function useEventCues(
  events: readonly MatchEvent[],
  count: number,
  t: number,
  playing: boolean,
) {
  const prev = useRef<number | null>(null);
  const wasPlaying = useRef(false);
  useEffect(() => {
    const from = prev.current;
    prev.current = count;
    const started = playing && !wasPlaying.current;
    wasPlaying.current = playing;
    if (!playing) return;
    // Oynat'a basıldığı anda olan olay da duyulur (0. saniyedeki başlama düdüğü gibi).
    const last = count > 0 ? events[count - 1] : undefined;
    if (started && last && t - last.t <= START_WINDOW) {
      for (const cue of cuesBetween(events, count - 1, count)) soundEngine().cue(cue);
      return;
    }
    if (from === null) return;
    for (const cue of cuesBetween(events, from, count)) soundEngine().cue(cue);
  }, [events, count, t, playing]);
}

/** Oynat'a basıldığında bu kadar saniye önce olmuş olay da çalar. */
const START_WINDOW = 0.5;
