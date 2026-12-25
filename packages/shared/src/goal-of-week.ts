import { z } from "zod";
import { DateOnlySchema } from "./admin";
import { IdSchema, IsoDateTimeSchema } from "./common";
import { CompetitionSchema } from "./match";

/**
 * Haftanın golü (GAME_DESIGN › Haftanın golü, Halit kararı 2026-12-01):
 * - Hafta = İstanbul takvim haftası (Pazartesi–Pazar). O haftanın bütün lig ve kupa maçları
 *   oynanınca, zorluk puanı en yüksek `goalOfWeek.candidates` (varsayılan 5) gol aday olur.
 *   Penaltı golleri ve kendi kalesine goller aday olamaz. Eşit zorlukta önce oynanan gol önce.
 * - Her lig üyesi haftada 1 oy verir; oylama kapanana kadar değiştirebilir. Kendi takımının
 *   golüne oy veremez.
 * - Oylama, sonraki haftanın ilk maçı başlayınca kapanır. Oy sayıları kapanışa kadar gizlidir
 *   (`votes: null`), sonra açıklanır. Eşitlikte zorluk puanı yüksek olan, o da eşitse önce
 *   atılan gol kazanır.
 * - Para ödülü yok: kazanan haberlerde ve oyuncu profilinde görünür, sezon sonu Puskás adayları
 *   bu kazananlardan seçilir.
 */

export const GoalCandidateSchema = z
  .object({
    /** Adayın kimliği (oy için). */
    id: IdSchema,
    fixtureId: IdSchema,
    competition: CompetitionSchema,
    /** Golün maç saati (saniye): tekrar bu ana bağlanır. */
    t: z.number().min(0),
    minute: z.number().int().min(0),
    /** Eklenen sürenin dakikası ("90+2" → 2); normal sürede yok. */
    added: z.number().int().min(1).optional(),
    clubId: IdSchema,
    opponentClubId: IdSchema,
    playerId: IdSchema,
    playerName: z.string(),
    assistName: z.string().nullable(),
    difficulty: z.number().int().min(0).max(100),
    /** Oy sayısı: oylama kapanana kadar null. */
    votes: z.number().int().min(0).nullable(),
  })
  .strict();
export type GoalCandidate = z.infer<typeof GoalCandidateSchema>;

export const GOAL_OF_WEEK_STATUSES = ["open", "closed"] as const;
export const GoalOfWeekStatusSchema = z.enum(GOAL_OF_WEEK_STATUSES);

export const GoalOfWeekSchema = z
  .object({
    season: z.number().int().min(1),
    /** Sezonun kaçıncı maç haftası (1'den). */
    week: z.number().int().min(1),
    /** Haftanın ilk ve son günü (İstanbul). */
    from: DateOnlySchema,
    to: DateOnlySchema,
    status: GoalOfWeekStatusSchema,
    /** Oylamanın kapanacağı an (sonraki haftanın ilk maçı); bilinmiyorsa null. */
    closesAt: IsoDateTimeSchema.nullable(),
    candidates: z.array(GoalCandidateSchema).max(10),
    /** Bu kullanıcının oyu (aday id'si). */
    myVoteId: IdSchema.nullable(),
    /** Kapanınca kazanan aday; açıkken null. */
    winnerId: IdSchema.nullable(),
    /** Toplam oy: kapanana kadar null. */
    totalVotes: z.number().int().min(0).nullable(),
  })
  .strict();
export type GoalOfWeek = z.infer<typeof GoalOfWeekSchema>;

export const GoalOfWeekWinnerSchema = z
  .object({
    season: z.number().int().min(1),
    week: z.number().int().min(1),
    candidate: GoalCandidateSchema,
  })
  .strict();
export type GoalOfWeekWinner = z.infer<typeof GoalOfWeekWinnerSchema>;

/**
 * Haftanın en sert şutu (Burak isteği, 2026-12-24): haftanın lig maçlarındaki isabetli (gol ya da
 * kurtarış) en hızlı şut. Oylama ve ödül yok; hız gösterim değeridir (`shot-speed.ts`).
 */
export const HardestShotSchema = z
  .object({
    season: z.number().int().min(1),
    week: z.number().int().min(1),
    fixtureId: IdSchema,
    /** Şutun sonucunun maç saati (sn): tekrar bu ana bağlanır. */
    t: z.number().min(0),
    minute: z.number().int().min(0),
    added: z.number().int().min(1).optional(),
    clubId: IdSchema,
    opponentClubId: IdSchema,
    playerId: IdSchema,
    playerName: z.string(),
    outcome: z.enum(["goal", "save"]),
    kmh: z.number().int().min(0),
    meters: z.number().int().min(0),
  })
  .strict();
export type HardestShot = z.infer<typeof HardestShotSchema>;

/**
 * `current`: maçları bitmiş en son hafta (açık ya da yeni kapanmış); henüz hiç yoksa null.
 * `winners`: bu sezonun kapanmış haftalarının kazananları, en yeniden eskiye.
 */
export const GoalOfWeekOverviewSchema = z
  .object({
    current: GoalOfWeekSchema.nullable(),
    winners: z.array(GoalOfWeekWinnerSchema),
    /** `current` haftasının en sert şutu; ölçülebilen isabetli şut yoksa null. */
    hardestShot: HardestShotSchema.nullable().optional(),
  })
  .strict();
export type GoalOfWeekOverview = z.infer<typeof GoalOfWeekOverviewSchema>;

export const VoteGoalOfWeekBodySchema = z
  .object({
    season: z.number().int().min(1),
    week: z.number().int().min(1),
    candidateId: IdSchema,
  })
  .strict();
export type VoteGoalOfWeekBody = z.infer<typeof VoteGoalOfWeekBodySchema>;

/** 409 `voting_closed`, 409 `own_club_goal`, 404 `not_candidate` (aday ya da hafta yok). */
export const VOTE_GOAL_OF_WEEK_ERROR_CODES = [
  "voting_closed",
  "own_club_goal",
  "not_candidate",
] as const;
