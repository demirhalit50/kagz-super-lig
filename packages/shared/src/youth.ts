import { z } from "zod";
import { IdSchema, IsoDateTimeSchema } from "./common";
import { PlayerPublicSchema } from "./player";
import { StandingRowSchema } from "./standings";

/**
 * PAF takım (GAME_DESIGN > PAF takım ve altyapı). 21 yaş ve altı, en fazla 15 kişi. PAF ligi A
 * takımla aynı gün oynar; kullanıcı taktik kurmaz, yalnızca ilk 11'i ve yedekleri seçer.
 *
 * Halit kararları (2026-12-01):
 * - "Haftada bir değişiklik" **oyuncu başına**: A takıma alınan ya da PAF'a gönderilen oyuncu o
 *   hafta yeniden yer değiştiremez; aynı hafta başka oyuncular taşınabilir.
 * - Sezon sonunda 21'i geçecek genç için karar (A takım / havuz / serbest) sezon boyunca önceden
 *   seçilebilir. Seçilmezse A takımda yer varsa oraya alınır, yoksa havuza konur.
 * - PAF kadroları ve PAF ligi herkese açık; maç kadrosu ve kararları yalnızca kulübün sahibi görür.
 * - Maç kadrosu 11 + en fazla 7 yedek. Seçilmezse (`lineup: null`) sunucu en iyileri seçer.
 */

export const YOUTH_SQUAD_MAX = 15;
export const YOUTH_MAX_AGE = 21;
export const YOUTH_STARTERS = 11;
export const YOUTH_BENCH_MAX = 7;

export const AGE_OUT_DECISIONS = ["promote", "pool", "release"] as const;
export const AgeOutDecisionSchema = z.enum(AGE_OUT_DECISIONS);
export type AgeOutDecision = z.infer<typeof AgeOutDecisionSchema>;
export const AGE_OUT_DECISION_LABELS: Record<AgeOutDecision, string> = {
  promote: "A takıma al",
  pool: "Havuza koy",
  release: "Serbest bırak",
};

export const YouthPlayerSchema = z
  .object({
    player: PlayerPublicSchema,
    /** Bu sezon altyapıdan gelen genç. */
    isNew: z.boolean(),
    /** Sezon sonunda 21'i geçecek; karar gerekir. */
    agesOut: z.boolean(),
    /** Bu hafta A takımla PAF arasında taşındı; hafta bitene kadar yeniden taşınamaz. */
    movedThisWeek: z.boolean(),
    /**
     * Dolgu genç (GAME_DESIGN › PAF takım ve altyapı › Dolgu genç): kadroyu tamamlamak için geldi,
     * avcının bulduğu genç değil. 21 yaşını geçmeden lige satılamaz, bırakılınca ligden ayrılır;
     * avcının yeni gençlerine yer gerekirse en zayıf dolgular ayrılır.
     */
    isFiller: z.boolean(),
    /**
     * Avcının haftalık önerisinden alındı ve 21 yaşını geçmedi (GAME_DESIGN › PAF takım ve altyapı ›
     * Haftalık geliş): lige satılamaz, bırakılınca havuza düşmez, ligden ayrılır.
     */
    isWeekly: z.boolean(),
  })
  .strict();
export type YouthPlayer = z.infer<typeof YouthPlayerSchema>;

export const YouthLineupSchema = z
  .object({
    starters: z.array(IdSchema).length(YOUTH_STARTERS),
    bench: z.array(IdSchema).max(YOUTH_BENCH_MAX),
  })
  .strict()
  .refine((l) => new Set([...l.starters, ...l.bench]).size === l.starters.length + l.bench.length, {
    message: "Bir oyuncu iki kez seçilemez",
  });
export type YouthLineup = z.infer<typeof YouthLineupSchema>;

export const YouthSquadSchema = z
  .object({
    clubId: IdSchema,
    season: z.number().int().min(1),
    players: z.array(YouthPlayerSchema),
    /** Yalnızca kulübün sahibine; başkasına ve otomatik seçimde null. */
    lineup: YouthLineupSchema.nullable(),
    /** Yalnızca kulübün sahibine (başkasına null): 21'i geçecek oyunculara verilen kararlar. */
    decisions: z.record(IdSchema, AgeOutDecisionSchema).nullable(),
  })
  .strict();
