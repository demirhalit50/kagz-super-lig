import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  CLUB_SONG_KINDS,
  CLUB_SONG_MAX_SECONDS,
  CLUB_SONG_PRESETS,
  checkClubSongFile,
  type MatchEvent,
  type MatchEventType,
  type Side,
} from "@kagz/shared";
import { describe, expect, it } from "vitest";
import {
  clubSongSrc,
  presetSongUrl,
  songCueBetween,
  songCueForEvent,
  songCueInWindow,
  songUrl,
  type MatchSongs,
} from "./club-songs";

function ev(type: MatchEventType, t: number, side: Side | null = "home"): MatchEvent {
  return {
    seq: 0,
    t,
    minute: Math.floor(t / 60),
    type,
    side,
    playerId: null,
    targetPlayerId: null,
    zone: null,
    xg: null,
  } as MatchEvent;
}

const songs: MatchSongs = {
  home: { anthem: "/h-anthem.mp3", goal: "/h-goal.mp3" },
  away: { anthem: null, goal: "/a-goal.mp3" },
};

describe("kulüp marşı ve gol müziği: hangi an hangi parça", () => {
  it("ilk başlama vuruşunda ev sahibinin marşı; golden sonraki başlama vuruşunda değil", () => {
    const events = [ev("kickoff", 0), ev("goal", 30, "away"), ev("kickoff", 40, "home")];
    expect(songCueForEvent(events, 0)).toEqual({ kind: "anthem", side: "home" });
    expect(songCueForEvent(events, 2)).toBeNull();
  });

  it("yalnızca ev sahibinin golünde müzik (kendi kalesine golde de yararlanan); deplasman golünde sessizlik", () => {
    const events = [ev("kickoff", 0), ev("ownGoal", 50, "away"), ev("goal", 50, "home")];
    expect(songCueForEvent(events, 1)).toBeNull();
    expect(songCueForEvent(events, 2)).toEqual({ kind: "goal", side: "home" });
    expect(songCueForEvent([ev("goal", 50, "away")], 0)).toBeNull();
  });

  it("maç sonunda kazananın marşı; beraberlikte yok", () => {
    const won = [ev("kickoff", 0), ev("goal", 10, "away"), ev("fullTime", 5400, null)];
    expect(songCueForEvent(won, 2)).toEqual({ kind: "anthem", side: "away" });
    const draw = [ev("goal", 10, "away"), ev("goal", 20, "home"), ev("fullTime", 5400, null)];
    expect(songCueForEvent(draw, 2)).toBeNull();
  });

  it("2D: büyük atlamada ve geri gidişte parça yok; 3D: maç saati penceresi", () => {
    const events = [ev("kickoff", 0), ev("pass", 3), ev("goal", 30, "home")];
    expect(songCueBetween(events, 0, 1)).toEqual({ kind: "anthem", side: "home" });
    expect(songCueBetween(events, 1, 3)).toEqual({ kind: "goal", side: "home" });
    expect(songCueBetween(events, 3, 1)).toBeNull();
    expect(songCueInWindow(events, 29.5, 30.5)).toEqual({ kind: "goal", side: "home" });
    expect(songCueInWindow(events, 20, 30)).toBeNull();
  });

  it("parça adresi: hazır parça dosyası, yüklenen dosyanın adresi, seçilmemişse null", () => {
    expect(clubSongSrc("anthem", { source: "preset", presetId: "hero" })).toBe(
      "/audio/club/anthem/hero.mp3",
    );
    expect(clubSongSrc("goal", { source: "upload", url: "/api/x.mp3?v=2" })).toBe("/api/x.mp3?v=2");
    expect(clubSongSrc("goal", null)).toBeNull();
    expect(songUrl(songs, { kind: "anthem", side: "away" })).toBeNull();
    expect(songUrl(songs, { kind: "goal", side: "away" })).toBe("/a-goal.mp3");
    expect(songUrl(null, { kind: "goal", side: "away" })).toBeNull();
  });
});

describe("hazır parçalar", () => {
  it("her parçanın dosyası var ve yükleme kurallarına uyar (süre, boyut, MP3)", () => {
    for (const kind of CLUB_SONG_KINDS) {
      for (const p of CLUB_SONG_PRESETS[kind]) {
        const file = readFileSync(
          resolve(__dirname, `../../../public${presetSongUrl(kind, p.id)}`),
        );
        const checked = checkClubSongFile(kind, file);
        expect(checked, `${kind}/${p.id}`).not.toHaveProperty("problem");
        if (!("problem" in checked)) {
          expect(checked.seconds).toBeGreaterThan(CLUB_SONG_MAX_SECONDS[kind] - 4);
        }
      }
    }
  });
});
