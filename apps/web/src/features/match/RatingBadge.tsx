import type { SeasonRating } from "@kagz/shared";
import { cn } from "@/lib/utils";
import { ratingTone } from "./report";

/** Puan rozetinin renkleri (`ratingTone`): 7+ yeşil, 6–7 nötr, 6 altı kırmızı. */
export const RATING_TONE_CLASS = {
  good: "bg-success/20 text-success",
  ok: "bg-surface-2 text-foreground",
  poor: "bg-danger/20 text-danger",
} as const;

/** Tek bir maç puanı ya da ortalama (bir ondalık). */
export function RatingBadge({
  rating,
  label,
  className,
}: {
  rating: number;
  /** Ekran okuyucu metni; verilmezse yalnızca sayı okunur. */
  label?: string;
  className?: string;
}) {
  return (
    <span
      aria-label={label}
      className={cn(
        "inline-block w-10 rounded py-0.5 text-center text-xs font-bold tabular-nums",
        RATING_TONE_CLASS[ratingTone(rating)],
        className,
      )}
    >
      {rating.toFixed(1)}
    </span>
  );
}

/** Sezon puan ortalaması rozeti; puanı yoksa tire. */
export function SeasonRatingBadge({ rating }: { rating: SeasonRating | undefined }) {
  if (!rating) {
    return (
      <span className="text-muted" aria-label="Bu sezon puan yok">
        –
      </span>
    );
  }
  return (
    <RatingBadge
      rating={rating.average}
      label={`Sezon puanı ${rating.average.toFixed(1)}, ${rating.matches} maç`}
    />
  );
}

/** Oyuncu kartı ve profilde: "Bu sezon puan ortalaması 7,2 · 8 maç" (puanı yoksa hiçbir şey). */
export function SeasonRatingLine({ rating }: { rating: SeasonRating | undefined }) {
  if (!rating) return null;
  return (
    <p className="flex items-center gap-2 text-sm text-muted">
      Bu sezon puan ortalaması <SeasonRatingBadge rating={rating} />
      <span className="tabular-nums">{rating.matches} maç</span>
    </p>
  );
}
