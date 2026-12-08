import type { Attributes } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { effectiveAttributes, matchAttributes } from "./condition";
import { FORMATION_SLOTS } from "./formations";
import { positionPenalty } from "./position-penalty";
import { simulateMatch } from "./simulate";
import {
  applyShape,
  buildTeam,
  liveShape,
  positionLoss,
  relayout,
  retune,
  setInstructions,
  setShape,
  substitute,
  type TeamState,
} from "./team";
import { makeBalancedTeams } from "./test-helpers";
import type { EngineTeam } from "./types";

/**
 * Mevki dışı oynama maçta (GAME_DESIGN › Mevki dışı oynama; Halit isteği, 2026-12-08): oyuncunun
 * yuvasındaki mevkiye göre ceza × 19/99 bütün saha özelliklerinden (teknik, zihinsel, fiziksel)
 * düşülür. Kendi mevkisindeki oyuncu etkilenmez; oyuncu değişikliğinde, senaryo formasyonunda ve
 * canlı taktikte kayıp yeni yuvaya göre yeniden hesaplanır.
 */
const [A, B] = makeBalancedTeams("position-loss", 2) as [EngineTeam, EngineTeam];
const OFF = { recordFrames: false } as const;
const OUTFIELD = ["technical", "mental", "physical"] as const;

const slotOf = (team: EngineTeam, position: string) =>
  FORMATION_SLOTS[team.tactic.formation].findIndex((s) => s.position === position);
const idAt = (team: EngineTeam, slot: number) =>
  team.tactic.lineup.find((e) => e.slot === slot)!.playerId;
/** İki yuvadaki oyuncular yer değiştirir (yuvalar ve roller aynı kalır). */
const swapped = (team: EngineTeam, pairs: readonly (readonly [number, number])[]): EngineTeam => {
  const to = new Map<string, string>();
  for (const [a, b] of pairs) {
    to.set(idAt(team, a), idAt(team, b));
    to.set(idAt(team, b), idAt(team, a));
  }
  return {
    ...team,
    tactic: {
      ...team.tactic,
      lineup: team.tactic.lineup.map((e) => ({ ...e, playerId: to.get(e.playerId) ?? e.playerId })),
    },
  };
};
/** Takımın her yuvasında beklenen kayıp ve o kayıpla etkin özellikler (kondisyon tam, form 0 değilse de aynı hesap). */
const expectLossesMatchSlots = (state: TeamState) => {
  state.players.forEach((p, i) => {
    const loss = positionLoss(p.position, state.slots[i]!.position);
    expect(state.positionLoss[i]).toBe(loss);
    expect(state.attrs[i]).toEqual(
      effectiveAttributes(
        matchAttributes(p),
        state.form[i]!,
        state.condition[i]!,
        state.shift,
        0,
        loss,
      ),
    );
  });
};
const total = (a: Attributes) =>
  OUTFIELD.reduce((sum, g) => sum + Object.values(a[g]).reduce((x, y) => x + y, 0), 0);

describe("mevki dışı oynama: kayıp", () => {
  it("ceza × 19/99; kendi mevkisinde 0; kaleci ↔ saha için ek kayıp yok", () => {
    expect(positionLoss("CM", "CM")).toBe(0);
    expect(positionLoss("CB", "LB")).toBeCloseTo((3 * 19) / 99, 12);
    expect(positionLoss("CB", "LB")).toBeCloseTo(0.58, 2);
    expect(positionLoss("AM", "ST")).toBeCloseTo((6 * 19) / 99, 12);
    expect(positionLoss("DM", "AM")).toBeCloseTo((12 * 19) / 99, 12);
    expect(positionLoss("CB", "AM")).toBeCloseTo((18 * 19) / 99, 12);
    expect(positionLoss("CB", "ST")).toBeCloseTo((25 * 19) / 99, 12);
    expect(positionLoss("CB", "ST")).toBeCloseTo(4.8, 1);
    expect(positionLoss("GK", "CB")).toBe(0);
    expect(positionLoss("ST", "GK")).toBe(0);
  });

  it("saha özelliklerinin hepsinden aynı değer düşer; kalecilik özellikleri değişmez", () => {
    const p = A.players.find((x) => x.position === "CM")!;
    const loss = positionLoss("CM", "ST");
    const own = effectiveAttributes(p.attributes, 0, 100);
    const away = effectiveAttributes(p.attributes, 0, 100, undefined, 0, loss);
    for (const group of OUTFIELD) {
      for (const [key, value] of Object.entries(own[group])) {
        const got = (away[group] as Record<string, number>)[key]!;
        // Özellik 1'in altına inmez (sınır).
        expect(got).toBeCloseTo(Math.max(1, value - loss), 10);
      }
    }
    expect(away.goalkeeping).toEqual(own.goalkeeping);
  });
});

