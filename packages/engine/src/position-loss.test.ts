import type { Attributes } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { effectiveAttributes } from "./condition";
import { MODEL } from "./model";
import { simulateMatch } from "./simulate";
import {
  applyShape,
  buildTeam,
  liveShape,
  setShape,
  slotPositionLoss,
  substitute,
  type TeamState,
} from "./team";
import { makeBalancedTeams } from "./test-helpers";
import type { EngineTeam } from "./types";

/**
 * Mevki cezası maçta (Halit isteği, 2026-12-08; GAME_DESIGN › Mevki dışı oynama): yuvadaki ceza ×
 * 19/99 teknik, zihinsel ve fiziksel özelliklerden düşülür; kendi mevkisindeki oyuncu ve kaleci ↔
 * saha çifti etkilenmez. Yuva değişince (değişiklik, senaryo, canlı taktik) yeniden hesaplanır.
 */

const SCALE = MODEL.positionPenalty.attributeScale;
const FAST = { recordFrames: false } as const;
const teams = makeBalancedTeams("position-loss", 12);
const [A, B] = teams as [EngineTeam, EngineTeam];

const attrs = (v: number): Attributes => ({
  technical: {
    passing: v,
    shooting: v,
    dribbling: v,
    crossing: v,
    firstTouch: v,
    heading: v,
    tackling: v,
  },
  mental: { vision: v, positioning: v, decisions: v, composure: v, workRate: v },
  physical: { pace: v, stamina: v, strength: v, agility: v },
  goalkeeping: { reflexes: v, gkPositioning: v, handling: v, rushingOut: v },
});

/** Yuvası verilen mevkide olan ilk 11 yuvası. */
const slotOf = (state: TeamState, position: string) =>
  state.slots.findIndex(
    (s, i) => s.position === position && state.players[i]!.position === position,
  );

/** İki yuvadaki oyuncuların yerini değiştiren dizilim (aynı formasyon, aynı roller). */
function swapped(team: EngineTeam, a: number, b: number): EngineTeam {
  const lineup = team.tactic.lineup.map((e) =>
    e.slot === a ? { ...e, slot: b } : e.slot === b ? { ...e, slot: a } : e,
  );
  return { ...team, tactic: { ...team.tactic, lineup } };
}

/** Canlı taktik dizilişi: iki oyuncunun yuvası değişir, roller yuvada kalır. */
function swapShape(state: TeamState, a: number, b: number) {
  const lineup = state.players.map((p, i) => ({
    playerId: p.id,
    slot: i === a ? b : i === b ? a : i,
    role: state.roles[i === a ? b : i === b ? a : i]!,
  }));
  return liveShape(state, state.baseShape.formation, lineup, 0)!;
}

const outfield = (a: Attributes) => [a.technical.passing, a.mental.vision, a.physical.pace];

