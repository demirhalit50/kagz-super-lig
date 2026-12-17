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

/**
 * Mevkinin MY'sinde en ağır `n` özellik (ağırlığa göre; eşitlikte tablo sırası): kadro kartında ve
 * maç ekranında öne çıkan özellikler. Ağırlıklar gizli değil (GAME_DESIGN › Taktik ve maç motoru › MY ağırlıkları).
 */
export function keyAttributesFor(position: Position, n = 4): AttributeKey[] {
  return (Object.entries(POSITION_WEIGHTS[position]) as [AttributeKey, number][])
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([key]) => key);
}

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
 *
 * `weight` (isteğe bağlı, varsayılan 1) yuvadaki gücü çarpar: taktik ekranındaki "Otomatik doldur"
 * yorgun oyuncuyu maçta yaşayacağı güç kaybı kadar zayıf sayar (GAME_DESIGN › Maça giriş kondisyonu).
 */
export function assignSlots(
  players: readonly {
    position: Position;
    currentAbility: number;
    attributes?: Attributes;
    weight?: number;
  }[],
  slots: readonly Position[],
): number[] {
  const pairs: { s: number; p: number; own: number; v: number }[] = [];
  slots.forEach((slot, s) =>
    players.forEach((pl, p) =>
      pairs.push({
        s,
        p,
        own: pl.position === slot ? 1 : 0,
        v: slotAbility(pl, slot) * (pl.weight ?? 1),
      }),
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
