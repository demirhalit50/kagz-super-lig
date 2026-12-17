import { z } from "zod";
import { MoneySchema } from "./auction";
import { IdSchema, IsoDateTimeSchema } from "./common";

/**
 * Sezon sonu ödül töreni (GAME_DESIGN › Sezon sonu ödülleri, Halit kararı 2026-12-01):
 * - Ödüller: Kürdon'dor (sezonun oyuncusu), Puskás (sezonun golü), Yılın genç oyuncusu,
 *   Yılın Çöpü (en kötü transfer).
 * - Her ödülde sistem istatistikten aday seçer, lig üyeleri oylar. Oylama son lig maçından sonra
 *   `awards.votingDays` (varsayılan 3) gün açıktır; her ödülde 1 oy, kapanana kadar
 *   değiştirilebilir; kendi takımının oyuncusuna oy verilemez; oylar kapanana kadar gizlidir.
 *   Kapanınca bütün kazananlar tören sayfasında birlikte açıklanır.
 * - Kürdon'dor, Puskás ve genç oyuncu ödülünün kazananı: %25 ihtimalle PO +3 (en fazla 99) ve
 *   bundan bağımsız %25 ihtimalle GK +0,1 (en fazla üretici tavanı). Sonuç gizli kalır, istemciye
 *   yalnızca kural döner. Yılın Çöpü'nün ödülü yok.
 */

export const AWARD_KINDS = ["kurdondor", "puskas", "youngPlayer", "flop"] as const;
export const AwardKindSchema = z.enum(AWARD_KINDS);
export type AwardKind = z.infer<typeof AwardKindSchema>;
export const AWARD_LABELS: Record<AwardKind, string> = {
  kurdondor: "Kürdon'dor",
  puskas: "Puskás",
  youngPlayer: "Yılın genç oyuncusu",
  flop: "Yılın Çöpü",
};
/** Gelişim şansı veren ödüller (Yılın Çöpü hariç). */
export const BOOSTED_AWARDS: readonly AwardKind[] = ["kurdondor", "puskas", "youngPlayer"];

/** Puskás adayının golü (haftanın golü kazananı). */
export const AwardGoalSchema = z
  .object({
    fixtureId: IdSchema,
    week: z.number().int().min(1),
    t: z.number().min(0),
    minute: z.number().int().min(0),
    /** Eklenen sürenin dakikası ("90+2" → 2); normal sürede yok (haftanın golü adayıyla aynı). */
    added: z.number().int().min(1).optional(),
    difficulty: z.number().int().min(0).max(100),
  })
  .strict();

export const AwardCandidateSchema = z
  .object({
    id: IdSchema,
    playerId: IdSchema,
    playerName: z.string(),
    /** Sezon sonundaki kulübü (aday seçildiği an). */
    clubId: IdSchema,
    age: z.number().int().min(14).max(45),
    /** Sezonda oynadığı lig maçı. */
    matches: z.number().int().min(0),
    /** Lig maç puanı ortalaması (1–10); hiç oynamadıysa null. */
    averageRating: z.number().min(1).max(10).nullable(),
    /** Yalnızca Yılın Çöpü: bu sezon açık artırmada ödenen bedel. */
    transferFee: MoneySchema.nullable(),
    /** Yalnızca Puskás: aday gol. */
    goal: AwardGoalSchema.nullable(),
    /** Oy sayısı: oylama kapanana kadar null. */
    votes: z.number().int().min(0).nullable(),
  })
  .strict();
export type AwardCandidate = z.infer<typeof AwardCandidateSchema>;

export const AwardSchema = z
  .object({
    kind: AwardKindSchema,
    candidates: z.array(AwardCandidateSchema).max(30),
    myVoteId: IdSchema.nullable(),
    /** Açıklanınca kazanan aday; aday yoksa ya da açıklanmadıysa null. */
    winnerId: IdSchema.nullable(),
    totalVotes: z.number().int().min(0).nullable(),
  })
  .strict();
export type Award = z.infer<typeof AwardSchema>;

export const AwardRulesSchema = z
  .object({
    votingDays: z.number().min(0),
    candidates: z.number().int().min(1),
    /** Aday olmak için kulübünün lig maçlarının en az bu kadarında oynamış olmak (0–1). */
    minMatchShare: z.number().min(0).max(1),
    youngMaxAge: z.number().int().min(14),
    potentialChance: z.number().min(0).max(1),
    potentialBoost: z.number().min(0),
    growthChance: z.number().min(0).max(1),
    growthBoost: z.number().min(0),
  })
  .strict();
export type AwardRules = z.infer<typeof AwardRulesSchema>;

export const SEASON_AWARDS_STATUSES = ["notStarted", "voting", "revealed"] as const;
export const SeasonAwardsStatusSchema = z.enum(SEASON_AWARDS_STATUSES);
export type SeasonAwardsStatus = z.infer<typeof SeasonAwardsStatusSchema>;

export const SeasonAwardsSchema = z
  .object({
    season: z.number().int().min(1),
    /** `notStarted`: lig sürüyor (adaylar boş); `voting`: oylama açık; `revealed`: tören. */
    status: SeasonAwardsStatusSchema,
    /** Oylamanın kapanacağı an; oylama başlamadıysa null. */
    closesAt: IsoDateTimeSchema.nullable(),
    /** `notStarted`ta boş; sonra her ödül bir kez, `AWARD_KINDS` sırasıyla. */
    awards: z.array(AwardSchema).max(AWARD_KINDS.length),
    /** Lig şampiyonu ve kupa şampiyonu (belli değilse null). */
    championClubId: IdSchema.nullable(),
    cupWinnerClubId: IdSchema.nullable(),
    rules: AwardRulesSchema,
  })
  .strict();
export type SeasonAwards = z.infer<typeof SeasonAwardsSchema>;

/** Sezon verilmezse içinde bulunulan sezon. */
export const SeasonAwardsQuerySchema = z
  .object({ season: z.coerce.number().int().min(1).optional() })
  .strict();

export const VoteAwardBodySchema = z
  .object({ season: z.number().int().min(1), kind: AwardKindSchema, candidateId: IdSchema })
  .strict();
export type VoteAwardBody = z.infer<typeof VoteAwardBodySchema>;

/** 409 `voting_closed` (başlamadı ya da bitti), 409 `own_club_player`, 404 `not_candidate`. */
export const VOTE_AWARD_ERROR_CODES = [
  "voting_closed",
  "own_club_player",
  "not_candidate",
] as const;
