import type { Attributes, Formation, Position, Tactic, TeamInstructions } from "@kagz/shared";
import { computeCurrentAbility } from "./ability";
import { FORMATION_SLOTS } from "./formations";
import { positionPenalty } from "./position-penalty";

export { positionPenalty };

const DEFAULT_INSTRUCTIONS: TeamInstructions = {
  mentality: 3,
  pressing: 3,
  defensiveLine: 3,
  tempo: 3,
  width: 3,
  passingStyle: 3,
};

interface PickablePlayer {
  id: string;
  position: Position;
  currentAbility: number;
  /** Varsa yuvadaki güç o mevkinin özellik ağırlıklarıyla hesaplanır (maçtaki gibi). */
  attributes?: Attributes;
  /**
   * Yuvadaki gücün çarpanı (varsayılan 1): sunucu taktiği olmayan kulüpte yorgun oyuncuyu maçta
   * yaşayacağı güç kaybı kadar zayıf sayar (`@kagz/shared` › `expectedConditionFactor`).
   */
  weight?: number;
}

/**
 * Otomatik dizilim için oyuncunun bir yuvadaki gücü (1–100): kendi mevkisinde MY, başka mevkide o
 * mevkinin ağırlıklarıyla MY eksi mevki cezası (maçta `team.ts` › `slotScore` gibi). Web için
 * aynısı `@kagz/shared` › `slot-ability.ts`'de (test ikisinin aynı olduğunu denetler).
 */
export function slotAbility(
  p: { position: Position; currentAbility: number; attributes?: Attributes },
  slot: Position,
): number {
  if (p.position === slot) return p.currentAbility;
  const base = p.attributes ? computeCurrentAbility(p.attributes, slot) : p.currentAbility;
  return base - positionPenalty(p.position, slot);
}

/**
 * Yuvalara oyuncu yerleştirir (Halit kararı, 2026-12-06): önce herkes kendi mevkisinin yuvasına
 * (aynı mevkiden çok oyuncu varsa güçlüsü), kalan yuvalar sonra; her aşamada bütün (yuva, oyuncu)
 * çiftlerinin en güçlüsünden başlanır (yuvadaki güç); yuva ya da oyuncu doluysa geçilir (eşitlikte
 * yuva, sonra oyuncu sırası; kimlikten bağımsız). Dönen dizi yuva sırasıyla oyuncu indeksi (yoksa −1).
 * `weight` (varsayılan 1) yuvadaki gücü çarpar (shared'daki kopyayla aynı).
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

/**
 * Kayıtlı taktiği olmayan takımlar için otomatik taktik: her yuvaya en uygun oyuncu, yedeklere
 * kalanların en güçlüleri (güç `weight` ile çarpılır). Yalnızca sunucu ve mock'lar kullanır;
 * simulateMatch her zaman açık bir taktik alır. Kimlikten bağımsız: eşitlikte oyuncu listesi sırası
 * belirleyicidir, id değil.
 */
export function autoPickTactic(
  players: readonly PickablePlayer[],
  formation: Formation = "4-4-2",
  instructions: TeamInstructions = DEFAULT_INSTRUCTIONS,
): Tactic {
  const slots = FORMATION_SLOTS[formation];
  const picked = assignSlots(
    players,
    slots.map((s) => s.position),
  );
  if (picked.some((i) => i < 0))
    throw new Error("Dizilim için yeterli oyuncu yok (en az 11 gerekli)");
  const used = new Set(picked);
  const lineup = slots.map((slot, slotIndex) => ({
    slot: slotIndex,
    playerId: players[picked[slotIndex]!]!.id,
    role: slot.role,
  }));
  const bench = players
    .map((p, i) => ({ p, i }))
    .filter(({ i }) => !used.has(i))
    .sort((a, b) => b.p.currentAbility * (b.p.weight ?? 1) - a.p.currentAbility * (a.p.weight ?? 1))
    .slice(0, 7)
    .map(({ p }) => p.id);
  return { formation, lineup, bench, instructions };
}
