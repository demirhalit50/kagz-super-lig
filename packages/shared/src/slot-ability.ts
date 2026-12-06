import { attributeValue, type AttributeKey, type Attributes } from "./attributes";
import type { Position } from "./player";
import { positionPenalty } from "./position-penalty";

/**
 * Otomatik dizilim için oyuncunun bir yuvadaki gücü (1–100): o mevkinin özellik ağırlıklarıyla MY
 * eksi mevki cezası; motor maçta oyuncunun gücünü aynı biçimde hesaplar (`team.ts` › `slotScore`).
 * Motorun çalışma zamanı bağımlılığı olmadığı için motorda aynısı var (`lineup.ts` ›
 * `slotAbility`, `assignSlots`); motor testi ikisinin aynı olduğunu denetler.
 */

type Weights = Partial<Record<AttributeKey, number>>;

/** Mevkiye göre özellik ağırlıkları (motor `ability.ts` › `POSITION_WEIGHTS` kopyası). */
const POSITION_WEIGHTS: Record<Position, Weights> = {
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

/** Oyuncunun yuvadaki gücü; kendi mevkisinde MY'sinin kendisi. */
export function slotAbility(
  p: { position: Position; currentAbility: number; attributes?: Attributes },
  slot: Position,
): number {
  if (p.position === slot) return p.currentAbility;
  const base = p.attributes ? abilityAt(p.attributes, slot) : p.currentAbility;
  return base - positionPenalty(p.position, slot);
}

function abilityAt(a: Attributes, position: Position): number {
  let sum = 0;
  let total = 0;
  for (const [key, w] of Object.entries(POSITION_WEIGHTS[position]) as [AttributeKey, number][]) {
    sum += attributeValue(a, key) * w;
    total += w;
  }
  return Math.max(1, Math.min(100, Math.round(((sum / total - 1) / 19) * 99 + 1)));
}

/**
 * Yuvalara oyuncu yerleştirir (Halit kararı, 2026-12-06): önce herkes kendi mevkisinin yuvasına
 * (aynı mevkiden çok oyuncu varsa güçlüsü), kalan yuvalar sonra; her aşamada bütün (yuva, oyuncu)
 * çiftlerinin en güçlüsünden başlanır (yuvadaki güç); yuva ya da oyuncu doluysa geçilir (eşitlikte
 * yuva, sonra oyuncu sırası). Dönen dizi yuva sırasıyla oyuncu indeksi (yoksa −1).
 */
export function assignSlots(
  players: readonly { position: Position; currentAbility: number; attributes?: Attributes }[],
  slots: readonly Position[],
): number[] {
  const pairs: { s: number; p: number; own: number; v: number }[] = [];
  slots.forEach((slot, s) =>
    players.forEach((pl, p) =>
      pairs.push({ s, p, own: pl.position === slot ? 1 : 0, v: slotAbility(pl, slot) }),
    ),
  );
  pairs.sort((a, b) => b.own - a.own || b.v - a.v || a.s - b.s || a.p - b.p);
  const result = slots.map(() => -1);
  const used = new Set<number>();
  for (const { s, p } of pairs) {
    if (result[s] !== -1 || used.has(p)) continue;
    result[s] = p;
    used.add(p);
  }
  return result;
}
