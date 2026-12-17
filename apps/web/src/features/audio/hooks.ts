import type { MatchEvent } from "@kagz/shared";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useClubSongs } from "@/hooks/queries";
import { clubSongSrc, songCueBetween, songUrl, type MatchSongs } from "@/lib/audio/club-songs";
import { MAX_CUE_STEP, cuesBetween } from "@/lib/audio/cues";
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
 * Maçtaki iki kulübün marşı ve gol müziği (GAME_DESIGN › Ses ve müzik › Kulüp marşı ve gol
 * müziği). Yalnızca ses ve maç sesleri açıkken istenir; ev sahibinin marşı ve iki gol müziği
 * önceden indirilir (kazananın marşı maç sonunda).
 */
export function useMatchSongs(
  homeClubId: string | undefined,
  awayClubId: string | undefined,
): MatchSongs | null {
  const prefs = useSoundPrefs();
  const on = prefs.enabled && prefs.match;
  const home = useClubSongs(homeClubId, on).data;
  const away = useClubSongs(awayClubId, on).data;
  const songs = useMemo((): MatchSongs | null => {
    if (!on || (!home && !away)) return null;
    return {
      home: { anthem: clubSongSrc("anthem", home?.anthem), goal: clubSongSrc("goal", home?.goal) },
      away: { anthem: clubSongSrc("anthem", away?.anthem), goal: clubSongSrc("goal", away?.goal) },
    };
  }, [on, home, away]);
  useEffect(() => {
    if (!songs) return;
    const urls = [songs.home.anthem, songs.home.goal, songs.away.goal];
    soundEngine().preloadClubSongs(urls.filter((u): u is string => !!u));
  }, [songs]);
  return songs;
}

/**
 * 2D maç ekranı: açılan olay sayısı arttıkça yeni olayların sesleri çalar (gol, düdük, kaçan
 * fırsat) ve varsa kulüp parçası (maç başında marş, golde gol müziği, maç sonunda kazananın
 * marşı). Zaman çubuğuyla atlanınca ya da duraklatılmışken çalmaz; duraklatınca ya da atlayınca
 * çalan parça söner (maç bitince kazananın marşı sürer).
 */
export function useEventCues(
  events: readonly MatchEvent[],
  count: number,
  t: number,
  playing: boolean,
  songs?: MatchSongs | null,
  /** Kullanıcı zaman çubuğuyla atladıkça değişir: aradaki olaylar seslendirilmez (GAME_DESIGN). */
  seekKey = 0,
) {
  const prev = useRef<number | null>(null);
  const wasPlaying = useRef(false);
  const lastSeek = useRef(seekKey);
  useEffect(() => {
    const from = lastSeek.current === seekKey ? prev.current : null;
    lastSeek.current = seekKey;
    prev.current = count;
    const started = playing && !wasPlaying.current;
    const paused = !playing && wasPlaying.current;
    wasPlaying.current = playing;
    const engine = soundEngine();
    const last = count > 0 ? events[count - 1] : undefined;
    if (!playing) {
      if (paused && last?.type !== "fullTime") engine.stopClubSong();
      return;
    }
    let range: [number, number] | null = null;
    // Oynat'a basıldığı anda olan olay da duyulur (0. saniyedeki başlama düdüğü gibi).
    if (started && last && t - last.t <= START_WINDOW) range = [count - 1, count];
    else if (from !== null) range = [from, count];
    if (!range) return;
    const [a, b] = range;
    if (b < a || b - a > MAX_CUE_STEP) {
      engine.stopClubSong();
      return;
    }
    for (const cue of cuesBetween(events, a, b)) engine.cue(cue);
    const url = songUrl(songs, songCueBetween(events, a, b));
    if (url) engine.playClubSong(url);
  }, [events, count, t, playing, songs, seekKey]);
}

/** Oynat'a basıldığında bu kadar saniye önce olmuş olay da çalar. */
const START_WINDOW = 0.5;
