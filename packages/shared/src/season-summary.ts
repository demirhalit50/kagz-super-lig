import { z } from "zod";
import { IdSchema } from "./common";
import { DivisionSchema } from "./divisions";
import { CompetitionSchema } from "./match";
import { ManagerRecordSchema, ManagerRefSchema } from "./manager";
import { SeasonGoalKindSchema, SeasonGoalStatusSchema } from "./season-goal";

/**
 * Sezon özeti kartı (GAME_DESIGN › Sezon özeti kartı): ödül töreni açıklanınca her menajere
 * sezonunu anlatan, paylaşılabilir tek görsel. Veriden hesaplanır; menajer sayfasında sezon sezon
 * durur. Yalnızca herkese açık bilgiler (gizli değer yok). Sayılar menajerin o sezon yönettiği resmi
 * maçlardandır (hükmen bitenler hariç); kulüp, sezonda yönettiği son lig maçının kulübüdür.
 */

/** Kartta adı geçen oyuncu. */
const SummaryPlayerSchema = z.object({ playerId: IdSchema, playerName: z.string() }).strict();

export const SeasonSummaryScorerSchema = SummaryPlayerSchema.extend({
  goals: z.number().int().min(1),
}).strict();

export const SeasonSummaryRatedSchema = SummaryPlayerSchema.extend({
  averageRating: z.number(),
  matches: z.number().int().min(1),
}).strict();

/** Açık artırma alımı: ödenen bedel ve o sezon kulüpte aldığı maç puanı ortalaması. */
export const SeasonSummaryBuySchema = SeasonSummaryRatedSchema.extend({
  fee: z.number().int().min(0),
}).strict();
export type SeasonSummaryBuy = z.infer<typeof SeasonSummaryBuySchema>;

/** En çok puan kaybettiği rakip menajer (lig maçları; maç başına 3 − aldığı puan). */
export const SeasonSummaryNemesisSchema = z
  .object({
    userId: IdSchema,
    name: z.string(),
    pointsLost: z.number().int().min(1),
    played: z.number().int().min(1),
  })
  .strict();

export const SeasonSummaryWinSchema = z
  .object({
    fixtureId: IdSchema,
    competition: CompetitionSchema,
    opponentClubId: IdSchema,
    opponentClubName: z.string(),
    goalsFor: z.number().int().min(0),
    goalsAgainst: z.number().int().min(0),
  })
  .strict();

export const SeasonSummaryGoalSchema = z
  .object({
    kind: SeasonGoalKindSchema,
    status: SeasonGoalStatusSchema,
    reward: z.number().int().nullable(),
  })
  .strict();

export const SeasonSummaryCardSchema = z
  .object({
    season: z.number().int().min(1),
    clubId: IdSchema,
    clubName: z.string(),
    /** İki lig varken kulübün ligi; tek ligde yok. */
    division: DivisionSchema.optional(),
    /** Lig sırası; menajer sezon sonunda kulübü yönetmiyorsa null. */
    position: z.number().int().min(1).nullable(),
    /** Menajerin o sezonki lig maçları. */
    league: ManagerRecordSchema,
    topScorer: SeasonSummaryScorerSchema.nullable(),
    topRated: SeasonSummaryRatedSchema.nullable(),
    bestBuy: SeasonSummaryBuySchema.nullable(),
    worstBuy: SeasonSummaryBuySchema.nullable(),
    nemesis: SeasonSummaryNemesisSchema.nullable(),
    biggestWin: SeasonSummaryWinSchema.nullable(),
    seasonGoal: SeasonSummaryGoalSchema.nullable(),
    /** İddiadaki net jeton (sezon başından sezon sonuna; ödenenler eksi yatırılanlar). */
    bettingNet: z.number().int(),
  })
  .strict();
export type SeasonSummaryCard = z.infer<typeof SeasonSummaryCardSchema>;

/** Menajerin sezon özeti kartları, yeniden eskiye. */
export const SeasonSummariesSchema = z
  .object({ manager: ManagerRefSchema, cards: z.array(SeasonSummaryCardSchema) })
  .strict();
export type SeasonSummaries = z.infer<typeof SeasonSummariesSchema>;
