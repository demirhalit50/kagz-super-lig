import type { ClubSong, ClubSongKind, MatchEvent, Side } from "@kagz/shared";
import { MAX_CUE_SECONDS, MAX_CUE_STEP } from "./cues";

/**
 * Kulüp marşı ve gol müziği (GAME_DESIGN › Ses ve müzik › Kulüp marşı ve gol müziği): maç
 * başında ev sahibinin marşı, golde golü atan takımın gol müziği, maç sonunda kazananın marşı
 * (beraberlikte çalmaz).
 */
export interface SongCue {
  kind: ClubSongKind;
  side: Side;
}

/** Bir maçtaki iki kulübün parça adresleri (seçilmemişse null). */
export type MatchSongs = Record<Side, Record<ClubSongKind, string | null>>;

/** Hazır parçanın dosyası (`public/audio/club`). */
export function presetSongUrl(kind: ClubSongKind, presetId: string): string {
  return `/audio/club/${kind}/${presetId}.mp3`;
}

/** Kulübün seçtiği parçanın çalınacak adresi (seçilmemişse null). */
export function clubSongSrc(kind: ClubSongKind, song: ClubSong | null | undefined): string | null {
  if (!song) return null;
  return song.source === "preset" ? presetSongUrl(kind, song.presetId) : song.url;
}

/** `events[index]` için çalacak kulüp parçası (yoksa null). */
export function songCueForEvent(events: readonly MatchEvent[], index: number): SongCue | null {
  const e = events[index];
  if (!e) return null;
  switch (e.type) {
    case "kickoff":
      // Yalnızca maçın ilk başlama vuruşu (ikinci yarı ve golden sonrakiler değil).
      return events.findIndex((x) => x.type === "kickoff") === index
        ? { kind: "anthem", side: "home" }
        : null;
    case "goal":
      // Kendi kalesine golde `side` yararlanan takımdır: golü kim kazandıysa onun müziği.
      return e.side ? { kind: "goal", side: e.side } : null;
    case "fullTime": {
      let home = 0;
      let away = 0;
      for (let i = 0; i < index; i++) {
        const g = events[i]!;
        if (g.type !== "goal") continue;
        if (g.side === "home") home++;
        else if (g.side === "away") away++;
      }
      if (home === away) return null;
      return { kind: "anthem", side: home > away ? "home" : "away" };
    }
    default:
      return null;
  }
}

/** Açılan olay sayısı `from`dan `to`ya çıkınca çalacak parça (2D); birden çoksa sonuncusu. */
export function songCueBetween(
  events: readonly MatchEvent[],
  from: number,
  to: number,
): SongCue | null {
  if (to <= from || to - from > MAX_CUE_STEP) return null;
  let cue: SongCue | null = null;
  for (let i = from; i < to; i++) cue = songCueForEvent(events, i) ?? cue;
  return cue;
}

/** Maç saati `fromT`den `toT`ye ilerlerken çalacak parça (3D tekrar); birden çoksa sonuncusu. */
export function songCueInWindow(
  events: readonly MatchEvent[],
  fromT: number,
  toT: number,
): SongCue | null {
  if (toT <= fromT || toT - fromT > MAX_CUE_SECONDS) return null;
  let cue: SongCue | null = null;
  events.forEach((e, i) => {
    if (e.t > fromT && e.t <= toT) cue = songCueForEvent(events, i) ?? cue;
  });
  return cue;
}

/** Parçanın adresi (kulüp seçmediyse ya da parçalar yüklenmediyse null). */
export function songUrl(songs: MatchSongs | null | undefined, cue: SongCue | null): string | null {
  return cue && songs ? songs[cue.side][cue.kind] : null;
}
