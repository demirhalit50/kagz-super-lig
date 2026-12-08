import { z } from "zod";
import { IdSchema, IsoDateTimeSchema } from "./common";
import { CUP_ROUNDS, CupRoundKeySchema } from "./cup";
import { DivisionSchema } from "./divisions";

/**
 * Sezon hedefi (GAME_DESIGN › Sezon hedefi; kullanıcı isteği, 2026-12-07). Her menajer sezon
 * başında kendine bir hedef seçer; tutturana jeton ve menajer sayfasında kalıcı rozet. Hedefler ve
 * ilerleme bütün lig üyelerine açıktır; gizli değer yoktur. Sayılar sunucuda `settings` ›
 * `seasonGoal.*`.
 * - **Seçim:** sezon başlatıldıktan sonra, sezonun ilk lig maçı başlayana kadar. Bu süre içinde
 *   seçim değiştirilebilir; ilk maç başlayınca kilitlenir. Seçmeyenin hedefi olmaz.
 * - **Hedef menajerindir:** sezon biterken kulübü hâlâ hedefi seçen menajer yönetiyorsa
 *   değerlendirilir; kulüp el değiştirdiyse ya da sezon iptal edildiyse hedef düşer (`void`).
 * - **Değerlendirme** sezon kapanırken bir kez yapılır; o ana kadar durum `active`'tir (`met` o
 *   anki gidişi söyler).
 */

export const SEASON_GOAL_KINDS = ["topThird", "cup", "youth"] as const;
export const SeasonGoalKindSchema = z.enum(SEASON_GOAL_KINDS);
export type SeasonGoalKind = z.infer<typeof SeasonGoalKindSchema>;

export const SEASON_GOAL_LABELS: Record<SeasonGoalKind, string> = {
  topThird: "Üst sıra",
  cup: "Kupa",
  youth: "Gençlik",
};

/**
 * `active`: sezon sürüyor. `achieved` / `failed`: sezon sonunda değerlendirildi. `void`: hedef
 * düştü (kulüp el değiştirdi ya da sezon iptal edildi); ödül ve rozet yok, haber olmaz.
 */
export const SEASON_GOAL_STATUSES = ["active", "achieved", "failed", "void"] as const;
export const SeasonGoalStatusSchema = z.enum(SEASON_GOAL_STATUSES);
export type SeasonGoalStatus = z.infer<typeof SeasonGoalStatusSchema>;

/**
 * Üst sıra hedefinin sınırı: kulübün kendi ligindeki kulüp sayısının ilk üçte biri, aşağı
 * yuvarlanır, en az 1 (12 kulüpte ilk 4, 10 kulüpte ilk 3).
 */
export const topThirdCutoff = (clubs: number): number => Math.max(1, Math.floor(clubs / 3));

const Count = z.number().int().min(0);

/** Hedefin ölçüsü ve o anki değeri (biten sezonda: sezon sonundaki değer). */
export const SeasonGoalProgressSchema = z.discriminatedUnion("kind", [
  /** Üst sıra: kulübün kendi ligindeki sırası `target` ya da daha iyiyse tutar. */
  z
    .object({
      kind: z.literal("topThird"),
      /** Kendi ligindeki sırası. */
      position: z.number().int().min(1),
      target: z.number().int().min(1),
      /** Ligindeki kulüp sayısı. */
      clubs: z.number().int().min(1),
      /** Yalnızca iki lig oynanan sezonda. */
      division: DivisionSchema.optional(),
    })
    .strict(),
  /** Kupa: kulüp `target` turuna (yarı final) çıktıysa tutar. */
  z
    .object({
      kind: z.literal("cup"),
      /** Kulübün çıktığı en ileri tur; henüz kurası çekilmediyse null. */
      round: CupRoundKeySchema.nullable(),
      target: CupRoundKeySchema,
      /** Kupadan elendi (hedefe varmadan elendiyse hedef artık tutmaz). */
      eliminated: z.boolean(),
    })
    .strict(),
  /** Gençlik: genç oyuncuların lig maçlarında oynadığı toplam dakika `target`'a ulaştıysa tutar. */
  z
    .object({
      kind: z.literal("youth"),
      minutes: Count,
      target: z.number().int().min(1),
      /** Sayılan en büyük yaş (bu yaş dahil). */
      maxAge: z.number().int().min(1),
    })
    .strict(),
]);
export type SeasonGoalProgress = z.infer<typeof SeasonGoalProgressSchema>;

