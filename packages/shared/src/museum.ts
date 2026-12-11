import { z } from "zod";
import { AwardKindSchema } from "./awards";
import { IdSchema } from "./common";
import { DivisionSchema } from "./divisions";

/**
 * Kulüp müzesi (GAME_DESIGN › Kulüp müzesi, Halit kararı 2026-12-01). Bütün lig üyeleri her
 * kulübün müzesine bakabilir. Gizli değer (PO, GK, yaşlanma) yoktur.
 * - **Kupa dolabı:** lig (iki lig oynanan sezonda Süper Lig ya da 1. Lig; Halit kararı
 *   2026-12-03) ve kupa şampiyonlukları, kulüp oyuncularının sezon ödülleri (Yılın Çöpü
 *   dahil: utanç köşesi) ve haftanın golleri.
 * - **Efsaneler:** istatistikten otomatik: kulüpte en çok maç oynayan ve en çok gol atan
 *   `museum.legendCount` (5) oyuncu ile Kürdon'dor / Puskás / genç oyuncu ödülü kazananlar.
 *   Satılan ya da emekli olan oyuncu efsane olarak kalır.
 * - **Rekorlar:** en büyük galibiyet, bir sezonda en çok gol, en pahalı transfer.
 */

export const TROPHY_KINDS = ["league", "cup", "award", "goalOfWeek"] as const;
export const TrophyKindSchema = z.enum(TROPHY_KINDS);
export type TrophyKind = z.infer<typeof TrophyKindSchema>;

const GoalRefSchema = z.object({ fixtureId: IdSchema, t: z.number().min(0) }).strict();

export const TrophySchema = z
  .object({
    kind: TrophyKindSchema,
    season: z.number().int().min(1),
    /** Ödülse türü (Yılın Çöpü dahil). */
    award: AwardKindSchema.nullable(),
    /** Haftanın golüyse hafta. */
    week: z.number().int().min(1).nullable(),
    /** Oyuncu ödülü ve haftanın golünde oyuncu; şampiyonlukta null. */
    playerId: IdSchema.nullable(),
    playerName: z.string().nullable(),
    /** Haftanın golü ve Puskás'ta golün tekrarı. */
    goal: GoalRefSchema.nullable(),
    /**
     * Yalnızca iki lig oynanan sezonun lig şampiyonluğunda: hangi lig (1. Lig şampiyonluğu da kupa
     * sayılır; Halit kararı, 2026-12-03). Tek ligde ve diğer kupalarda alan yok.
     */
    division: DivisionSchema.optional(),
  })
  .strict();
export type Trophy = z.infer<typeof TrophySchema>;

export const LegendSchema = z
  .object({
    playerId: IdSchema,
    /** Oyuncu kulüpten ayrılsa da adı ve mevkii kalır. */
    playerName: z.string(),
    position: z.string(),
    matches: z.number().int().min(0),
    goals: z.number().int().min(0),
    /** Kulüpte oynadığı sezon sayısı. */
    seasons: z.number().int().min(0),
    /** Kulüpteyken kazandığı sezon ödülleri (Yılın Çöpü hariç). */
    awards: z.array(AwardKindSchema),
    /** Hâlâ kulüpte mi (satıldı ya da emekli olduysa false). */
    atClub: z.boolean(),
  })
  .strict();
export type Legend = z.infer<typeof LegendSchema>;

export const ClubRecordsSchema = z
  .object({
    biggestWin: z
      .object({
        fixtureId: IdSchema,
        season: z.number().int().min(1),
        opponentClubId: IdSchema,
        goalsFor: z.number().int().min(0),
        goalsAgainst: z.number().int().min(0),
      })
      .strict()
      .nullable(),
    mostGoalsInSeason: z
      .object({
        playerId: IdSchema,
        playerName: z.string(),
        season: z.number().int().min(1),
        goals: z.number().int().min(1),
      })
      .strict()
      .nullable(),
    mostExpensiveTransfer: z
      .object({
        playerId: IdSchema,
        playerName: z.string(),
        season: z.number().int().min(1),
        fee: z.number().int().min(0),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type ClubRecords = z.infer<typeof ClubRecordsSchema>;

export const ClubMuseumSchema = z
  .object({
    clubId: IdSchema,
    /** Yeniden eskiye. */
    trophies: z.array(TrophySchema),
    /** Maç sayısına göre azalan. */
    legends: z.array(LegendSchema),
    records: ClubRecordsSchema,
    /**
     * Salı Turnuvası şampiyonluk sayısı (GAME_DESIGN › Salı Turnuvası; müze sayacı). İsteğe bağlı
     * (geriye uyumlu). Turnuva maçları müzenin başka hiçbir kaydına girmez.
     */
    tournamentTitles: z.number().int().min(0).optional(),
    /**
     * Kulübün oyuncularının haftanın 11'ine seçilme sayısı (bütün sezonlar; GAME_DESIGN ›
     * Haftanın 11'i). İsteğe bağlı (geriye uyumlu).
     */
    teamOfWeekPicks: z.number().int().min(0).optional(),
    rules: z.object({ legendCount: z.number().int().min(1) }).strict(),
  })
  .strict();
export type ClubMuseum = z.infer<typeof ClubMuseumSchema>;