describe("mevki dışı oynama: maçta", () => {
  it("kendi mevkisindeki oyuncu etkilenmez", () => {
    const state = buildTeam(A, "home");
    state.players.forEach((p, i) => {
      expect(positionPenalty(p.position, state.slots[i]!.position)).toBe(0);
    });
    expect(state.positionLoss).toEqual(state.players.map(() => 0));
    expectLossesMatchSlots(state);
  });

  it("stoper forvette, forvet stoperde oynarsa ikisinin de saha özellikleri düşer", () => {
    const cb = slotOf(A, "CB");
    const st = slotOf(A, "ST");
    const own = buildTeam(A, "home");
    const out = buildTeam(swapped(A, [[cb, st]]), "home");
    const loss = (25 * 19) / 99;
    expect(out.players[st]!.id).toBe(own.players[cb]!.id);
    expect(out.positionLoss[st]).toBeCloseTo(loss, 12);
    expect(out.positionLoss[cb]).toBeCloseTo(loss, 12);
    expectLossesMatchSlots(out);
    // Aynı oyuncu: forvet yuvasında her saha özelliği kayıp kadar (1'e dayanmadıkça) düşük.
    for (const group of OUTFIELD) {
      for (const [key, value] of Object.entries(own.attrs[cb]![group])) {
        const got = (out.attrs[st]![group] as Record<string, number>)[key]!;
        expect(got).toBeCloseTo(Math.max(1, value - loss), 10);
      }
    }
    expect(out.attrs[st]!.goalkeeping).toEqual(own.attrs[cb]!.goalkeeping);
    // Yeri değişmeyenler aynı.
    const other = slotOf(A, "RB");
    expect(out.attrs[other]).toEqual(own.attrs[other]);
  });

  it("oyuncu değişikliği: giren oyuncunun kaybı girdiği yuvaya göre", () => {
    const state = buildTeam(A, "home");
    const st = slotOf(A, "ST");
    // Yedeklerden forvet olmayan bir saha oyuncusu forvet yuvasına girer.
    const b = state.bench.findIndex((p) => p.position !== "GK" && p.position !== "ST");
    expect(b).toBeGreaterThanOrEqual(0);
    const incoming = state.bench[b]!;
    substitute(state, st, b);
    expect(state.players[st]).toBe(incoming);
    expect(state.positionLoss[st]).toBe(positionLoss(incoming.position, "ST"));
    expect(state.positionLoss[st]).toBeGreaterThan(0);
    expectLossesMatchSlots(state);
    // Kendi mevkisine giren yedek etkilenmez.
    const fresh = buildTeam(A, "home");
    const natural = fresh.bench.findIndex((p) => p.position === "ST");
    if (natural >= 0) {
      substitute(fresh, st, natural);
      expect(fresh.positionLoss[st]).toBe(0);
    }
  });

  it("senaryo formasyonu: kayıp yeni yuvalara göre yeniden hesaplanır, dönünce eskisi olur", () => {
    const team: EngineTeam = {
      ...A,
      tactic: {
        ...A.tactic,
        scenarioShapes: {
          losing: {
            formation: "4-3-3",
            lineup: A.tactic.lineup.map((s) => ({
              ...s,
              role: FORMATION_SLOTS["4-3-3"][s.slot]!.role,
            })),
          },
        },
      },
    };
    const state = buildTeam(team, "home");
    const before = state.attrs.map((a) => structuredClone(a));
    expect(setShape(state, "losing")).toBe(true);
    relayout(state);
    expect(state.slots).toEqual(FORMATION_SLOTS["4-3-3"]);
    // 4-4-2'nin oyuncuları 4-3-3 yuvalarında: en az biri artık mevki dışı.
    expect(state.positionLoss.some((l) => l > 0)).toBe(true);
    expectLossesMatchSlots(state);
    // Talimat da değişiyorsa (`setInstructions`) aynı.
    expect(setShape(state, "base")).toBe(true);
    setInstructions(state, state.ins);
    expect(state.positionLoss).toEqual(state.players.map(() => 0));
    expect(state.attrs).toEqual(before);
  });

  it("canlı taktik: formasyon ve yuvalar değişince kayıp yeniden hesaplanır", () => {
    const state = buildTeam(A, "home");
    const cb = slotOf(A, "CB");
    const st = slotOf(A, "ST");
    // Aynı formasyonda stoper ile forvet yer değiştirir.
    const lineup = A.tactic.lineup.map((e) => ({
      playerId: e.playerId,
      slot: e.slot === cb ? st : e.slot === st ? cb : e.slot,
      role: FORMATION_SLOTS[A.tactic.formation][e.slot === cb ? st : e.slot === st ? cb : e.slot]!
        .role,
    }));
    const shape = liveShape(state, A.tactic.formation, lineup, 0);
    expect(shape).not.toBeNull();
    applyShape(state, shape!);
    retune(state);
    expect(state.positionLoss[cb]).toBeCloseTo((25 * 19) / 99, 12);
    expect(state.positionLoss[st]).toBeCloseTo((25 * 19) / 99, 12);
    expectLossesMatchSlots(state);
  });

  it("aynı özelliklerle mevki dışı oynayan takım daha az puan toplar", () => {
    // Yalnızca mevki etiketi değişir (özellikler ve dizilim aynı): iki stoper "forvet", iki forvet
    // "stoper" sayılır; dördü de uç uca mevki dışı oynar. Fark yalnızca mevki kaybından gelir.
    const slots = FORMATION_SLOTS[A.tactic.formation];
    const idsAt = (position: string) =>
      slots.flatMap((s, i) => (s.position === position ? [idAt(A, i)] : []));
    const relabel = new Map<string, "CB" | "ST">([
      ...idsAt("CB").map((id) => [id, "ST"] as const),
      ...idsAt("ST").map((id) => [id, "CB"] as const),
    ]);
    expect(relabel.size).toBe(4);
    const wrong: EngineTeam = {
      ...A,
      players: A.players.map((p) => ({ ...p, position: relabel.get(p.id) ?? p.position })),
    };
    const own = buildTeam(A, "home");
    const out = buildTeam(wrong, "home");
    const sum = (s: TeamState) => s.attrs.reduce((x, a) => x + total(a), 0);
    expect(out.positionLoss.filter((l) => l > 0)).toHaveLength(4);
    expect(sum(out)).toBeLessThan(sum(own));

    const n = 200;
    const points = (home: EngineTeam, label: string) => {
      let pts = 0;
      let goals = 0;
      for (let i = 0; i < n; i++) {
        const r = simulateMatch(home, B, `position-loss:${label}:${i}`, OFF);
        pts += r.score.home > r.score.away ? 3 : r.score.home === r.score.away ? 1 : 0;
        goals += r.score.home - r.score.away;
      }
      return { pts: pts / n, goals: goals / n };
    };
    const natural = points(A, "natural");
    const misplaced = points(wrong, "wrong");
    // Ölçüm (motor 0.30.0, 200 maç): maç başına puan 1,41 → 0,84; averaj 0,00 → −0,73.
    expect(misplaced.pts).toBeLessThan(natural.pts - 0.3);
    expect(misplaced.goals).toBeLessThan(natural.goals - 0.4);
  });
});
