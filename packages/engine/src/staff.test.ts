import { describe, expect, it } from "vitest";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import type { EngineTeam, MatchResult, TeamStaff } from "./types";

/**
 * Antrenörün maça etkileri (GAME_DESIGN › Antrenör): kondisyonerin sakatlık riski çarpanı ve yeni
 * formasyona alışma kaybı. Motor antrenörü tanımaz; sunucu iki sayıyı takım girdisine yazar.
 */
const ON = { recordFrames: false, substitutions: true } as const;
const teams = makeBalancedTeams("staff", 12);
const withStaff = (team: EngineTeam, staff: TeamStaff): EngineTeam => ({ ...team, staff });
const outcome = (r: MatchResult) => ({ score: r.score, stats: r.stats, injuries: r.injuries });
const pair = (i: number): [EngineTeam, EngineTeam] => {
  const h = i % 12;
  return [teams[h]!, teams[(h + 1 + (Math.floor(i / 12) % 11)) % 12]!];
};

describe("antrenör etkileri: nötr girdiler", () => {
  it("etkisiz değerler (1 ve 0) maçı birebir aynı bırakır", () => {
    for (let i = 0; i < 20; i++) {
      const [home, away] = pair(i);
      const base = simulateMatch(home, away, `staff:${i}`, ON);
      const neutral = simulateMatch(
        withStaff(home, { injuryRisk: 1, unfamiliarity: 0 }),
        withStaff(away, {}),
        `staff:${i}`,
        ON,
      );
      expect(outcome(neutral)).toEqual(outcome(base));
    }
  });
});

describe("taktik uyumu", () => {
  /** Bir tarafın şutlarının xG toplamı. */
  const xgOf = (r: MatchResult, side: "home" | "away") =>
    r.events
      .filter((e) => e.type === "shot" && e.side === side)
      .reduce((s, e) => s + (e.xg ?? 0), 0);
  /**
   * Alışmamış takımın maç başına puanı, kazanma oranı ve xG farkı (ev sahibi / deplasman
   * dönüşümlü).
   */
  const measure = (loss: number, n: number) => {
    let points = 0;
    let wins = 0;
    let xgDiff = 0;
    for (let i = 0; i < n; i++) {
      const [home, away] = pair(i);
      const handicappedHome = i % 2 === 0;
      const staff = { unfamiliarity: loss };
      const r = simulateMatch(
        handicappedHome ? withStaff(home, staff) : home,
        handicappedHome ? away : withStaff(away, staff),
        `uyum:${i}`,
        ON,
      );
      const mine = handicappedHome ? r.score.home : r.score.away;
      const theirs = handicappedHome ? r.score.away : r.score.home;
      if (mine > theirs) wins++;
      points += mine > theirs ? 3 : mine === theirs ? 1 : 0;
      const [me, them] = handicappedHome
        ? (["home", "away"] as const)
        : (["away", "home"] as const);
      xgDiff += xgOf(r, me) - xgOf(r, them);
    }
    return { points: points / n, wins: (100 * wins) / n, xgDiff: xgDiff / n };
  };

  it("alışma kaybı arttıkça takım daha az kazanır (ölçüm)", () => {
    // Geniş ölçüm (800 maç): %2 kayıp → kazanma −2,0 puan; %4 → −6,3; %6 → −8,1 puan
    // (maç başına −0,07 / −0,19 / −0,22 puan). Burada süre için daha az maç oynanır.
    // 1600 maçta (0.25.0): %2 → −0,06, %4 → −0,12, %6 → −0,22 xG farkı.
    const n = 640;
    const base = measure(0, n);
    const rows = [0.02, 0.04, 0.06].map((loss) => ({ loss, ...measure(loss, n) }));
    console.info(
      `Taktik uyumu (${n} maç): kayıpsız kazanma %${base.wins.toFixed(1)}, puan ${base.points.toFixed(2)}; ` +
        rows
          .map(
            (r) =>
              `%${Math.round(r.loss * 100)} kayıp → kazanma ${(r.wins - base.wins).toFixed(1)} puan, ` +
              `maç başına ${(r.points - base.points).toFixed(2)} puan`,
          )
          .join("; "),
    );
    const worst = rows[2]!;
    // %6 kayıp hissedilir ama maçı belirlemez. Puan bu maç sayısında çok gürültülü (beş seed'de
    // −0,02 ile −0,25), etki xG farkıyla ölçülür: %6 → −0,17 ile −0,26; %2 → −0,07 ile −0,09.
    expect(worst.xgDiff).toBeLessThan(base.xgDiff - 0.1);
    expect(rows[0]!.xgDiff).toBeGreaterThan(worst.xgDiff);
    expect(rows[0]!.xgDiff).toBeLessThan(base.xgDiff);
    expect(worst.points).toBeLessThan(base.points);
    expect(worst.points).toBeGreaterThan(base.points - 0.5);
  });

  it("sınır: kayıp en fazla 0,5 sayılır, eksi değer yok sayılır", () => {
    const [home, away] = pair(3);
    const capped = simulateMatch(withStaff(home, { unfamiliarity: 0.9 }), away, "sinir", ON);
    const half = simulateMatch(withStaff(home, { unfamiliarity: 0.5 }), away, "sinir", ON);
    expect(outcome(capped)).toEqual(outcome(half));
    const negative = simulateMatch(withStaff(home, { unfamiliarity: -1 }), away, "sinir", ON);
    expect(outcome(negative)).toEqual(outcome(simulateMatch(home, away, "sinir", ON)));
  });
});

describe("kondisyoner: sakatlık riski", () => {
  const injuries = (risk: number | undefined, n: number) => {
    let count = 0;
    for (let i = 0; i < n; i++) {
      const [home, away] = pair(i);
      const staff = risk === undefined ? {} : { injuryRisk: risk };
      const r = simulateMatch(withStaff(home, staff), withStaff(away, staff), `sakat:${i}`, ON);
      count += r.injuries.length;
    }
    return count;
  };

  it("risk çarpanı sakatlık sayısını ölçekler; 0 ise hiç sakatlık olmaz", () => {
    const n = 150;
    const base = injuries(undefined, n);
    const high = injuries(3, n);
    expect(base).toBeGreaterThan(0);
    expect(injuries(0, n)).toBe(0);
    expect(high).toBeGreaterThan(base * 1.8);
    console.info(
      `Sakatlık (${n} maç): antrenörsüz ${base}, risk ×3 ile ${high} ` +
        `(maç başına ${(base / n).toFixed(2)} → ${(high / n).toFixed(2)})`,
    );
  });
});
