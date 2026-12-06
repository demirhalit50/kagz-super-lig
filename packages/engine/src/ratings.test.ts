import { MatchDetailSchema, MatchEventSchema } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { goalDifficulty } from "./difficulty";
import { MODEL } from "./model";
import { liveRatings } from "./ratings";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import type { MatchResult } from "./types";
import { BANDS, LANES, geometryFactor, zonePoint, type Zone } from "./zones";

/**
 * Maç sonu çıktıları (GAME_DESIGN › Maç sonu raporu, Uygulama kuralları): xG geometrisi, oyuncu
 * puanları, maçın oyuncusu, asist ve gol zorluk puanı. Sonuçlar deterministiktir.
 */

const teams = makeBalancedTeams("ratings", 4);
const N = 300;
const results: MatchResult[] = Array.from({ length: N }, (_, i) =>
  simulateMatch(teams[i % 4]!, teams[(i + 1 + (i % 3)) % 4]!, `ratings:${i}`, {
    recordFrames: false,
    substitutions: true,
  }),
);
const allRatings = (r: MatchResult) => [...r.ratings.home, ...r.ratings.away];
const lineupOf = (r: MatchResult) => [
  ...r.lineups.home.map((p) => ({ ...p, side: "home" as const })),
  ...r.lineups.away.map((p) => ({ ...p, side: "away" as const })),
  ...(r.lineups.bench?.home ?? []).map((p) => ({ ...p, side: "home" as const })),
  ...(r.lineups.bench?.away ?? []).map((p) => ({ ...p, side: "away" as const })),
];

describe("şut geometrisi ve xG", () => {
  it("bölge ortalamasında çarpan ~1; aynı bölgede kaleyi iyi gören nokta daha yüksek", () => {
    for (const band of BANDS) {
      for (const lane of LANES) {
        const zone: Zone = { band, lane };
        let sum = 0;
        for (let i = 0; i < 10; i++) {
          for (let j = 0; j < 10; j++) {
            sum += geometryFactor(zone, ...zonePoint(zone, (i + 0.5) / 10, (j + 0.5) / 10));
          }
        }
        expect(sum / 100).toBeGreaterThan(0.95);
        expect(sum / 100).toBeLessThan(1.05);
      }
    }
    const box: Zone = { band: 4, lane: 1 };
    // Kale önü (ileri, ortada) > ceza sahası köşesi (geri, kenarda).
    expect(geometryFactor(box, ...zonePoint(box, 0.9, 0.5))).toBeGreaterThan(
      geometryFactor(box, ...zonePoint(box, 0.1, 0.05)),
    );
  });

  it("toplam xG gerçek golle örtüşür", () => {
    const goals = results.reduce((n, r) => n + r.score.home + r.score.away, 0);
    const xg = results.reduce((n, r) => n + r.stats.xg.home + r.stats.xg.away, 0);
    expect(goals / xg).toBeGreaterThan(0.85);
    expect(goals / xg).toBeLessThan(1.15);
  });
});

