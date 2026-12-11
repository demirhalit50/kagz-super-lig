import { useEffect, useSyncExternalStore } from "react";
import { soundEngine } from "@/lib/audio/engine";
import { volumeToGain } from "@/lib/audio/prefs";

/**
 * Marş ve gol müziği önizlemesi ("Dinle"): kulüp sayfasında ve seçim ekranında. Dokunuşla
 * başladığı için ses ana anahtarı kapalıyken de çalar; seviye ses tercihinden gelir. Çalarken
 * menü müziği susar. Aynı anda tek parça çalar.
 */
let el: HTMLAudioElement | null = null;
let current: string | null = null;
let releaseMusic: (() => void) | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const fn of listeners) fn();
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Çalan önizleme (adres) ya da null. */
export const playingPreview = () => current;

export function stopSongPreview(): void {
  if (current === null) return;
  el?.pause();
  current = null;
  releaseMusic?.();
  releaseMusic = null;
  emit();
}

/** Parçayı çalar; aynı parça çalıyorsa durdurur. */
export function toggleSongPreview(url: string): void {
  if (current === url) {
    stopSongPreview();
    return;
  }
  stopSongPreview();
  if (typeof Audio === "undefined") return;
  el ??= new Audio();
  const audio = el;
  audio.src = url;
  audio.volume = volumeToGain(soundEngine().getPrefs().volume);
  const done = () => {
    if (current === url) stopSongPreview();
  };
  audio.onended = done;
  audio.onerror = done;
  current = url;
  releaseMusic = soundEngine().holdMusic();
  emit();
  // iOS yalnızca dokunuşun içinde başlatılan sesi çalar: `play` hemen çağrılır.
  try {
    void (audio.play() as Promise<void> | undefined)?.catch(done);
  } catch {
    done();
  }
}

/** Önizleme durumu; bileşen kapanınca çalan önizleme durur. */
export function useSongPreview(): { playing: string | null; toggle: (url: string) => void } {
  const playing = useSyncExternalStore(subscribe, playingPreview, () => null);
  useEffect(() => stopSongPreview, []);
  return { playing, toggle: toggleSongPreview };
}
