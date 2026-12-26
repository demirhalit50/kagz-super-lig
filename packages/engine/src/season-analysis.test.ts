import { describe, expect, it } from "vitest";
import { growth, playerMatches, relation, type MatchRow, type PlayerRow } from "./cli/season-core";
import { recordDecisions } from "./decision-log";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import { DEFAULT_ENGINE_CONFIG } from "./types";

const [home, away] = makeBalancedTeams("season", 2) as [
  ReturnType<typeof makeBalancedTeams>[number],
  ReturnType<typeof makeBalancedTeams>[number],
];

describe("sezon analizi", () => {
  it("ilişki: yönü bulur, az veride yorum yapmaz, mevkileri birbirine karıştırmaz", () => {
    const up = Array.from({ length: 40 }, (_, i) => ({ x: i, y: i + (i % 3) }));
    expect(relation(up).verdict).toBe("clear");
    expect(relation(up.map((p) => ({ x: p.x, y: -p.y }))).verdict).toBe("reverse");
    expect(relation(up.slice(0, 5)).verdict).toBe("few");
    // İki grubun ortalaması farklı ama grup içinde ilişki yok.
    const groups = Array.from({ length: 40 }, (_, i) => ({
      x: (i < 20 ? 0 : 100) + (i % 2),
      y: (i < 20 ? 0 : 50) + (i % 4 < 2 ? 1 : 0),
      group: i < 20 ? "a" : "b",
    }));
    expect(relation(groups).verdict).toBe("unclear");
  });

  it("oyuncu kayıtları maçın olaylarıyla ve dizilişle uyuşur", () => {
    const { result, decisions } = recordDecisions(() =>
      simulateMatch(home, away, "sa-1", { ...DEFAULT_ENGINE_CONFIG, substitutions: true }),
    );
    const row = {
      kind: "match",
      id: "m",
      input: { home, away, config: DEFAULT_ENGINE_CONFIG },
      ratings: result.ratings,
      lineups: result.lineups,
    } as unknown as MatchRow;
    const list = playerMatches(row, result, result.frames, decisions);
    const total = (get: (p: (typeof list)[number]) => number) =>
      list.reduce((sum, p) => sum + get(p), 0);
    expect(total((p) => p.shots)).toBe(result.stats.shots.home + result.stats.shots.away);
    expect(total((p) => Object.values(p.actions).reduce((x, y) => x + y, 0))).toBe(
      decisions.length,
    );
    const mean = (slot: string, axis: "x" | "y") => {
      const v = list.filter((p) => p.slot === slot).map((p) => p[axis]);
      return v.reduce((x, y) => x + y, 0) / v.length;
    };
    expect(mean("GK", "x")).toBeLessThan(mean("CB", "x"));
    expect(mean("LB", "y")).toBeLessThan(mean("RB", "y"));
  });

  it("gelişim: düşüşü ve nedensiz sıçramayı bulur, biten antrenmanı sıçrama saymaz", () => {
    const base = home.players[1]!;
    const to = structuredClone(base.attributes);
    to.technical.passing += 2;
    to.physical.pace -= 1;
    const player: PlayerRow = {
      kind: "player",
      id: "p",
      name: "Deneme",
      squad: "first",
      age: 20,
      position: base.position,
      potential: 99,
      growthRate: 1,
      from: { day: null, attributes: base.attributes },
      to: { day: null, attributes: to },
      trained: {},
      bigMoments: 0,
    };
    const g = growth(player);
    expect(g.gain).toBeCloseTo(1, 6);
    expect(g.drops.map((d) => d.key)).toEqual(["pace"]);
    expect(g.jumps.map((d) => d.key)).toEqual(["passing"]);
    expect(growth({ ...player, trained: { passing: 1 } }).jumps).toEqual([]);
    expect(g.expected).toBeGreaterThan(growth({ ...player, age: 27 }).expected);
  });
});
