import type { MoraleLevel, MoraleReason, Personality } from "@kagz/shared";

/**
 * Oyuncu morali (GAME_DESIGN › Oyuncu morali; kullanıcı isteği, 2026-12-10). Saf hesap: moral
 * puanı (−max…+max), kulübün her resmî maçından sonra son duruma göre değişir; seviyesi (−2…+2)
 * maç kilitlenince motora girer ve her seviye bütün özelliklere `morale.effect` ekler.
 *
 * Kartopu olmasın diye: önce puanın `settle` oranı normale döner (iyi giden takımın morali kendi
 * kendine şişmez, kötü gidenin dibe çakılıp kalmaz), sonra bu maçın değişimleri eklenir; puan
 * ±max ile sınırlıdır ve en yüksek seviye bile yalnızca ±2 × `morale.effect`'tir.
 */

export interface MoraleLevels {
  /** Puan en az bu kadarsa yüksek (eksi tarafta düşük). */
  high: number;
  /** Puan en az bu kadarsa çok yüksek (eksi tarafta çok düşük). */
  veryHigh: number;
  /** Puanın sınırı (±). */
  max: number;
}

export interface MoraleChanges {
  /** Her maçtan sonra puanın normale dönen oranı (0,35 = %35). */
  settle: number;
  win: number;
  loss: number;
  /** Derbide sonucun etkisi çarpanı. */
  derby: number;
  /** İlk 11'de oynadı. */
  started: number;
  /** "Süre istiyor" etiketi var (GAME_DESIGN › Süre isteyen oyuncu). */
  wantsPlayingTime: number;
  /** Maç puanı en az `at` ise. */
  goodRating: { at: number; delta: number };
  /** Maç puanı en çok `at` ise. */
  badRating: { at: number; delta: number };
  /** Menajerli kulüpte sözleşmesinin son sezonunda (yenilenmedi). */
  contractEnding: number;
}

export interface MoralePersonality {
  /** Profesyonel: bütün değişimlerin çarpanı (istikrarlı). */
  professional: number;
  /** Medya düşkünü: bütün değişimlerin çarpanı (iniş çıkışlı). */
  mediaDarling: number;
  /** Hırslı: yalnızca mağlubiyetin çarpanı. */
  ambitiousLoss: number;
}

export interface MoraleRules {
  levels: MoraleLevels;
  changes: MoraleChanges;
  personality: MoralePersonality;
  /** Seviye başına bütün özelliklere eklenen değer. */
  effect: number;
}

/** Oyuncunun bu maçtaki durumu (kulübünün tarafından). */
export interface MoraleMatch {
  result: "win" | "draw" | "loss";
  derby: boolean;
  started: boolean;
  /** Maç puanı (1–10); oynamadıysa null. */
  rating: number | null;
  wantsPlayingTime: boolean;
  contractEnding: boolean;
}

const round2 = (x: number) => Math.round(x * 100) / 100;

/** Moral puanından seviye (−2…+2). */
export function moraleLevelOf(points: number, levels: MoraleLevels): MoraleLevel {
  const size = Math.abs(points);
  const step = size >= levels.veryHigh ? 2 : size >= levels.high ? 1 : 0;
  if (step === 0) return 0;
  return (points < 0 ? -step : step) as MoraleLevel;
}

/** Seviyenin maçta bütün özelliklere etkisi (normalde 0; −0 yazılmaz). */
export const moraleEffectOf = (level: number, effect: number) =>
  level === 0 ? 0 : round2(level * effect);

/** Kişiliğe göre bütün değişimlerin çarpanı (normale dönüş hariç). */
function swing(personality: Personality, p: MoralePersonality): number {
  if (personality === "professional") return p.professional;
  if (personality === "mediaDarling") return p.mediaDarling;
  return 1;
}

/**
 * Bir maçtan sonra yeni moral puanı ve değişimin nedenleri (etkisi 0 olan neden yazılmaz). Sıra:
 * sonuç, ilk 11, süre isteme, maç puanı, sözleşme, normale dönüş.
 */
export function nextMorale(
  points: number,
  personality: Personality,
  match: MoraleMatch,
  rules: Pick<MoraleRules, "levels" | "changes" | "personality">,
): { points: number; reasons: MoraleReason[] } {
  const c = rules.changes;
  const k = swing(personality, rules.personality);
  const reasons: MoraleReason[] = [];
  const add = (kind: MoraleReason["kind"], delta: number) => {
    const d = round2(delta);
    if (d !== 0) reasons.push({ kind, delta: d });
  };
  const derby = match.derby ? c.derby : 1;
  if (match.result === "win") add(match.derby ? "derbyWin" : "win", c.win * derby * k);
  if (match.result === "loss") {
    const ambitious = personality === "ambitious" ? rules.personality.ambitiousLoss : 1;
    add(match.derby ? "derbyLoss" : "loss", c.loss * derby * k * ambitious);
  }
  if (match.started) add("started", c.started * k);
  if (match.wantsPlayingTime) add("wantsPlayingTime", c.wantsPlayingTime * k);
  if (match.rating !== null) {
    if (match.rating >= c.goodRating.at) add("goodRating", c.goodRating.delta * k);
    else if (match.rating <= c.badRating.at) add("badRating", c.badRating.delta * k);
  }
  if (match.contractEnding) add("contractEnding", c.contractEnding * k);
  add("settle", -points * c.settle);
  const total = reasons.reduce((sum, r) => sum + r.delta, points);
  const max = rules.levels.max;
  return { points: round2(Math.max(-max, Math.min(max, total))), reasons };
}