describe("oyuncu puanları ve maçın oyuncusu", () => {
  it("1–10 arası, bir ondalık; en az 10 dakika oynayan herkes puan alır; çıktı şemaya uyar", () => {
    for (const r of results) {
      for (const x of allRatings(r)) {
        expect(x.rating).toBeGreaterThanOrEqual(1);
        expect(x.rating).toBeLessThanOrEqual(10);
        expect(Math.round(x.rating * 10)).toBeCloseTo(x.rating * 10, 6);
      }
      // İlk 11'in hepsi (10 dakikadan önce oyundan çıkan ya da kırmızı gören nadir durum hariç)
      // puan alır.
      const rated = new Set(allRatings(r).map((x) => x.playerId));
      const early = new Set(
        r.events
          .filter((e) => (e.type === "substitution" || e.type === "redCard") && e.minute < 10)
          .map((e) => (e.type === "redCard" ? e.playerId : e.targetPlayerId)),
      );
      for (const p of [...r.lineups.home, ...r.lineups.away]) {
        if (!early.has(p.playerId)) expect(rated.has(p.playerId)).toBe(true);
      }
    }
    const sample = results[0]!;
    expect(() => MatchDetailSchema.shape.ratings.parse(sample.ratings)).not.toThrow();
  });

  it("maçın oyuncusu en yüksek puanlı oyuncu", () => {
    for (const r of results) {
      const best = Math.max(...allRatings(r).map((x) => x.rating));
      const potm = allRatings(r).find((x) => x.playerId === r.playerOfTheMatchId);
      expect(potm?.rating).toBe(best);
    }
  });

  it("dağılım hedefte: ortalama ~6,6, maçların bir kısmında 9+ (büyük anlar için seyrek)", () => {
    const ratings = results.flatMap(allRatings).map((x) => x.rating);
    const mean = ratings.reduce((s, v) => s + v, 0) / ratings.length;
    expect(mean).toBeGreaterThan(6.3);
    expect(mean).toBeLessThan(7);
    const nine = results.filter((r) => allRatings(r).some((x) => x.rating >= 9)).length / N;
    expect(nine).toBeGreaterThan(0.05);
    expect(nine).toBeLessThan(0.25);
  });

  it("gol atan, gol atmayandan; gol yemeyen kaleci, çok gol yiyenden yüksek; kırmızı kart düşürür", () => {
    const avg = (xs: number[]) => xs.reduce((s, v) => s + v, 0) / xs.length;
    const scorers: number[] = [];
    const others: number[] = [];
    const cleanKeepers: number[] = [];
    const leakyKeepers: number[] = [];
    const sentOff: number[] = [];
    for (const r of results) {
      const scored = new Set(
        r.events
          .filter((e, k) => e.type === "goal" && r.events[k - 1]?.type !== "ownGoal")
          .map((e) => e.playerId),
      );
      const reds = new Set(r.events.filter((e) => e.type === "redCard").map((e) => e.playerId));
      for (const side of ["home", "away"] as const) {
        const conceded = side === "home" ? r.score.away : r.score.home;
        const keeper = r.lineups[side][0]!.playerId;
        const kr = r.ratings[side].find((x) => x.playerId === keeper)?.rating;
        if (kr !== undefined && conceded === 0) cleanKeepers.push(kr);
        if (kr !== undefined && conceded >= 3) leakyKeepers.push(kr);
        for (const x of r.ratings[side]) {
          if (reds.has(x.playerId)) sentOff.push(x.rating);
          else (scored.has(x.playerId) ? scorers : others).push(x.rating);
        }
      }
    }
    expect(avg(scorers)).toBeGreaterThan(avg(others) + 0.8);
    expect(avg(cleanKeepers)).toBeGreaterThan(avg(leakyKeepers) + 1);
    expect(avg(sentOff)).toBeLessThan(avg(others) - 1);
  });
});