describe("mevki cezası maçta", () => {
  it("effectiveAttributes: ceza saha özelliklerinden düşülür, kalecilik özelliklerinden düşülmez", () => {
    const base = attrs(12);
    const plain = effectiveAttributes(base, 0, 100);
    const penalised = effectiveAttributes(base, 0, 100, undefined, 0, 25 * SCALE);
    expect(outfield(penalised)).toEqual(outfield(plain).map((v) => v - 25 * SCALE));
    expect(penalised.goalkeeping).toEqual(plain.goalkeeping);
    // Yorgunluk cezadan sonra uygulanır (seviye kayması gibi).
    const tired = effectiveAttributes(base, 0, 0, undefined, 0, 3 * SCALE);
    expect(tired.technical.passing).toBeCloseTo((12 - 3 * SCALE) * (1 - MODEL.condition.otherLoss));
  });

  it("katsayı 19/99: −3 ≈ −0,58, −25 ≈ −4,8", () => {
    expect(3 * SCALE).toBeCloseTo(0.576, 3);
    expect(25 * SCALE).toBeCloseTo(4.798, 3);
  });

  it("stoper forvette, forvet stoperde cezalı; kendi mevkisindekiler ve kaleci etkilenmez", () => {
    const normal = buildTeam(A, "home");
    const cb = slotOf(normal, "CB");
    const st = slotOf(normal, "ST");
    const mid = normal.players.findIndex((_, i) => i !== cb && i !== st && i !== 0);
    expect(cb).toBeGreaterThan(0);
    expect(st).toBeGreaterThan(0);
    expect(normal.positionLoss.every((l) => l === 0)).toBe(true);

    const swap = buildTeam(swapped(A, cb, st), "home");
    // Stoper artık forvet yuvasında (st), forvet stoper yuvasında (cb): uç uca, −25.
    expect(swap.players[st]!.id).toBe(normal.players[cb]!.id);
    expect(slotPositionLoss(swap, st)).toBeCloseTo(25 * SCALE);
    expect(slotPositionLoss(swap, cb)).toBeCloseTo(25 * SCALE);
    expect(swap.attrs[st]!.technical.passing).toBeCloseTo(
      normal.attrs[cb]!.technical.passing - 25 * SCALE,
    );
    expect(swap.attrs[st]!.goalkeeping).toEqual(normal.attrs[cb]!.goalkeeping);
    expect(swap.attrs[mid]).toEqual(normal.attrs[mid]);
    expect(swap.attrs[0]).toEqual(normal.attrs[0]);
    expect(slotPositionLoss(swap, 0)).toBe(0);
  });

  it("kaleci ↔ saha oyuncusu çiftine özellik cezası uygulanmaz (o yuvada oynamaz kuralı ayrı)", () => {
    const normal = buildTeam(A, "home");
    const cb = slotOf(normal, "CB");
    const swap = buildTeam(swapped(A, 0, cb), "home");
    expect(swap.players[0]!.position).toBe("CB");
    expect(slotPositionLoss(swap, 0)).toBe(0);
    expect(slotPositionLoss(swap, cb)).toBe(0);
  });

  it("canlı taktik: yuvası değişen oyuncunun cezası hemen hesaplanır, geri alınınca kalkar", () => {
    const state = buildTeam(A, "home");
    const before = state.attrs.map((a) => a);
    const cb = slotOf(state, "CB");
    const st = slotOf(state, "ST");
    applyShape(state, swapShape(state, cb, st));
    // Kondisyon değişmedi; yine de yeni yuvaya göre yeniden hesaplandı.
    expect(state.positionLoss[cb]).toBeCloseTo(25 * SCALE);
    expect(state.positionLoss[st]).toBeCloseTo(25 * SCALE);
    expect(state.attrs[cb]!.technical.passing).toBeCloseTo(
      before[cb]!.technical.passing - 25 * SCALE,
    );
    applyShape(state, state.baseShape);
    expect(state.positionLoss[cb]).toBe(0);
    expect(state.attrs[cb]).toEqual(before[cb]);
    expect(state.attrs[st]).toEqual(before[st]);
  });

  it("senaryo dizilişi: yuva değişince ceza yeniden hesaplanır, asıl dizilişe dönünce kalkar", () => {
    const state = buildTeam(A, "home");
    const cb = slotOf(state, "CB");
    const st = slotOf(state, "ST");
    const before = state.attrs[cb]!;
    state.shapes = { ...state.shapes, losing: swapShape(state, cb, st) };
    expect(setShape(state, "losing")).toBe(true);
    expect(state.positionLoss[cb]).toBeCloseTo(25 * SCALE);
    expect(state.attrs[cb]!.mental.vision).toBeCloseTo(before.mental.vision - 25 * SCALE);
    expect(setShape(state, "base")).toBe(true);
    expect(state.positionLoss[cb]).toBe(0);
    expect(state.attrs[cb]).toEqual(before);
  });

  it("oyuncu değişikliği: giren oyuncu kendi mevkisi olmayan yuvada cezalı oynar", () => {
    const state = buildTeam(A, "home");
    const cb = slotOf(state, "CB");
    const b = state.bench.findIndex((p) => p.position === "ST");
    expect(b).toBeGreaterThanOrEqual(0);
    const incoming = state.bench[b]!;
    substitute(state, cb, b);
    expect(state.players[cb]!.id).toBe(incoming.id);
    expect(state.positionLoss[cb]).toBeCloseTo(25 * SCALE);
    expect(state.attrs[cb]).toEqual(
      effectiveAttributes(
        incoming.attributes,
        state.form[cb]!,
        state.condition[cb]!,
        state.shift,
        0,
        25 * SCALE,
      ),
    );
  });

  // 150 maçta averaj +0,25 → −1,02; ceza yokken (katsayı 0) +0,25 → −0,06: eşik ikisini ayırır.
  it("maçta etkisi var: savunma ve hücumu yer değiştiren takım daha kötü sonuç alır", () => {
    const normal = buildTeam(A, "home");
    const pairs: [number, number][] = [];
    const defenders = normal.slots
      .map((s, i) => (["CB", "LB", "RB"].includes(s.position) ? i : -1))
      .filter((i) => i > 0);
    const attackers = normal.slots
      .map((s, i) => (["ST", "LW", "RW", "LM", "RM", "AM"].includes(s.position) ? i : -1))
      .filter((i) => i > 0);
    for (let k = 0; k < Math.min(defenders.length, attackers.length); k++) {
      pairs.push([defenders[k]!, attackers[k]!]);
    }
    const scrambled = pairs.reduce((t, [a, b]) => swapped(t, a, b), A);
    const N = 100;
    let diffNormal = 0;
    let diffScrambled = 0;
    for (let i = 0; i < N; i++) {
      const seed = `position-loss-${i}`;
      const r1 = simulateMatch(A, B, seed, FAST);
      const r2 = simulateMatch(scrambled, B, seed, FAST);
      diffNormal += r1.score.home - r1.score.away;
      diffScrambled += r2.score.home - r2.score.away;
    }
    expect(diffScrambled / N).toBeLessThan(diffNormal / N - 0.5);
  });
});
