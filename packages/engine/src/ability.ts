import type { AttributeKey, Attributes, Position } from "@kagz/shared";

type Weights = Partial<Record<AttributeKey, number>>;

/** Mevkiye göre özellik ağırlıkları. MY (mevcut yetenek) bu ağırlıklarla hesaplanır. */
export const POSITION_WEIGHTS: Record<Position, Weights> = {
  GK: {
    reflexes: 6,
    handling: 5,
    gkPositioning: 4,
    rushingOut: 3,
    agility: 3,
    decisions: 2,
    composure: 2,
  },
  CB: { positioning: 5, heading: 5, tackling: 5, strength: 3, pace: 2, decisions: 2, passing: 2 },
  LB: {
    tackling: 4,
    positioning: 4,
    pace: 3,
    passing: 3,
    heading: 2,
    crossing: 2,
    stamina: 2,
    decisions: 2,
    vision: 2,
  },
  RB: {
    tackling: 4,
    positioning: 4,
    pace: 3,
    passing: 3,
    heading: 2,
    crossing: 2,
    stamina: 2,
    decisions: 2,
    vision: 2,
  },
  DM: {
    tackling: 5,
    positioning: 4,
    decisions: 3,
    passing: 3,
    workRate: 2,
    heading: 2,
    stamina: 2,
    strength: 2,
    pace: 2,
  },
  CM: {
    passing: 4,
    tackling: 3,
    decisions: 3,
    vision: 2,
    firstTouch: 2,
    heading: 2,
    positioning: 2,
    workRate: 2,
    pace: 2,
    shooting: 2,
  },
  AM: {
    passing: 4,
    dribbling: 3,
    shooting: 3,
    vision: 3,
    composure: 2,
    decisions: 2,
    tackling: 2,
    pace: 2,
    firstTouch: 2,
    heading: 2,
  },
  LM: {
    passing: 5,
    pace: 4,
    crossing: 4,
    dribbling: 3,
    tackling: 2,
    workRate: 2,
    positioning: 2,
    heading: 2,
  },
  RM: {
    passing: 5,
    pace: 4,
    crossing: 4,
    dribbling: 3,
    tackling: 2,
    workRate: 2,
    positioning: 2,
    heading: 2,
  },
  LW: {
    pace: 5,
    dribbling: 5,
    shooting: 3,
    firstTouch: 3,
    composure: 2,
    passing: 2,
    crossing: 2,
    agility: 2,
  },
  RW: {
    pace: 5,
    dribbling: 5,
    shooting: 3,
    firstTouch: 3,
    composure: 2,
    passing: 2,
    crossing: 2,
    agility: 2,
  },
  ST: {
    heading: 4,
    shooting: 4,
    composure: 3,
    positioning: 3,
    pace: 3,
    strength: 2,
    firstTouch: 2,
    dribbling: 2,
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
