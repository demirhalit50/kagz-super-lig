import { z } from "zod";
import { IdSchema } from "./common";
import { FixtureStatusSchema, ScoreSchema } from "./match";

/**
 * Lig kupası (GAME_DESIGN › Lig kupası). Ligle paralel, tek maçlık eleme.
 *
 * Kural (Halit kararı, 2026-12-01; sayılar sunucuda `settings` › `cup.*`):
 * - Ligdeki tüm takımlar 1. turdan başlar (12 takımda 6 maç). 6 galip ve en iyi 2 kaybeden
 *   ("şanslı kaybeden") çeyrek finale çıkar; sonra yarı final ve final.
 * - Şanslı kaybeden sırası: penaltılarla elenen önce, sonra az farkla kaybeden, sonra çok gol
 *   atan, sonra ligde daha altta olan.
 * - Kura her tur için doğrulanabilir seed'le çekilir. Ligde daha altta olan takım iç sahada
 *   oynar; final tarafsız sahada (ev sahibi avantajı yok).
 * - Ayrı gün: ligin 4., 9., 14. ve 19. haftasından sonraki Perşembe 21:00.
 * - Beraberlikte 2×15 dakika uzatma, yine eşitse penaltı atışları.
 * - Kupa ateşi: ligde en az 4 sıra aşağıdaki takıma o maçta tüm özelliklere +0,5.
 * - Ödül: tur geçene 0,5 mn, finalde kaybedene 1 mn, şampiyona 2 mn.
 */

export const CUP_ROUNDS = ["firstRound", "quarterFinal", "semiFinal", "final"] as const;
export const CupRoundKeySchema = z.enum(CUP_ROUNDS);
export type CupRoundKey = z.infer<typeof CupRoundKeySchema>;
export const CUP_ROUND_LABELS: Record<CupRoundKey, string> = {
  firstRound: "1. tur",
  quarterFinal: "Çeyrek final",
  semiFinal: "Yarı final",
  final: "Final",
};

export const CUP_DECIDED_BY = ["regular", "extraTime", "penalties"] as const;
export const CupDecidedBySchema = z.enum(CUP_DECIDED_BY);
export type CupDecidedBy = z.infer<typeof CupDecidedBySchema>;

export const CupTieSchema = z
  .object({
    id: IdSchema,
    round: CupRoundKeySchema,
    /** Maç ekranı için (`/matches/:fixtureId`). */
    fixtureId: IdSchema,
    homeClubId: IdSchema,
    awayClubId: IdSchema,
    /** Tarafsız saha (final): ev sahibi avantajı yok. */
    neutral: z.boolean(),
    scheduledAt: z.string(),
    status: FixtureStatusSchema,
    /** Uzatma oynandıysa uzatma sonrası skor. */
    score: ScoreSchema.nullable(),
    decidedBy: CupDecidedBySchema.nullable(),
    penalties: ScoreSchema.nullable(),
    winnerClubId: IdSchema.nullable(),
    /** Kupa ateşi alan takım (ligde en az `underdogGap` sıra aşağıda olan); yoksa null. */
    underdogClubId: IdSchema.nullable(),
  })
  .strict();
export type CupTie = z.infer<typeof CupTieSchema>;

export const CupRoundSchema = z
  .object({
    round: CupRoundKeySchema,
    /** Bu tur, ligin bu haftasından sonraki Perşembe oynanır. */
    afterLeagueRound: z.number().int().min(1),
    scheduledAt: z.string(),
    /** Kura çekildi mi (önceki tur bitince çekilir). */
    drawn: z.boolean(),
    ties: z.array(CupTieSchema),
    /** Yalnızca 1. tur: bir üst tura çıkan en iyi kaybedenler. */
    luckyLoserClubIds: z.array(IdSchema),
  })
  .strict();
export type CupRound = z.infer<typeof CupRoundSchema>;

export const CupRulesSchema = z
  .object({
    underdogGap: z.number().int().min(1),
    underdogBonus: z.number().min(0).max(5),
    luckyLosers: z.number().int().min(0),
    extraTimeMinutes: z.number().int().min(0),
    prizes: z
      .object({
        roundWin: z.number().min(0),
        runnerUp: z.number().min(0),
        winner: z.number().min(0),
      })
      .strict(),
  })
  .strict();
export type CupRules = z.infer<typeof CupRulesSchema>;

export const CupSchema = z
  .object({
    season: z.number().int().min(1),
    rounds: z.array(CupRoundSchema).length(CUP_ROUNDS.length),
    championClubId: IdSchema.nullable(),
    rules: CupRulesSchema,
  })
  .strict();
export type Cup = z.infer<typeof CupSchema>;

export const CupQuerySchema = z
  .object({ season: z.coerce.number().int().min(1).optional() })
  .strict();
