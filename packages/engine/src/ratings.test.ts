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

describe("oyuncu puanı: mevki dengesi", () => {
  /** Maça başlayanların mevkisi; oyuna sonradan girenler "yedek". */
  const groupOf = (position: string | undefined) =>
    position === undefined
      ? "yedek"
      : position === "GK"
        ? "kaleci"
        : ["CB", "LB", "RB"].includes(position)
          ? "savunma"
          : position === "ST"
            ? "forvet"
            : "orta saha";
  const sums = new Map<string, { n: number; sum: number; potm: number }>();
  for (const r of results) {
    const position = new Map(
      [...r.lineups.home, ...r.lineups.away].map((p) => [p.playerId, p.position]),
    );
    for (const x of allRatings(r)) {
      const g = groupOf(position.get(x.playerId));
      const b = sums.get(g) ?? { n: 0, sum: 0, potm: 0 };
      b.n++;
      b.sum += x.rating;
      if (x.playerId === r.playerOfTheMatchId) b.potm++;
      sums.set(g, b);
    }
  }
  const mean = (g: string) => sums.get(g)!.sum / sums.get(g)!.n;
  const share = (g: string) => sums.get(g)!.potm / N;

  // Önce (0.31.0) forvet 6,9, orta saha 6,7, kaleci 6,4, savunma 6,3, yedek 6,1'di: puan haftalık
  // gelişime girdiği için savunmacılar ve yedekler sürekli geride kalıyordu.
  // Uzun ölçümde (2400 maç) fark ~0,33; 300 maçta ±0,03 oynar (0.45.0'da 0,34, 0.46.0'da 0,36).
  it("mevkilerin ortalaması birbirine yakın; yedekler de", () => {
    const means = ["kaleci", "savunma", "orta saha", "forvet", "yedek"].map(mean);
    expect(Math.max(...means) - Math.min(...means)).toBeLessThan(0.4);
    for (const m of means) {
      expect(m).toBeGreaterThan(6.35);
      expect(m).toBeLessThan(6.95);
    }
    // 0.50.0: top kesmeler en yakındakine (çoğu savunmacı) geçince eski ağırlıklarla savunma orta
    // sahanın 0,22 üstüne çıkıyordu; yeni ağırlıklarla fark ~0,02 (1200 maç).
    expect(Math.abs(mean("savunma") - mean("orta saha"))).toBeLessThan(0.15);
  });

  // Önce maçın oyuncusu %52 forvet, %6 savunmacıydı.
  it("maçın oyuncusu yalnızca forvetlerden çıkmaz", () => {
    expect(share("forvet")).toBeLessThan(0.48);
    expect(share("savunma")).toBeGreaterThan(0.08);
    expect(share("kaleci")).toBeGreaterThan(0.05);
    expect(share("kaleci")).toBeLessThan(0.25);
  });

  it("savunmacının top kapması orta sahanınkinden, forvetinki ondan az değerli", () => {
    const R = MODEL.ratings;
    expect(R.defensiveActionDefender).toBeGreaterThan(R.defensiveAction);
    expect(R.defensiveActionForward).toBeLessThan(R.defensiveAction);
  });

  it("maçın tamamını oynamayanın oynamadığı süre ortalama sayılır; kırmızı kartla çıkana sayılmaz", () => {
    const r = results.find((x) =>
      x.events.some((e) => e.type === "substitution" && e.minute > 30 && e.minute < 80),
    )!;
    const sub = r.events.find((e) => e.type === "substitution" && e.minute > 30 && e.minute < 80)!;
    // Yedeğin girdiği andan sonraki olayları silince geriye yalnızca süre payı ve skor kalır.
    const upTo = r.events.filter((e) => e.seq <= sub.seq);
    const end = { ...r.events.at(-1)!, seq: sub.seq + 1 };
    const quiet = liveRatings([...upTo, end], r.lineups);
    const rating = [...quiet.home, ...quiet.away].find((x) => x.playerId === sub.playerId);
    const length = end.minute;
    const expected =
      MODEL.ratings.base + (1 - (length - sub.minute) / length) * MODEL.ratings.partialFill;
    const score = { home: 0, away: 0 };
    for (const e of upTo) if (e.type === "goal" && e.side) score[e.side]++;
    const result =
      score[sub.side!] > score[sub.side === "home" ? "away" : "home"]
        ? MODEL.ratings.win
        : score[sub.side!] < score[sub.side === "home" ? "away" : "home"]
          ? MODEL.ratings.loss
          : 0;
    expect(rating?.rating).toBeCloseTo(Math.round((expected + result) * 10) / 10, 6);

    const red = results
      .flatMap((x) => x.events.map((e) => ({ e, x })))
      .find(({ e }) => e.type === "redCard" && e.minute > 20 && e.minute < 70);
    if (red) {
      const others = allRatings(red.x).map((x) => x.rating);
      const own = allRatings(red.x).find((x) => x.playerId === red.e.playerId)!.rating;
      expect(own).toBeLessThan(Math.min(...others) + 0.5);
    }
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