/** İlerlemeye göre hedef şu an tutuyor mu (sunucu ve web aynı hesabı kullanır). */
export function seasonGoalMet(progress: SeasonGoalProgress): boolean {
  switch (progress.kind) {
    case "topThird":
      return progress.position <= progress.target;
    case "youth":
      return progress.minutes >= progress.target;
    case "cup":
      return (
        progress.round !== null &&
        CUP_ROUNDS.indexOf(progress.round) >= CUP_ROUNDS.indexOf(progress.target)
      );
  }
}

export const SeasonGoalSchema = z
  .object({
    id: IdSchema,
    season: z.number().int().min(1),
    clubId: IdSchema,
    /** Hedefi seçen menajer (hedef onundur). */
    manager: z.object({ userId: IdSchema, name: z.string() }).strict(),
    kind: SeasonGoalKindSchema,
    status: SeasonGoalStatusSchema,
    /** Şu an tutuyor mu; değerlendirilmiş hedefte sezon sonundaki sonuç. */
    met: z.boolean(),
    progress: SeasonGoalProgressSchema,
    /** Ödenen jeton; yalnızca `achieved`. */
    reward: Count.nullable(),
    pickedAt: IsoDateTimeSchema,
  })
  .strict();
export type SeasonGoal = z.infer<typeof SeasonGoalSchema>;

export const SeasonGoalsSchema = z
  .object({
    season: z.number().int().min(1),
    /** Seçim açık mı: sezon başladı ve ilk lig maçı henüz başlamadı. */
    selectionOpen: z.boolean(),
    /** Sezonun ilk lig maçının saati (seçim o an kapanır); lig fikstürü yoksa null. */
    selectionClosesAt: IsoDateTimeSchema.nullable(),
    /** Tutan hedefin jeton ödülü. */
    reward: Count,
    /** Sezonda seçilen bütün hedefler (kulüp adına göre sıralı değil: kulüp sırası web'de). */
    goals: z.array(SeasonGoalSchema),
    /**
     * Soran menajerin kulübü için seçilebilecek hedefler, hedef değerleri ve o anki durumlarıyla
     * (`kind` başına bir satır; o sezon seçilemeyen hedef listede olmaz). Kulübü yoksa ya da
     * kulübü bu sezonun liginde oynamıyorsa null.
     */
    options: z.array(SeasonGoalProgressSchema).nullable(),
  })
  .strict();
export type SeasonGoals = z.infer<typeof SeasonGoalsSchema>;

export const SeasonGoalsQuerySchema = z
  .object({ season: z.coerce.number().int().min(1).optional() })
  .strict();

export const SetSeasonGoalBodySchema = z.object({ kind: SeasonGoalKindSchema }).strict();
export type SetSeasonGoalBody = z.infer<typeof SetSeasonGoalBodySchema>;

/**
 * 409 hata kodları: `selection_closed` (sezon başlamadı, bitti ya da ilk lig maçı başladı),
 * `club_not_in_season` (kulüp bu sezonun liginde oynamıyor), `goal_unavailable` (o sezon seçilemeyen
 * hedef: kupada yarı final turu yok).
 */
export const SEASON_GOAL_ERROR_CODES = [
  "selection_closed",
  "club_not_in_season",
  "goal_unavailable",
] as const;
export type SeasonGoalErrorCode = (typeof SEASON_GOAL_ERROR_CODES)[number];

export const SEASON_GOAL_ERROR_MESSAGES: Record<SeasonGoalErrorCode, string> = {
  selection_closed: "Hedef seçimi kapalı: sezonun ilk lig maçı başlayana kadar seçilir.",
  club_not_in_season: "Kulübün bu sezonun liginde oynamıyor.",
  goal_unavailable: "Bu hedef bu sezon seçilemiyor.",
};

/** Menajer sayfasındaki rozet: tutan sezon hedefi. */
export const ManagerSeasonGoalSchema = z
  .object({
    season: z.number().int().min(1),
    kind: SeasonGoalKindSchema,
    clubId: IdSchema,
  })
  .strict();
export type ManagerSeasonGoal = z.infer<typeof ManagerSeasonGoalSchema>;
