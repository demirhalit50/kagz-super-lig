import type { MatchEventType, Role, Side, TeamInstructions } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import type { EngineTeam, MatchResult } from "./types";

/**
 * Olay seçici ve olasılık çarpanları maç düzeyinde: takım talimatları, roller ve özellikler
 * beklenen yönde fark yaratıyor mu? Her karşılaştırma aynı seed kümesiyle oynanır (ortak rastgele
 * sayılar), böylece fark yalnızca değiştirilen ayardan gelir. Sonuçlar deterministiktir.
 */

const N = 100;
const [A, B] = makeBalancedTeams("selector", 2) as [EngineTeam, EngineTeam];

const withInstructions = (team: EngineTeam, over: Partial<TeamInstructions>): EngineTeam => ({
  ...team,
  tactic: { ...team.tactic, instructions: { ...team.tactic.instructions, ...over } },
});

/** 4-4-2'de kanat orta sahaları (LM, RM) yuva 5 ve 8. */
const withWingerRole = (team: EngineTeam, role: Role): EngineTeam => ({
  ...team,
  tactic: {
    ...team.tactic,
    lineup: team.tactic.lineup.map((s) => (s.slot === 5 || s.slot === 8 ? { ...s, role } : s)),
  },
});

const keeperId = (team: EngineTeam) => team.tactic.lineup.find((s) => s.slot === 0)!.playerId;

const withKeeperRating = (team: EngineTeam, value: number): EngineTeam => ({
  ...team,
  players: team.players.map((p) =>
    p.id === keeperId(team)
      ? {
          ...p,
          attributes: {
            ...p.attributes,
            goalkeeping: {
              reflexes: value,
              gkPositioning: value,
              handling: value,
              rushingOut: value,
            },
          },
        }
      : p,
  ),
});

function play(home: EngineTeam, away: EngineTeam, label: string): MatchResult[] {
  return Array.from({ length: N }, (_, i) =>
    simulateMatch(home, away, `selector:${label}:${i}`, { recordFrames: false }),
  );
}

const count = (results: MatchResult[], type: MatchEventType, side: Side) =>
  results.reduce(
    (n, r) => n + r.events.filter((e) => e.type === type && e.side === side).length,
    0,
  );

const passAccuracy = (results: MatchResult[], side: Side) => {
  let all = 0;
  let ok = 0;
  for (const r of results) {
    for (const e of r.events) {
      if (e.type !== "pass" || e.side !== side) continue;
      all++;
      if (e.targetPlayerId) ok++;
    }
  }
  return ok / all;
};

describe("olay seçici: talimatlar, roller ve özellikler maçta fark yaratır", () => {
  it("geniş oyun daha çok orta üretir", () => {
    const wide = play(withInstructions(A, { width: 5 }), B, "width");
    const narrow = play(withInstructions(A, { width: 1 }), B, "width");
    expect(count(wide, "cross", "home")).toBeGreaterThan(1.3 * count(narrow, "cross", "home"));
  });

  it("uzun pas stili daha çok uzun top oynatır", () => {
    const long = play(withInstructions(A, { passingStyle: 5 }), B, "style");
    const short = play(withInstructions(A, { passingStyle: 1 }), B, "style");
    expect(count(long, "longBall", "home")).toBeGreaterThan(1.5 * count(short, "longBall", "home"));
  });

  it("hücumcu oyun anlayışı daha çok şut çektirir", () => {
    const attacking = play(withInstructions(A, { mentality: 5 }), B, "mentality");
    const defensive = play(withInstructions(A, { mentality: 1 }), B, "mentality");
    const shots = (rs: MatchResult[]) => rs.reduce((n, r) => n + r.stats.shots.home, 0);
    // 100 maçta oran ~1,15 (örneklem gürültüsü ±0,03; 400 maçta başka kadrolarla 1,29).
    expect(shots(attacking)).toBeGreaterThan(1.1 * shots(defensive));
  });

  it("yoğun pres rakibin pas isabetini düşürür ama daha çok faul yaptırır", () => {
    const high = play(withInstructions(A, { pressing: 5 }), B, "pressing");
    const low = play(withInstructions(A, { pressing: 1 }), B, "pressing");
    // Düşük pres alçak blok kurar (motor 0.42.0): ceza sahası önünde normal basar, fark azaldı.
    expect(passAccuracy(high, "away")).toBeLessThan(passAccuracy(low, "away") - 0.015);
    expect(count(high, "foul", "home")).toBeGreaterThan(1.15 * count(low, "foul", "home"));
  });

  it("iyi kaleci daha az gol yer", () => {
    const great = play(A, withKeeperRating(B, 19), "keeper");
    const poor = play(A, withKeeperRating(B, 8), "keeper");
    const conceded = (rs: MatchResult[]) => rs.reduce((n, r) => n + r.score.home, 0);
    expect(conceded(great)).toBeLessThan(0.8 * conceded(poor));
  });

  it("klasik kanat daha çok orta yapar, ters ayaklı kanat daha çok şut çeker", () => {
    const classic = play(withWingerRole(A, "classicWinger"), B, "winger");
    const inverted = play(withWingerRole(A, "invertedWinger"), B, "winger");
    const wingers = new Set(
      A.tactic.lineup.filter((s) => s.slot === 5 || s.slot === 8).map((s) => s.playerId),
    );
    const byWingers = (rs: MatchResult[], type: MatchEventType) =>
      rs.reduce(
        (n, r) =>
          n + r.events.filter((e) => e.type === type && wingers.has(e.playerId ?? "")).length,
        0,
      );
    expect(byWingers(classic, "cross")).toBeGreaterThan(1.3 * byWingers(inverted, "cross"));
    expect(byWingers(inverted, "shot")).toBeGreaterThan(1.3 * byWingers(classic, "shot"));
  });

  it("kendi yarı sahasından şut yok, kaleci çalım atmaz", () => {
    const results = play(A, B, "invariants");
    const keepers = new Set([keeperId(A), keeperId(B)]);
    for (const r of results) {
      for (const e of r.events) {
        if (e.type === "shot" && e.side && e.zone !== null) {
          // Hücum yönüne göre üçlü: 0 savunma, 1 orta, 2 hücum.
          const third = e.side === "home" ? e.zone % 3 : 2 - (e.zone % 3);
          expect(third).toBeGreaterThan(0);
        }
        if (e.type === "dribble") expect(keepers.has(e.playerId ?? "")).toBe(false);
      }
    }
  });
});
