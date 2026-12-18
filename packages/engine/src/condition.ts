import type { Attributes, Personality } from "@kagz/shared";
import { MODEL } from "./model";
import { clamp, scale } from "./modifiers";
import type { EnginePlayer } from "./types";

/**
 * Oyuncu durumu (GAME_DESIGN › Maç içi dinamikler, Oyuncu durumu): maç içi kondisyon düşüşü,
 * günün formu ve maç içi moral. Saf fonksiyonlar; motor bunları her maç dakikasında uygular.
 */

/** Maça giriş kondisyonu (girdi yoksa tam hazır). */
export const startingCondition = (p: EnginePlayer): number => clamp(p.condition ?? 100, 0, 100);

/**
 * Kişiliğe göre geçerli form (GAME_DESIGN › Kişilik maçta): profesyonelin formu "çok kötü" çıkmaz;
 * çıkarsa "kötü" sayılır. Çekilen form (girdideki, doğrulanabilir değer) değişmez; maçta ve
 * ekranda bu değer geçerlidir.
 */
export function effectiveForm(form: number, personality?: Personality): number {
  const level = clamp(Math.round(form), -2, 2);
  return personality === "professional"
    ? Math.max(level, MODEL.personality.professionalMinForm)
    : level;
}

/**
 * Kişiliğe göre maçta geçerli taban özellikler (GAME_DESIGN › Kişilik maçta): tembel oyuncunun
 * çalışkanlığı `MODEL.personality.lazyWorkRate` puan düşük sayılır (en az 1). Görünen özellikler
 * (ekran, MY, maç seviyesi, kaptan) değişmez.
 */
export function matchAttributes(p: EnginePlayer): Attributes {
  if (p.personality !== "lazy") return p.attributes;
  const a = p.attributes;
  const workRate = Math.max(1, a.mental.workRate - MODEL.personality.lazyWorkRate);
  return { ...a, mental: { ...a.mental, workRate } };
}

/** Günün formu seviyesi (−2…+2, girdi yoksa normal; kişiliğe göre). */
export const formLevel = (p: EnginePlayer): number => effectiveForm(p.form ?? 0, p.personality);

/**
 * Dakika başına kondisyon kaybı: düşük kondisyon özelliği, yaş, yoğun pres ve yüksek tempo
 * hızlandırır; düşük tempo yavaşlatır.
 */
export function drainPerMinute(
  p: EnginePlayer,
  isKeeper: boolean,
  pressing: number,
  shift: LevelShift = NO_SHIFT,
  tempo = 3,
): number {
  const C = MODEL.condition;
  if (isKeeper) return C.keeperDrainPerMinute;
  const age = 1 + Math.max(0, p.age - C.ageFrom) * C.agePerYear;
  return (
    C.drainPerMinute *
    scale(-(p.attributes.physical.stamina - shift.outfield - MODEL.pivot.outfield), C.stamina) *
    age *
    scale(pressing - 3, C.pressing) *
    scale(tempo - 3, C.tempo)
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
 * seviyesi kayması − mevki dışı oynama kaybı, sonra yorgunluk. Fiziksel özellikler yorgunluktan
 * daha çok etkilenir. Kayma yorgunluktan önce çıkarılır: güçlü bir ligde yorulan oyuncu da ortalama
 * ligdeki kadar etkilenir.
 *
 * `positionLoss`: mevki dışı oynayan oyuncunun saha özelliklerinden (teknik, zihinsel, fiziksel)
 * düşülen değer (`team.ts` › `positionLoss`; kendi mevkisinde 0). Kalecilik özelliklerine dokunmaz.
 */
export function effectiveAttributes(
  base: Attributes,
  form: number,
  condition: number,
  shift: LevelShift = NO_SHIFT,
  moraleBonus = 0,
  positionLoss = 0,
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
    technical: map(base.technical, other, shift.outfield + positionLoss),
    mental: map(base.mental, other, shift.outfield + positionLoss),
    physical: map(base.physical, physical, shift.outfield + positionLoss),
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

/**
 * Kaptanın gol yiyince moral düşüşünü azaltma oranı (GAME_DESIGN › Vurucular ve kaptan):
 * soğukkanlılık ve karar verme ortalaması `MODEL.captain.from` ve altında 0, `full`'de
 * `maxRelief`, arası doğrusal. Görünen özelliklerden hesaplanır (form ve yorgunluk hariç).
 */
export function captainRelief(captain: EnginePlayer, maxRelief: number): number {
  const C = MODEL.captain;
  const { composure, decisions } = captain.attributes.mental;
  const share = clamp(((composure + decisions) / 2 - C.from) / (C.full - C.from), 0, 1);
  return clamp(maxRelief, 0, 1) * share;
}

/** Gol sonrası moral değişimi. `relief`: yiyen takımda kaptanın azalttığı pay (0–1; yoksa 0). */
export function moraleAfterGoal(morale: number, scored: boolean, relief = 0): number {
  const M = MODEL.morale;
  return clamp(scored ? morale + M.goalFor : morale - M.goalAgainst * (1 - relief), -M.max, M.max);
}

/** Bir dakikada moral dengeye (0) döner. */
export const moraleDecay = (morale: number): number => morale * (1 - MODEL.morale.decayPerMinute);
