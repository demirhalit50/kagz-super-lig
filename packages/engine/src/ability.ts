import type { AttributeKey, Attributes, Position } from "@kagz/shared";

type Weights = Partial<Record<AttributeKey, number>>;

/** Mevkiye göre özellik ağırlıkları. MY (mevcut yetenek) bu ağırlıklarla hesaplanır. */
export const POSITION_WEIGHTS: Record<Position, Weights> = {
  GK: {
    reflexes: 5,
    gkPositioning: 4,
    handling: 4,
    rushingOut: 3,
    decisions: 2,
    composure: 2,
    agility: 2,
    passing: 1,
  },
  CB: {
    tackling: 5,
    heading: 4,
    positioning: 5,
    strength: 3,
    decisions: 2,
    pace: 2,
    composure: 1,
    passing: 1,
  },
  LB: {
    tackling: 4,
    positioning: 3,
    pace: 4,
    stamina: 3,
    crossing: 3,
    passing: 2,
    workRate: 2,
    dribbling: 1,
  },
  RB: {
    tackling: 4,
    positioning: 3,
    pace: 4,
    stamina: 3,
    crossing: 3,
    passing: 2,
    workRate: 2,
    dribbling: 1,
  },
  DM: {
    tackling: 4,
    positioning: 4,
    passing: 3,
    workRate: 3,
    stamina: 3,
    decisions: 3,
    strength: 2,
    vision: 1,
  },
  CM: {
    passing: 5,
    vision: 3,
    decisions: 3,
    firstTouch: 3,
    workRate: 3,
    stamina: 3,
    tackling: 1,
    shooting: 1,
  },
  AM: {
    passing: 4,
    vision: 5,
    dribbling: 4,
    firstTouch: 3,
    shooting: 3,
    decisions: 3,
    composure: 2,
    agility: 1,
  },
  LM: { crossing: 4, pace: 4, dribbling: 3, stamina: 3, passing: 3, workRate: 2, firstTouch: 2 },
  RM: { crossing: 4, pace: 4, dribbling: 3, stamina: 3, passing: 3, workRate: 2, firstTouch: 2 },
  LW: { dribbling: 5, pace: 5, crossing: 3, agility: 3, shooting: 3, firstTouch: 3, composure: 1 },
  RW: { dribbling: 5, pace: 5, crossing: 3, agility: 3, shooting: 3, firstTouch: 3, composure: 1 },
  ST: {
    shooting: 5,
    composure: 4,
    positioning: 3,
    firstTouch: 3,
    heading: 3,
    pace: 3,
    strength: 2,
    dribbling: 1,
  },
};

/** Özellik grubu üzerinden düz erişim. */
export function attr(a: Attributes, key: AttributeKey): number {
  if (key in a.technical) return a.technical[key as keyof Attributes["technical"]];
  if (key in a.mental) return a.mental[key as keyof Attributes["mental"]];
  if (key in a.physical) return a.physical[key as keyof Attributes["physical"]];
  return a.goalkeeping[key as keyof Attributes["goalkeeping"]];
}

/** 1–20 ölçeğindeki ağırlıklı ortalama. */
export function weightedAttributeAverage(a: Attributes, position: Position): number {
  const weights = POSITION_WEIGHTS[position];
  let sum = 0;
  let total = 0;
  for (const [key, w] of Object.entries(weights) as [AttributeKey, number][]) {
    sum += attr(a, key) * w;
    total += w;
  }
  return sum / total;
}

/** Mevcut yetenek (MY), 1–100. GAME_DESIGN: "Özelliklerin mevkiye göre ağırlıklı ortalaması". */
export function computeCurrentAbility(a: Attributes, position: Position): number {
  const avg = weightedAttributeAverage(a, position);
  return Math.max(1, Math.min(100, Math.round(((avg - 1) / 19) * 99 + 1)));
}
