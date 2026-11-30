import type { Attributes } from "@kagz/shared";
import { MODEL } from "./model";
import { clamp, scale } from "./modifiers";
import type { EnginePlayer } from "./types";

/**
 * Oyuncu durumu (GAME_DESIGN › Maç içi dinamikler, Oyuncu durumu): maç içi kondisyon düşüşü,
 * günün formu ve maç içi moral. Saf fonksiyonlar; motor bunları her maç dakikasında uygular.
 */

/** Maça giriş kondisyonu (girdi yoksa tam hazır). */
export const startingCondition = (p: EnginePlayer): number => clamp(p.condition ?? 100, 0, 100);

/** Günün formu seviyesi (−2…+2, girdi yoksa normal). */
export const formLevel = (p: EnginePlayer): number => clamp(Math.round(p.form ?? 0), -2, 2);

/** Dakika başına kondisyon kaybı: düşük kondisyon özelliği, yaş ve yoğun pres hızlandırır. */
export function drainPerMinute(p: EnginePlayer, isKeeper: boolean, pressing: number): number {
  const C = MODEL.condition;
  if (isKeeper) return C.keeperDrainPerMinute;
  const age = 1 + Math.max(0, p.age - C.ageFrom) * C.agePerYear;
  return (
    C.drainPerMinute *
    scale(-(p.attributes.physical.stamina - MODEL.pivot.outfield), C.stamina) *
    age *
    scale(pressing - 3, C.pressing)
  );
}

/** Yorgunluk oranı: eşik üstünde 0, kondisyon 0'da 1. */
export function tiredness(condition: number): number {
  const t = MODEL.condition.threshold;
  return condition >= t ? 0 : (t - condition) / t;
}

const bounded = (v: number) => clamp(v, 1, 20);

/**
 * O anki etkin özellikler: görünen özellikler + günün formu, sonra yorgunluk. Fiziksel özellikler
 * yorgunluktan daha çok etkilenir.
 */
export function effectiveAttributes(base: Attributes, form: number, condition: number): Attributes {
  const bonus = form * MODEL.form.perLevel;
  const tired = tiredness(condition);
  const physical = 1 - MODEL.condition.physicalLoss * tired;
  const other = 1 - MODEL.condition.otherLoss * tired;
  const map = <T extends Record<string, number>>(group: T, factor: number): T => {
    const out = {} as Record<string, number>;
    for (const [k, v] of Object.entries(group)) out[k] = bounded(bounded(v + bonus) * factor);
    return out as T;
  };
  return {
    technical: map(base.technical, other),
    mental: map(base.mental, other),
    physical: map(base.physical, physical),
    goalkeeping: map(base.goalkeeping, other),
  };
}

/** Gol sonrası moral değişimi. */
export function moraleAfterGoal(morale: number, scored: boolean): number {
  const M = MODEL.morale;
  return clamp(scored ? morale + M.goalFor : morale - M.goalAgainst, -M.max, M.max);
}

/** Bir dakikada moral dengeye (0) döner. */
export const moraleDecay = (morale: number): number => morale * (1 - MODEL.morale.decayPerMinute);
