/**
 * Güç (MY) ve özellik renkleri: beş bant, zayıftan güçlüye kırmızı → turuncu → sarı → yeşil →
 * koyu yeşil (kullanıcı isteği, 2026-12-08: "yeteneklerin rengi daha belli olsun"). Bütün
 * ekranlarda aynı eşikler kullanılır. Renk yalnızca destektir: sayı her zaman yazılır.
 */
export type RatingBand = 1 | 2 | 3 | 4 | 5;

/** MY eşikleri: 80+, 70–79, 60–69, 50–59, 50 altı. */
const ABILITY_STEPS = [80, 70, 60, 50] as const;
/** Özellik eşikleri (ham 1–20; ekranda ×5): 16+ (80+), 13–15, 10–12, 7–9, 6 ve altı. */
const ATTRIBUTE_STEPS = [16, 13, 10, 7] as const;

function bandOf(value: number, steps: readonly number[]): RatingBand {
  const i = steps.findIndex((s) => value >= s);
  return (i === -1 ? 1 : 5 - i) as RatingBand;
}

export const abilityBand = (my: number) => bandOf(my, ABILITY_STEPS);
export const attributeBand = (raw: number) => bandOf(raw, ATTRIBUTE_STEPS);

/** Yazı rengi (Tailwind sınıfları kaynakta açıkça yazılı olmalı). */
export const BAND_TEXT: Record<RatingBand, string> = {
  1: "text-rating-1",
  2: "text-rating-2",
  3: "text-rating-3",
  4: "text-rating-4",
  5: "text-rating-5",
};

/** Dolgu (rozet zemini); üstündeki yazı `text-background`. */
export const BAND_BG: Record<RatingBand, string> = {
  1: "bg-rating-1",
  2: "bg-rating-2",
  3: "bg-rating-3",
  4: "bg-rating-4",
  5: "bg-rating-5",
};

/** SVG dolgusu. */
export const BAND_FILL: Record<RatingBand, string> = {
  1: "fill-rating-1",
  2: "fill-rating-2",
  3: "fill-rating-3",
  4: "fill-rating-4",
  5: "fill-rating-5",
};

/** MY'nin yazı rengi. */
export const abilityTone = (my: number) => BAND_TEXT[abilityBand(my)];
