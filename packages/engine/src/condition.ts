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
export function drainPerMinute(
  p: EnginePlayer,
  isKeeper: boolean,
  pressing: number,
  shift: LevelShift = NO_SHIFT,
): number {
  const C = MODEL.condition;
  if (isKeeper) return C.keeperDrainPerMinute;
  const age = 1 + Math.max(0, p.age - C.ageFrom) * C.agePerYear;
  return (
    C.drainPerMinute *
    scale(-(p.attributes.physical.stamina - shift.outfield - MODEL.pivot.outfield), C.stamina) *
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
 * Maç seviyesi kayması: maçtaki iki ilk 11'in ortalaması ile referans seviye (`MODEL.level`)
 * arasındaki fark. Etkin özelliklerden çıkarılır; her karşılaştırma rakibe göreli olur.
 */
export interface LevelShift {
  /** Teknik, zihinsel ve fiziksel özellikler. */
  outfield: number;
  /** Kalecilik özellikleri. */
  keeper: number;
}

export const NO_SHIFT: LevelShift = { outfield: 0, keeper: 0 };

/**
 * O anki etkin özellikler: görünen özellikler + günün formu + basın toplantısı morali − maç
 * seviyesi kayması, sonra yorgunluk. Fiziksel özellikler yorgunluktan daha çok etkilenir. Kayma yorgunluktan önce
 * çıkarılır: güçlü bir ligde yorulan oyuncu da ortalama ligdeki kadar etkilenir.
 */
export function effectiveAttributes(
  base: Attributes,
  form: number,
  condition: number,
  shift: LevelShift = NO_SHIFT,
  moraleBonus = 0,
): Attributes {
  const bonus = form * MODEL.form.perLevel + moraleBonus;
  const tired = tiredness(condition);
  const physical = 1 - MODEL.condition.physicalLoss * tired;
  const other = 1 - MODEL.condition.otherLoss * tired;
  const map = <T extends Record<string, number>>(group: T, factor: number, minus: number): T => {
    const out = {} as Record<string, number>;
    for (const [k, v] of Object.entries(group)) {
      out[k] = bounded(bounded(v + bonus - minus) * factor);
    }
    return out as T;
  };
  return {
    technical: map(base.technical, other, shift.outfield),
    mental: map(base.mental, other, shift.outfield),
    physical: map(base.physical, physical, shift.outfield),
    goalkeeping: map(base.goalkeeping, other, shift.keeper),
  };
}

/**
 * İki ilk 11'den maç seviyesi kayması: saha oyuncularının (yuva 1–10) teknik/zihinsel/fiziksel ve
 * kalecilerin (yuva 0) kalecilik özelliklerinin ortalaması eksi referans. Görünen özelliklerden
 * hesaplanır (form ve kondisyon hariç).
 */
export function matchLevelShift(lineups: readonly (readonly EnginePlayer[])[]): LevelShift {
  let outfield = 0;
  let nOutfield = 0;
  let keeper = 0;
  let nKeeper = 0;
  for (const players of lineups) {
    players.forEach((p, slot) => {
      const a = p.attributes;
      if (slot === 0) {
        for (const v of Object.values(a.goalkeeping)) {
          keeper += v;
          nKeeper++;
        }
        return;
      }
      for (const group of [a.technical, a.mental, a.physical]) {
        for (const v of Object.values(group)) {
          outfield += v;
          nOutfield++;
        }
      }
    });
  }
  // 1/1024'e yuvarlanır: kayma ikili kesir olur, aynı seviye farkı her zaman aynı kaymayı verir.
  const round = (v: number) => Math.round(v * 1024) / 1024;
  return {
    outfield: nOutfield ? round(outfield / nOutfield - MODEL.level.outfield) : 0,
    keeper: nKeeper ? round(keeper / nKeeper - MODEL.level.keeper) : 0,
  };
}

/** Gol sonrası moral değişimi. */
export function moraleAfterGoal(morale: number, scored: boolean): number {
  const M = MODEL.morale;
  return clamp(scored ? morale + M.goalFor : morale - M.goalAgainst, -M.max, M.max);
}

/** Bir dakikada moral dengeye (0) döner. */
export const moraleDecay = (morale: number): number => morale * (1 - MODEL.morale.decayPerMinute);