export type YouthSquad = z.infer<typeof YouthSquadSchema>;

/** `null`: otomatik seçime dön. */
export const SaveYouthLineupBodySchema = z
  .object({ lineup: YouthLineupSchema.nullable() })
  .strict();

export const MoveSquadBodySchema = z.object({ to: z.enum(["first", "youth"]) }).strict();

/** Taşıma hataları (409). */
export const MOVE_SQUAD_ERROR_CODES = [
  "youth_full",
  "first_squad_full",
  "too_old",
  "moved_this_week",
  "already_there",
  /** Kiralık oynayan oyuncu PAF'a gönderilemez (GAME_DESIGN › Kiralık oyuncu). */
  "player_on_loan",
] as const;

/**
 * Avcının genç önerileri (GAME_DESIGN › PAF takım ve altyapı › Haftalık geliş; Halit kararı,
 * 2026-12-24). Her oyun haftasında avcısı olan kulübe yeni gençler önerilir; menajer istediği kadarını
 * alır, almadıkları liste yenilenince düşer. Sezonluk toplu gelişte kadroya sığmayan gençler de
 * buraya düşer. Liste yalnızca kulübün sahibine görünür (403); potansiyel yalnızca aralıktır.
 */
export const YouthProspectSchema = z
  .object({
    /** Henüz kulüpsüz (`clubId: null`); alınırsa oyuncunun id'si değişmez. */
    player: PlayerPublicSchema,
    /** Sezonluk gelişte kadroya sığmayan genç (haftalık öneri değil; satış kilidi yok). */
    fromSeasonIntake: z.boolean(),
  })
  .strict();
export type YouthProspect = z.infer<typeof YouthProspectSchema>;

export const YouthProspectsSchema = z
  .object({
    clubId: IdSchema,
    prospects: z.array(YouthProspectSchema),
    /** Kulübün avcısı var mı (yoksa haftalık öneri gelmez, yalnızca kadro dolar). */
    hasScout: z.boolean(),
    /** Listenin bir sonraki yenilenme zamanı (haftanın son maçından sonra). */
    refreshesAt: IsoDateTimeSchema,
  })
  .strict();
export type YouthProspects = z.infer<typeof YouthProspectsSchema>;

/**
 * Öneriyi al. PAF doluysa (15) yerine gidecek PAF oyuncusu `releasePlayerId` ile seçilir ve serbest
 * bırakma kuralıyla ayrılır (`releasePlayer` hataları geçerlidir); yer varsa kimse bırakılmaz.
 */
export const AcceptYouthProspectBodySchema = z
  .object({ releasePlayerId: IdSchema.nullable() })
  .strict();

/** 409: kadro dolu ve bırakılacak oyuncu seçilmedi. (404 `prospect_not_found`: öneri düştü.) */
export const ACCEPT_PROSPECT_ERROR_CODES = ["youth_full"] as const;

/** `null`: kararı geri al. 409 `not_aging_out`. */
export const SaveAgeOutDecisionBodySchema = z
  .object({ decision: AgeOutDecisionSchema.nullable() })
  .strict();

export const YouthScorerSchema = z
  .object({
    playerId: IdSchema,
    name: z.string().min(1),
    clubId: IdSchema,
    minute: z.number().int().min(1).max(120),
  })
  .strict();

export const YouthResultSchema = z
  .object({
    homeClubId: IdSchema,
    awayClubId: IdSchema,
    score: z.object({ home: z.number().int().min(0), away: z.number().int().min(0) }).strict(),
    scorers: z.array(YouthScorerSchema),
  })
  .strict();
export type YouthResult = z.infer<typeof YouthResultSchema>;

export const YouthLeagueSchema = z
  .object({
    season: z.number().int().min(1),
    rows: z.array(StandingRowSchema),
    /** Son oynanan hafta; hiç oynanmadıysa null. */
    lastRound: z
      .object({ round: z.number().int().min(1), results: z.array(YouthResultSchema) })
      .strict()
      .nullable(),
  })
  .strict();
export type YouthLeague = z.infer<typeof YouthLeagueSchema>;
