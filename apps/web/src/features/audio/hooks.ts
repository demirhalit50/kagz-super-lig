import type { MatchEvent } from "@kagz/shared";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { CrowdTension } from "@/features/match/crowd-tension";
import { useClubSongs } from "@/hooks/queries";
import {
  clubSongSrc,
  defaultGoalSong,
  songCueBetween,
  songUrl,
  type MatchSongs,
} from "@/lib/audio/club-songs";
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

/** Gerilim güncelleme aralığı (ms, gerçek zaman). */
const TENSION_MS = 100;

/**
 * Tribün uğultusu maçın gerilimini izler (GAME_DESIGN › Ses ve müzik). `sample` o anki gerilimi
 * verir; yalnızca maç oynarken ve maç sesleri açıkken çağrılır.
 */
export function useCrowdTension(sample: () => CrowdTension, playing: boolean): void {
  const latest = useRef(sample);
  latest.current = sample;
  const prefs = useSoundPrefs();
  const on = playing && prefs.enabled && prefs.match && prefs.volume > 0;
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => soundEngine().setTension(latest.current()), TENSION_MS);
    return () => clearInterval(timer);
  }, [on]);
}

/**
 * Maçtaki iki kulübün marşı ve gol müziği (GAME_DESIGN › Ses ve müzik › Kulüp marşı ve gol
 * müziği). Yalnızca ses ve maç sesleri açıkken istenir; ev sahibinin marşı ve gol müziği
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
      home: {
        anthem: clubSongSrc("anthem", home?.anthem),
        // Müzik seçmemiş kulübün golü de müziksiz kalmaz: hazır parçalardan biri, hep aynısı.
        goal: clubSongSrc("goal", home?.goal) ?? defaultGoalSong(homeClubId ?? ""),
      },
      away: { anthem: clubSongSrc("anthem", away?.anthem), goal: clubSongSrc("goal", away?.goal) },
    };
  }, [on, home, away, homeClubId]);
  useEffect(() => {
    if (!songs) return;
    const urls = [songs.home.anthem, songs.home.goal];
    soundEngine().preloadClubSongs(urls.filter((u): u is string => !!u));
  }, [songs]);
  return songs;
}

/** Oynamaya başladıktan ilk tribün marşına kadar (sn, gerçek zaman): maç başı marşı bitmiş olur. */
export const CHANT_FIRST = 75;
/** İki tribün marşı arasındaki en kısa ve en uzun süre (sn, gerçek zaman). */
export const CHANT_GAP = [130, 200] as const;
/** Deplasman taraftarının marşı bu oranda kısık duyulur. */
export const CHANT_AWAY = 0.45;
/** O an başka parça çalıyorsa bu kadar sonra yeniden denenir (sn). */
const CHANT_RETRY = 15;

/**
 * Maç oynarken arada bir taraftar marşı (Burak isteği, 2026-12-22): stat ev sahibinindir, dört
 * marştan biri deplasmanındır ve uzaktan, kısık gelir (2026-12-25). Marşı olmayan
 * kulüp atlanır. Süreler gerçek zamandır: hızlı oynatılan maçta sıklaşmaz.
 */
export function useCrowdChants(songs: MatchSongs | null, playing: boolean): void {
  const turn = useRef(0);
  const home = songs?.home.anthem ?? null;
  const away = songs?.away.anthem ?? null;
  useEffect(() => {
    if (!playing || (!home && !away)) return;
    let timer: ReturnType<typeof setTimeout>;
    const wait = (seconds: number) => {
      timer = setTimeout(() => {
        const guest = turn.current % 4 === 2 || !home;
        const url = guest ? (away ?? home) : home;
        if (!url || !soundEngine().playChant(url, url === home ? 1 : CHANT_AWAY))
          return wait(CHANT_RETRY);
        turn.current++;
        wait(CHANT_GAP[0] + Math.random() * (CHANT_GAP[1] - CHANT_GAP[0]));
      }, seconds * 1000);
    };
    wait(CHANT_FIRST);
    return () => clearTimeout(timer);
  }, [home, away, playing]);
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