describe("asist ve gol zorluk puanı", () => {
  it("asist her zaman golcünün takım arkadaşı; kendi kalesine golde ve penaltıda asist yok", () => {
    let assisted = 0;
    let goals = 0;
    for (const r of results) {
      const sideOf = new Map(lineupOf(r).map((p) => [p.playerId, p.side]));
      r.events.forEach((e, k) => {
        if (e.type !== "goal") return;
        goals++;
        const own = r.events[k - 1]?.type === "ownGoal";
        const penalty = r.events.slice(Math.max(0, k - 3), k).some((x) => x.type === "penalty");
        if (own || penalty) {
          expect(e.targetPlayerId).toBeNull();
          return;
        }
        if (!e.targetPlayerId) return;
        assisted++;
        expect(e.targetPlayerId).not.toBe(e.playerId);
        expect(sideOf.get(e.targetPlayerId)).toBe(e.side);
      });
    }
    // Gerçek futbolda gollerin ~%70–80'i asistli.
    expect(assisted / goals).toBeGreaterThan(0.6);
    expect(assisted / goals).toBeLessThan(0.9);
  });

  it("her gol (kendi kalesine hariç) 0–100 zorluk puanı taşır; penaltı en kolay", () => {
    for (const r of results) {
      r.events.forEach((e, k) => {
        if (e.type !== "goal") {
          expect(e.difficulty).toBeUndefined();
          return;
        }
        MatchEventSchema.parse(e);
        const own = r.events[k - 1]?.type === "ownGoal";
        if (own) expect(e.difficulty).toBeUndefined();
        else expect(e.difficulty).toBeGreaterThanOrEqual(0);
        const penalty = r.events.slice(Math.max(0, k - 3), k).some((x) => x.type === "penalty");
        if (penalty) expect(e.difficulty).toBe(MODEL.difficulty.penalty);
      });
    }
  });

  it("zorluk: düşük xG, uzaklık, dar açı, çalım ve zor vuruş tipi puanı artırır", () => {
    const base = { kind: "foot" as const, x: 0.93, y: 0.5, xg: 0.3, dribbles: 0 };
    const d = goalDifficulty(base);
    expect(goalDifficulty({ ...base, xg: 0.03 })).toBeGreaterThan(d);
    expect(goalDifficulty({ ...base, x: 0.72 })).toBeGreaterThan(d);
    expect(goalDifficulty({ ...base, y: 0.2 })).toBeGreaterThan(d);
    expect(goalDifficulty({ ...base, dribbles: 2 })).toBeGreaterThan(d);
    expect(goalDifficulty({ ...base, kind: "volley" })).toBeGreaterThan(d);
    expect(goalDifficulty({ ...base, kind: "freeKick" })).toBeGreaterThan(d);
    expect(goalDifficulty({ ...base, kind: "penalty" })).toBe(MODEL.difficulty.penalty);
    const hardest = goalDifficulty({ kind: "freeKick", x: 0.6, y: 0.1, xg: 0.01, dribbles: 5 });
    expect(hardest).toBeLessThanOrEqual(100);
  });
});

describe("canlı puan", () => {
  it("bütün olaylarla maç sonu puanlarıyla aynı", () => {
    for (const r of results) expect(liveRatings(r.events, r.lineups)).toEqual(r.ratings);
  });

  it("yalnızca o ana kadarki olaylardan; ilk 10 dakikada puan yok; o anki skora göre", () => {
    const r = results.find((x) => x.score.home + x.score.away > 0)!;
    const first = r.events.findIndex((e) => e.type === "goal");
    const goal = r.events[first]!;
    // Golden önceki ilk 10 dakika: kimse puan almaz.
    const early = r.events.filter((e) => e.minute < MODEL.ratings.minMinutes);
    const none = liveRatings(early, r.lineups);
    expect([...none.home, ...none.away]).toEqual([]);
    // Gol olayından hemen önce ve hemen sonra: golü atanın puanı artar, yiyen kalecininki düşer.
    const before = liveRatings(r.events.slice(0, first), r.lineups);
    const after = liveRatings(r.events.slice(0, first + 1), r.lineups);
    const rating = (m: typeof before, id: string) =>
      [...m.home, ...m.away].find((x) => x.playerId === id)?.rating;
    if (goal.minute >= MODEL.ratings.minMinutes && goal.playerId && goal.side) {
      const own = r.events[first - 1]?.type === "ownGoal";
      if (!own)
        expect(rating(after, goal.playerId)!).toBeGreaterThan(rating(before, goal.playerId)!);
      const conceding = goal.side === "home" ? "away" : "home";
      const keeper = r.lineups[conceding].find((p) => p.position === "GK")!.playerId;
      if (rating(before, keeper) !== undefined) {
        expect(rating(after, keeper)!).toBeLessThan(rating(before, keeper)!);
      }
    }
    // Sıra: ilk 11 kadro sırasıyla, sonra oyuna girenler.
    const half = liveRatings(
      r.events.filter((e) => e.minute <= 45),
      r.lineups,
    );
    const starters = r.lineups.home.map((p) => p.playerId);
    const ids = half.home.map((x) => x.playerId);
    const rest = ids.findIndex((id) => !starters.includes(id));
    const head = rest < 0 ? ids : ids.slice(0, rest);
    expect(head).toEqual(starters.filter((id) => head.includes(id)));
    expect(ids.slice(head.length).every((id) => !starters.includes(id))).toBe(true);
  });
});
