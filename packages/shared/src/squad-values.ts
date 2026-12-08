import { z } from "zod";
import { IdSchema } from "./common";
import { PositionSchema } from "./player";

/**
 * Oyuncu ve kadro değerleri (kullanıcı isteği, 2026-12-08; GAME_DESIGN › Oyuncu ve kadro
 * değerleri). Oyuncu değeri güncel taban fiyatıdır (MY ve yaştan); kadro değeri kulübün
 * oyuncularının değerleri toplamı (A takım ve PAF ayrı). Hepsi açık değerlerden hesaplanır,
 * herkese açıktır.
 */

/** Kulübün en değerli oyuncusu (A takım ve PAF içinden). */
export const SquadValuePlayerSchema = z
  .object({
    playerId: IdSchema,
    name: z.string(),
    position: PositionSchema,
    /** Oyuncu değeri (€): güncel taban fiyat. */
    value: z.number().int().min(0),
  })
  .strict();
export type SquadValuePlayer = z.infer<typeof SquadValuePlayerSchema>;

export const ClubSquadValueSchema = z
  .object({
    clubId: IdSchema,
    /** Kadro değeri (€): A takım + PAF. */
    totalValue: z.number().int().min(0),
    firstValue: z.number().int().min(0),
    pafValue: z.number().int().min(0),
    firstCount: z.number().int().min(0),
    pafCount: z.number().int().min(0),
    /**
     * İlk 11 ortalama MY (bir ondalık): otomatik dizilimde, mevkisi dışında oynayana uygunluk
     * cezası düşülerek. A takımda 11 oyuncu yoksa null.
     */
    startingElevenAbility: z.number().min(0).max(100).nullable(),
    /** A takımın yaş ortalaması (bir ondalık); A takım boşsa null. */
    averageAge: z.number().min(0).max(45).nullable(),
    topPlayer: SquadValuePlayerSchema.nullable(),
  })
  .strict();
export type ClubSquadValue = z.infer<typeof ClubSquadValueSchema>;

/** Ligdeki bütün kulüpler (iki lig varken ikisi birlikte), `rankSquadValues` sırasıyla. */
export const SquadValuesSchema = z
  .object({
    clubs: z.array(ClubSquadValueSchema),
  })
  .strict();
export type SquadValues = z.infer<typeof SquadValuesSchema>;

/** Bir ondalığa yuvarlar (ilk 11 MY ve yaş ortalaması). */
export const roundToTenth = (value: number) => Math.round(value * 10) / 10;

/**
 * Sıralama: kadro değeri yüksek olan önde; eşitlikte ilk 11 MY'si yüksek olan, sonra kulüp
 * kimliği (kararlı).
 */
export function rankSquadValues(list: readonly ClubSquadValue[]): ClubSquadValue[] {
  return [...list].sort(
    (a, b) =>
      b.totalValue - a.totalValue ||
      (b.startingElevenAbility ?? 0) - (a.startingElevenAbility ?? 0) ||
      a.clubId.localeCompare(b.clubId),
  );
}
