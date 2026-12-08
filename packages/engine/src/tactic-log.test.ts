import {
  liveFirstHalfEnd,
  liveOrderTime,
  liveTeamAt,
  type LiveTacticOrder,
  type Side,
} from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import type { EngineTeam, MatchResult, TacticSnapshot } from "./types";

/**
 * Taktik geçmişi (`MatchResult.tactics`; canlı danışman, GAME_DESIGN › Analist › Maç içi danışman):
 * başlama vuruşunda ve taktik her değiştiğinde (senaryo, canlı emir, oyuncu değişikliği, kırmızı
 * kart) takımın formasyonu, o an geçerli talimatları ve sahadaki oyuncuların yuvası ile rolü.
 */

const [A, B] = makeBalancedTeams("tactic-log", 2) as [EngineTeam, EngineTeam];
const OFF = { recordFrames: false } as const;

/** O anda geçerli kayıt (o ana kadarki son kayıt). */
const tacticAt = (r: MatchResult, side: Side, t: number): TacticSnapshot =>
  r.tactics.filter((s) => s.side === side && s.t <= t).at(-1)!;
const sorted = (team: EngineTeam) => [...team.tactic.lineup].sort((a, b) => a.slot - b.slot);

describe("taktik geçmişi", () => {
  it("başlama vuruşunda iki takımın maç öncesi taktiği; zaman sırasıyla, ardışık kopya yok", () => {
    const r = simulateMatch(A, B, "tactic-log:start", OFF);
    expect(tacticAt(r, "home", 0)).toEqual({
      t: 0,
      side: "home",
      formation: A.tactic.formation,
      instructions: A.tactic.instructions,
      lineup: sorted(A),
    });
    expect(tacticAt(r, "away", 0)).toMatchObject({ formation: B.tactic.formation });
    expect(tacticAt(r, "away", 0).lineup).toEqual(sorted(B));
    for (let i = 1; i < r.tactics.length; i++) {
      expect(r.tactics[i]!.t).toBeGreaterThanOrEqual(r.tactics[i - 1]!.t);
    }
    for (const side of ["home", "away"] as const) {
      const own = r.tactics.filter((s) => s.side === side);
      for (let i = 1; i < own.length; i++) {
        const { t: _a, ...prev } = own[i - 1]!;
        const { t: _b, ...next } = own[i]!;
        expect(next).not.toEqual(prev);
      }
    }
  });

  it("oyuncu değişikliği ve kırmızı kart: sahadakiler olaylardan çıkan kadroyla aynı", () => {
    let checked = { substitution: 0, redCard: 0 };
    for (let i = 0; i < 30; i++) {
      const r = simulateMatch(A, B, `tactic-log:subs:${i}`, {
        ...OFF,
        substitutions: true,
        cardMultiplier: 4,
      });
      for (const e of r.events) {
        if ((e.type !== "substitution" && e.type !== "redCard") || !e.side) continue;
        const team = e.side === "home" ? A : B;
        const expected = liveTeamAt(team.tactic, e.side, [], r.events, e.t).lineup;
        expect(tacticAt(r, e.side, e.t).lineup).toEqual(expected);
        checked = { ...checked, [e.type]: checked[e.type] + 1 };
      }
    }
    expect(checked.substitution).toBeGreaterThan(20);
    expect(checked.redCard).toBeGreaterThan(0);
  });

  it("senaryo: geriye düşünce senaryonun talimatları kayda geçer", () => {
    const losing = { mentality: 5, tempo: 5 } as const;
    const team: EngineTeam = { ...A, tactic: { ...A.tactic, scenarios: { losing } } };
    let found = 0;
    for (let i = 0; i < 40 && found < 3; i++) {
      const r = simulateMatch(team, B, `tactic-log:scenario:${i}`, OFF);
      const first = r.events.find((e) => e.type === "goal");
      if (!first || first.side !== "away") continue;
      found++;
      expect(tacticAt(r, "home", first.t - 1).instructions).toEqual(A.tactic.instructions);
      // Senaryo golden sonraki duraklamanın ardından devreye girer (`tacticChange` olayıyla).
      const change = r.events.find(
        (e) => e.type === "tacticChange" && e.side === "home" && e.t >= first.t,
      )!;
      expect(change.t).toBeLessThan(first.t + 120);
      expect(tacticAt(r, "home", change.t).instructions).toEqual({
        ...A.tactic.instructions,
        ...losing,
      });
      // Rakibin taktiği değişmez.
      expect(tacticAt(r, "away", change.t).instructions).toEqual(B.tactic.instructions);
    }
    expect(found).toBe(3);
  });

  it("canlı emir: yalnızca talimat değişse de (olay yazılmaz) emrin anında kayda geçer", () => {
    const seed = "tactic-log:live";
    const base = simulateMatch(A, B, seed, OFF);
    const instructions = { ...A.tactic.instructions, mentality: 1, pressing: 1 } as const;
    const order: LiveTacticOrder = { side: "home", minute: 30, change: { instructions } };
    const r = simulateMatch(A, B, seed, OFF, [order]);
    const at = liveOrderTime(order, liveFirstHalfEnd(r.events));
    const before = (m: MatchResult) => m.tactics.filter((s) => s.t < at);
    expect(before(r)).toEqual(before(base));
    const after = r.tactics.find((s) => s.side === "home" && s.t >= at)!;
    expect(after.t).toBeLessThan(at + 60);
    expect(after.instructions).toEqual(instructions);
    expect(after.lineup).toEqual(tacticAt(base, "home", after.t).lineup);
    expect(
      r.events.some((e) => e.type === "tacticChange" && e.side === "home" && e.t === after.t),
    ).toBe(false);
  });

  it("canlı emirde formasyon ve roller", () => {
    const seed = "tactic-log:shape";
    const base = simulateMatch(A, B, seed, OFF);
    // Stoperlerin rolü değişir (oyun kurucu ↔ klasik stoper).
    const swap = { centralDefender: "ballPlayingDefender", ballPlayingDefender: "centralDefender" };
    const lineup = tacticAt(base, "home", 20 * 60).lineup.map((s) => ({
      ...s,
      role: (swap as Record<string, typeof s.role>)[s.role] ?? s.role,
    }));
    expect(lineup).not.toEqual(tacticAt(base, "home", 20 * 60).lineup);
    const order: LiveTacticOrder = {
      side: "home",
      minute: 20,
      change: { shape: { formation: A.tactic.formation, lineup } },
    };
    const r = simulateMatch(A, B, seed, OFF, [order]);
    const at = liveOrderTime(order, liveFirstHalfEnd(r.events));
    const after = r.tactics.find((s) => s.side === "home" && s.t >= at)!;
    expect(after.formation).toBe(A.tactic.formation);
    expect(after.lineup).toEqual(lineup);
  });
});
