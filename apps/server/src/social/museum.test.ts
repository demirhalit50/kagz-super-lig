import type { MatchLineups, Trophy } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import {
  biggestWin,
  mostGoalsInSeason,
  awardedPlayers,
  pickLegends,
  sortTrophies,
  tallyPlayers,
  type PlayedMatch,
} from "./museum";

const entry = (id: string, slot = 0) => ({
  slot,
  playerId: id,
  shirtNumber: null,
  name: `Ad ${id}`,
  position: "ST",
});
const eleven = (prefix: string) => Array.from({ length: 11 }, (_, i) => entry(`${prefix}${i}`, i));

function match(
  over: Partial<PlayedMatch> & { events?: PlayedMatch["events"] },
  season = 1,
  day = 1,
): PlayedMatch {
  const lineups: MatchLineups = {
    home: eleven("h"),
    away: eleven("a"),
    bench: { home: [{ ...entry("hb"), name: "Yedek" }], away: [] },
  };
  return {
    fixtureId: `f${season}-${day}`,
    season,
    side: "home",
    opponentClubId: "rakip",
    goalsFor: 1,
    goalsAgainst: 0,
    scheduledAt: new Date(Date.UTC(2027, 0, day)),
    lineups,
    events: [],
    ...over,
  };
}

const goal = (seq: number, playerId: string, side = "home") => ({
  seq,
  type: "goal",
  side,
  playerId,
});

describe("kulüp müzesi: oyuncu sayımı", () => {
  it("ilk 11 ve oyuna giren yedek maç sayar; kendi kalesine gol ve rakip golü sayılmaz", () => {
    const t = tallyPlayers([
      match({
        events: [
          goal(1, "h9"),
          { seq: 2, type: "substitution", side: "home", playerId: "hb" },
          { seq: 3, type: "ownGoal", side: "away", playerId: "h3" },
          goal(4, "h3", "away"),
          { seq: 5, type: "ownGoal", side: "away", playerId: "a2" },
          goal(6, "a2"),
          goal(7, "a9", "away"),
        ],
      }),
      match({ events: [goal(1, "h9")] }, 2, 9),
    ]);
    expect(t.get("h9")).toMatchObject({ matches: 2, goals: 2 });
    expect(t.get("h9")!.seasons.size).toBe(2);
    expect(t.get("hb")).toMatchObject({ matches: 1, goals: 0, playerName: "Yedek" });
    expect(t.get("h3")!.goals).toBe(0);
    expect(t.has("a2")).toBe(false);
    expect(t.has("a9")).toBe(false);
  });

  it("efsaneler: en çok maç ve en çok gol listeleri birleşir, maç sayısına göre sıralanır", () => {
    const list = [
      match({ events: [goal(1, "h9"), goal(2, "h9"), goal(3, "h8")] }),
      match({ events: [goal(1, "h9"), goal(2, "hb")] }, 1, 2),
    ];
    // h9 ve h8 ikisi de 2 maç; h9 daha çok gol. hb gol attı ama oyuna girmedi (0 maç).
    const legends = pickLegends(tallyPlayers(list), 2, (id) => id !== "h8");
    expect(legends.map((l) => [l.playerId, l.matches, l.goals])).toEqual([
      ["h9", 2, 3],
      ["h8", 2, 1],
    ]);
    expect(legends[1]!.atClub).toBe(false);
    expect(pickLegends(tallyPlayers(list), 3, () => true).map((l) => l.playerId)).toContain("hb");
    expect(legends[0]!.awards).toEqual([]);
  });
});

describe("kulüp müzesi: ödüllü efsaneler", () => {
  it("ödül kazananlar efsaneye eklenir; Yılın Çöpü sayılmaz; maçı yoksa da girer", () => {
    const awarded = awardedPlayers([
      { season: 2, kind: "puskas", playerId: "h9", playerName: "Golcü", position: "ST" },
      { season: 1, kind: "kurdondor", playerId: "h9", playerName: "Golcü", position: "ST" },
      { season: 1, kind: "flop", playerId: "h8", playerName: "Çöp", position: "CM" },
      { season: 1, kind: "youngPlayer", playerId: "y1", playerName: "Genç", position: null },
    ]);
    expect(awarded.map((a) => [a.playerId, a.awards, a.position])).toEqual([
      ["h9", ["kurdondor", "puskas"], "ST"],
      ["y1", ["youngPlayer"], "?"],
    ]);
    const tallies = tallyPlayers([match({ events: [goal(1, "h9")] })]);
    const legends = pickLegends(tallies, 1, () => true, awarded);
    expect(legends.find((l) => l.playerId === "h9")?.awards).toEqual(["kurdondor", "puskas"]);
    expect(legends.at(-1)).toMatchObject({ playerId: "y1", matches: 0, goals: 0, seasons: 0 });
    expect(legends.find((l) => l.playerId === "h8")?.awards ?? []).toEqual([]);
  });
});

describe("kulüp müzesi: rekorlar ve kupa sırası", () => {
  it("en büyük galibiyet: fark, sonra çok gol; galibiyet yoksa null", () => {
    expect(biggestWin([match({ goalsFor: 0, goalsAgainst: 2 })])).toBeNull();
    const best = biggestWin([
      match({ goalsFor: 3, goalsAgainst: 0 }, 1, 1),
      match({ goalsFor: 4, goalsAgainst: 1 }, 1, 2),
      match({ goalsFor: 2, goalsAgainst: 1 }, 1, 3),
    ]);
    expect(best).toMatchObject({ fixtureId: "f1-2", goalsFor: 4, goalsAgainst: 1 });
  });

  it("bir sezonda en çok gol", () => {
    const t = tallyPlayers([
      match({ events: [goal(1, "h9"), goal(2, "h9")] }, 1, 1),
      match({ events: [goal(1, "h9"), goal(2, "h8"), goal(3, "h8"), goal(4, "h8")] }, 2, 2),
    ]);
    expect(mostGoalsInSeason(t)).toMatchObject({ playerId: "h8", season: 2, goals: 3 });
    expect(mostGoalsInSeason(new Map())).toBeNull();
  });

  it("kupalar yeniden eskiye; şampiyonluk aynı sezonun haftalarından önce", () => {
    const t = (season: number, week: number | null): Trophy => ({
      kind: week ? "goalOfWeek" : "league",
      season,
      award: null,
      week,
      playerId: null,
      playerName: null,
      goal: null,
    });
    const sorted = sortTrophies([t(1, 3), t(2, 1), t(1, null), t(1, 7)]);
    expect(sorted.map((x) => [x.season, x.week])).toEqual([
      [2, 1],
      [1, null],
      [1, 7],
      [1, 3],
    ]);
  });
});
