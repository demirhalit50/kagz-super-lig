import type { Attributes } from "@kagz/shared";
import { MODEL, type Action } from "./model";
import { applyOdds, clamp, scale, type ChanceQuality } from "./modifiers";
import type { Band } from "./zones";

/**
 * Baskı, pres ve karşılama (GAME_DESIGN › Defans ve pres; motor 0.58.0, Burak isteği; öneri). Saf
 * fonksiyonlar. Yeni taktik ayarı yok: hepsi pres talimatına (1–5) bağlanır.
 *
 * | Seçim            | Kazancı                                        | Bedeli                             |
 * | ---------------- | ---------------------------------------------- | ---------------------------------- |
 * | Pres (4–5)       | topu önde kapar, önde kaptığından hızlı çıkar   | geçilirse arkası boş: açık şut     |
 * | Karşılama (1–2)  | ceza sahası kalabalık, geçilmez                | topu geride kapar, dıştan şut, orta |
 *
 * `s`: EngineConfig.tacticStrength; 0 ise talimata bağlı her etki kapanır, ceza sahasındaki temel
 * baskı kalır.
 */

const P = MODEL.pressure;
const up = (pressing: number) => Math.max(0, pressing - 3);
const down = (pressing: number) => Math.max(0, 3 - pressing);

/** Topu alan oyuncunun üstündeki baskı: 0 boş, 1 yanında rakip var, 2 dibinde rakip var. */
export type PressureLevel = 0 | 1 | 2;

export interface PressureInput {
  box: boolean;
  /** Savunan takımın pres talimatı (1–5). */
  pressing: number;
  /** Bölgedeki savunma okuması ortalamadan ne kadar iyi (puan). */
  reading: number;
  quality: ChanceQuality;
  /** Pres az önce kırıldı mı (bkz. `pressBeatenChance`). */
  beaten: boolean;
  /** Topa sahip takımın acelesi (`haste`); verilmezse 1. */
  haste?: number;
  s: number;
}

/**
 * Topa sahip takımın bloğa karşı acelesi (tempo 1–5 → 0–2, dengede 1): aceleci takım karşılayan
 * bloğa çarpar ve dıştan vurur, sabırlı takım boşluğu bekler (GAME_DESIGN › Tempo ile aynı yön).
 */
export const haste = (tempo: number): number => clamp(1 + 0.5 * (tempo - 3), 0, 2);

/** Topu alan oyuncuya baskı: `u` tek çekim; küçükse rakip dibinde, büyükse oyuncu boş. */
export function pressureLevel(i: PressureInput, u: number): PressureLevel {
  const place = i.box ? P.box : P.range;
  // Ceza sahasında karşılayan takım kalabalıktır; dışarıda pres yapan çıkar, karşılayan çıkmaz.
  const style = i.box
    ? scale(down(i.pressing) * (i.haste ?? 1), P.boxBlock * i.s)
    : scale(i.pressing - 3, P.rangePress * i.s);
  const gone = i.quality === 2 ? P.clearChance : 1;
  const late = i.beaten ? P.beatenGap : 1;
  const m = (style * scale(i.reading, P.reading)) / (gone * late);
  const tight = applyOdds(place.tight, m);
  if (u < tight) return 2;
  return u >= 1 - applyOdds(place.free, 1 / m) ? 0 : 1;
}

/** Baskının karara etkisi: sıkışan oyuncu sürmez, pas arar ya da acele vurur; boş kalan vurur. */
export const pressureChoice = (level: PressureLevel, action: Action): number =>
  P.choice[level]![action] ?? 1;

/** Baskının şuta etkisi: xG ve blok oranlarının çarpanı. */
export const pressureShot = (level: PressureLevel) => P.shot[level];

/** Pres yapan takım rakibin yarısında topu daha çok kapar (kayıp oranının çarpanı; etkin pres). */
export const highPressWin = (effective: number, band: Band, s: number): number =>
  band <= 2 ? scale(up(effective), P.highWin[band]! * s) : 1;

/** Rakip yarıda (kazananın gözünden bant 3–4) kapılan topun hızlı hücuma dönme olasılığı. */
export const highRegainChance = (pressing: number, freshness: number, s: number): number =>
  clamp(P.highRegain * up(pressing) * freshness * s, 0, 0.9);

/**
 * Presin kırılması: yoğun pres yapan takım ileri pasla ya da çalımla geçildi, arkası boş. Presi
 * iyi okuyan (`skill`: ortalamadan fark) ve yorgun rakibi yakalayan takım daha çok kırar. Pres
 * dengede ya da altındaysa 0: karşılayan takım geçilmez, önünde oynanır.
 */
export function pressBeatenChance(
  pressing: number,
  by: "pass" | "dribble",
  skill: number,
  freshness: number,
  s: number,
): number {
  if (pressing <= 3) return 0;
  const tired = 1 + P.beatenTired * (1 - freshness);
  return clamp(P.beaten[by] * up(pressing) * s * scale(skill, P.beatenSkill) * tired, 0, 0.9);
}

/**
 * Karşılayan takıma karşı son bandın önünde (bant 3) şut ve orta daha sık (acelesi olan takımda
 * çok, sabırlıda az: `hurry`), pres yapana karşı seyrek.
 */
export const standOffChoice = (
  pressing: number,
  band: Band,
  action: "shot" | "cross",
  s: number,
  hurry = 1,
): number =>
  band === 3 ? scale(down(pressing) * hurry - up(pressing), P.standOff[action] * s) : 1;

/**
 * Karşılayan takımın önü kapalı: ceza sahasına pas zorlaşır (oran çarpanı); topu kısa pasla içeri
 * taşımak isteyen takıma (`passingStyle` 3'ün altı) daha çok.
 */
export const standOffEntry = (pressing: number, passingStyle: number, s: number): number =>
  scale(
    -down(pressing) * (1 + P.standOff.entryShort * Math.max(0, 3 - passingStyle)),
    P.standOff.entry * s,
  );

/** Presi kıran oyuncunun becerisi: pasta görüş ve soğukkanlılık, çalımda top sürme (ortalamadan fark). */
export const pressEscape = (a: Attributes, by: "pass" | "dribble"): number =>
  (by === "pass"
    ? (a.technical.passing + a.mental.vision + a.mental.composure) / 3
    : (2 * a.technical.dribbling + a.mental.composure) / 3) - MODEL.pivot.outfield;
