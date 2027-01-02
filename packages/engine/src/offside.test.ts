import type { TeamInstructions } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { recordKicks } from "./kick-log";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import type { EngineTeam, MatchResult } from "./types";

/**
 * Ofsayt (GAME_DESIGN › Ofsayt; sözleşme › `offside`, `stats.offsides`): tuzak kurulmasa da arkaya
 * atılan topların bir bölümü ofsayttır. Sıklık gerçekçi, olay sırası sabit, yüksek hat artırır.
 */

const teams = makeBalancedTeams("offside", 4) as EngineTeam[];
const N = 200;
const pairs = Array.from({ length: N }, (_, i) => ({
  home: teams[i % 4]!,
  away: teams[(i + 1 + (i % 3)) % 4]!,
}));
const results: MatchResult[] = pairs.map((p, i) =>
  simulateMatch(p.home, p.away, `offside:${i}`, { recordFrames: false }),
);
const withIns = (team: EngineTeam, patch: Partial<TeamInstructions>): EngineTeam => ({
  ...team,
  tactic: { ...team.tactic, instructions: { ...team.tactic.instructions, ...patch } },
});

describe("ofsayt", () => {
  it("maç başına ofsayt sayısı gerçekçi (≈ 3,5) ve istatistik olaylarla aynı", () => {
    const total = results.reduce(
      (n, r) => n + r.events.filter((e) => e.type === "offside").length,
      0,
    );
    expect(total / N).toBeGreaterThan(2.5);
    expect(total / N).toBeLessThan(4.5);
    for (const r of results) {
      for (const side of ["home", "away"] as const) {
        expect(r.stats.offsides?.[side]).toBe(
          r.events.filter((e) => e.type === "offside" && e.side === side).length,
        );
      }
    }
  });

  it("ofsayttan önce hedefsiz pas ya da uzun top, sonra rakibin serbest vuruşu gelir", () => {
    results.forEach((r, i) => {
      const ids = {
        home: new Set(pairs[i]!.home.players.map((p) => p.id)),
        away: new Set(pairs[i]!.away.players.map((p) => p.id)),
      };
      r.events.forEach((e, k) => {
        if (e.type !== "offside") return;
        const ball = r.events[k - 1]!;
        expect(["pass", "longBall"]).toContain(ball.type);
        expect(ball.side).toBe(e.side);
        expect(ball.targetPlayerId).toBeNull();
        // Ofsayta düşen, topu atan takımın başka bir oyuncusudur.
        expect(ids[e.side!].has(e.playerId!)).toBe(true);
        expect(e.playerId).not.toBe(ball.playerId);
        expect(e.t).toBeGreaterThanOrEqual(ball.t);
        const kick = r.events[k + 1]!;
        expect(kick.type).toBe("freeKick");
        expect(kick.side).not.toBe(e.side);
      });
    });
  });

  it("yüksek savunma hattı rakibi daha çok ofsayta düşürür", () => {
    const n = 150;
    /** Ev sahibinin ofsayta düşme sayısı; savunma hattını deplasman seçer. */
    const caught = (line: 1 | 5) => {
      let sum = 0;
      for (let i = 0; i < n; i++) {
        const r = simulateMatch(
          teams[0]!,
          withIns(teams[1]!, { defensiveLine: line }),
          `hat:${i}`,
          {
            recordFrames: false,
          },
        );
        sum += r.stats.offsides?.home ?? 0;
      }
      return sum / n;
    };
    expect(caught(5)).toBeGreaterThan(caught(1) * 1.3);
  });

  it("karar konumla tutar: pas çıkarken alıcı ofsaytta değildir, bayrak kalkacaksa ofsayttadır", () => {
    const n = 24;
    let late = 0;
    let flags = 0;
    let caught = 0;
    for (let i = 0; i < n; i++) {
      const p = pairs[i]!;
      const { kicks } = recordKicks(() => simulateMatch(p.home, p.away, `konum:${i}`));
      for (const k of kicks) {
        if (k.offside) {
          flags++;
          if (k.over > 0) caught++;
        } else if (k.over > 1) late++;
      }
    }
    // Önceki sürümde maç başına ~30 pas 1 m'den fazla ofsayttaki oyuncuya gidiyordu.
    expect(late / n).toBeLessThan(1.5);
    expect(flags).toBeGreaterThan(40);
    expect(caught / flags).toBeGreaterThan(0.8);
  });

  it("aynı seed aynı ofsaytları verir", () => {
    const again = simulateMatch(pairs[0]!.home, pairs[0]!.away, "offside:0", {
      recordFrames: false,
    });
    const pick = (r: MatchResult) => r.events.filter((e) => e.type === "offside");
    expect(pick(again)).toEqual(pick(results[0]!));
    expect(again.stats).toEqual(results[0]!.stats);
  });
});
