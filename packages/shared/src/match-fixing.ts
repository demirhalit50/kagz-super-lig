import { z } from "zod";
import { IdSchema, IsoDateTimeSchema } from "./common";
import { ScoreSchema } from "./match";
import { PositionSchema } from "./player";

/**
 * Şike tespiti ve cezaları (kullanıcı kararı, 2026-12-08; GAME_DESIGN › Admin paneli ve güven ›
 * Şike tespiti). "Bu maç adil mi?" yalnızca motoru doğrular; burası bilerek kaybetmeyi arar.
 *
 * - **Şüphe puanı (0–100):** Her lig maçı bitince sunucuda, kilitlenen girdiden ve canlı taktik
 *   değişikliklerinden her menajerli kulüp için ayrı hesaplanır. İşaretler (`MatchFixingSignal`)
 *   ve istisnalar (`MatchFixingException`) GAME_DESIGN'daki gibidir; eşik ve ağırlıklar `settings`
 *   › `matchFixing.rules`.
 * - **Kırmızı bülten:** Puan eşiği geçince bütün adminlerin mesaj kutusuna (`topic:
 *   "matchFixing"`) düşer ve telefon bildirimi gider. Şike iddiası da kırmızı bülten olarak gider.
 *   Puanlar ve bülten herkese açılmaz: yalnızca admin uçları döner.
 * - **Kendi maçı:** Admin kendi kulübünün maçında ceza veremez, temiz diyemez ve iddiayı karara
 *   bağlayamaz (403 `own_club_match`); listede `ownClub: true` gelir.
 */

/** Puan işaretleri (GAME_DESIGN sırasıyla). */
export const MATCH_FIXING_SIGNALS = [
  "strength",
  "position",
  "passive",
  /** Canlı maçta zayıflatan oyuncu değişikliği (Halit isteği, 2026-12-14). */
  "liveSubs",
  "ownBet",
  "othersBet",
  "race",
  "trade",
] as const;
export const MatchFixingSignalKindSchema = z.enum(MATCH_FIXING_SIGNALS);
export type MatchFixingSignalKind = z.infer<typeof MatchFixingSignalKindSchema>;

export const MATCH_FIXING_SIGNAL_LABELS: Record<MatchFixingSignalKind, string> = {
  strength: "Kadro gücü düşüşü",
  position: "Mevkisi dışında oynayan",
  passive: "Aşırı pasif taktik",
  liveSubs: "Zayıflatan canlı değişiklik",
  ownBet: "Kendi takımına karşı iddia",
  othersBet: "Başkasının iddiası",
  race: "Rakip yarışta",
  trade: "Dengesiz takas",
};

/** Puanı düşüren istisnalar (kadro gücü ve mevki puanı yarıya iner). */
export const MATCH_FIXING_EXCEPTIONS = ["injuries", "rotation", "youthGoal"] as const;
export const MatchFixingExceptionSchema = z.enum(MATCH_FIXING_EXCEPTIONS);
export type MatchFixingException = z.infer<typeof MatchFixingExceptionSchema>;

export const MATCH_FIXING_EXCEPTION_LABELS: Record<MatchFixingException, string> = {
  injuries: "Çok sakat ya da cezalı oyuncu",
  rotation: "Kupa ya da Salı Turnuvası rotasyonu",
  youthGoal: "Sezon hedefi: gençlere süre",
};

export const MatchFixingSignalSchema = z
  .object({
    kind: MatchFixingSignalKindSchema,
    points: z.number().int().min(0).max(100),
    /** Kısa açıklama (ör. "Güç farkı 7,4", "2 oyuncu mevkisi dışında"). */
    detail: z.string().max(200),
  })
  .strict();
export type MatchFixingSignal = z.infer<typeof MatchFixingSignalSchema>;

/** Vakanın durumu: açık, admin temiz dedi ya da ceza verildi. */
export const MATCH_FIXING_STATUSES = ["open", "cleared", "punished"] as const;
export const MatchFixingStatusSchema = z.enum(MATCH_FIXING_STATUSES);
export type MatchFixingStatus = z.infer<typeof MatchFixingStatusSchema>;

export const MATCH_FIXING_STATUS_LABELS: Record<MatchFixingStatus, string> = {
  open: "Açık",
  cleared: "Temiz",
  punished: "Ceza verildi",
};

/** Bir kulübün maçtaki şüphe puanı. */
export const MatchFixingSuspectSchema = z
  .object({
    clubId: IdSchema,
    clubName: z.string(),
    points: z.number().int().min(0).max(100),
    /** Kırmızı bülten eşiğini geçti mi. */
    flagged: z.boolean(),
    signals: z.array(MatchFixingSignalSchema),
    exceptions: z.array(MatchFixingExceptionSchema),
    status: MatchFixingStatusSchema,
  })
  .strict();
export type MatchFixingSuspect = z.infer<typeof MatchFixingSuspectSchema>;

/** Şüpheli maçlar listesindeki satır: puanı izleme eşiğini geçen ya da iddia edilen maç. */
export const MatchFixingCaseSchema = z
  .object({
    fixtureId: IdSchema,
    season: z.number().int().min(1),
    round: z.number().int().min(1),
    playedAt: IsoDateTimeSchema,
    homeClubId: IdSchema,
    homeName: z.string(),
    awayClubId: IdSchema,
    awayName: z.string(),
    score: ScoreSchema,
    /** İzleme eşiğini geçen kulüpler (puanı yüksekten düşüğe). */
    suspects: z.array(MatchFixingSuspectSchema),
    /** Açık (karara bağlanmamış) iddia sayısı. */
    openClaims: z.number().int().min(0),
    /** Bu maç isteyen adminin kendi kulübünün maçı: karar veremez. */
    ownClub: z.boolean(),
  })
  .strict();
export type MatchFixingCase = z.infer<typeof MatchFixingCaseSchema>;

export const MatchFixingCasesSchema = z
  .object({
    /** Kırmızı bülten ve izleme eşikleri (ekranda açıklama için). */
    threshold: z.number().int().min(0).max(100),
    watch: z.number().int().min(0).max(100),
    cases: z.array(MatchFixingCaseSchema),
  })
  .strict();
export type MatchFixingCases = z.infer<typeof MatchFixingCasesSchema>;

// --- Şike iddiası ---

export const MATCH_FIXING_CLAIM_MIN = 10;
export const MATCH_FIXING_CLAIM_MAX = 300;

export const MATCH_FIXING_CLAIM_STATUSES = ["open", "upheld", "rejected"] as const;
export const MatchFixingClaimStatusSchema = z.enum(MATCH_FIXING_CLAIM_STATUSES);
export type MatchFixingClaimStatus = z.infer<typeof MatchFixingClaimStatusSchema>;

export const MATCH_FIXING_CLAIM_STATUS_LABELS: Record<MatchFixingClaimStatus, string> = {
  open: "İnceleniyor",
  upheld: "Yerinde bulundu",
  rejected: "Yersiz bulundu",
};

export const MatchFixingClaimBodySchema = z
  .object({
    reason: z.string().trim().min(MATCH_FIXING_CLAIM_MIN).max(MATCH_FIXING_CLAIM_MAX),
  })
  .strict();
export type MatchFixingClaimBody = z.infer<typeof MatchFixingClaimBodySchema>;

export const MatchFixingClaimSchema = z
  .object({
    id: IdSchema,
    fixtureId: IdSchema,
    /** "Ev sahibi – Deplasman" (maçın adı). */
    match: z.string(),
    round: z.number().int().min(1),
    /** İddia eden menajerin kulübü (admin ekranında; menajerin kendi listesinde de kendisi). */
    claimantClubName: z.string(),
    reason: z.string(),
    createdAt: IsoDateTimeSchema,
    status: MatchFixingClaimStatusSchema,
    /** Adminin kısa notu (karara bağlandıysa). */
    decisionNote: z.string().nullable(),
  })
  .strict();
export type MatchFixingClaim = z.infer<typeof MatchFixingClaimSchema>;

/** Menajerin bu sezonki iddiaları ve kalan hakkı. */
export const MyMatchFixingClaimsSchema = z
  .object({
    limit: z.number().int().min(0),
    remaining: z.number().int().min(0),
    claims: z.array(MatchFixingClaimSchema),
  })
  .strict();
export type MyMatchFixingClaims = z.infer<typeof MyMatchFixingClaimsSchema>;

export const MATCH_FIXING_NOTE_MAX = 300;

export const DecideMatchFixingClaimBodySchema = z
  .object({
    upheld: z.boolean(),
    note: z.string().trim().min(5).max(MATCH_FIXING_NOTE_MAX),
    /** Kararı ve notu haber akışında duyur (iddia edenin adı yazılmaz; Halit isteği, 2026-12-14). */
    announce: z.boolean().optional(),
  })
  .strict();
export type DecideMatchFixingClaimBody = z.infer<typeof DecideMatchFixingClaimBodySchema>;

// --- Cezalar ---

export const MATCH_FIXING_MAX_POINTS = 30;
export const MATCH_FIXING_MAX_FINE = 20_000_000;
export const MATCH_FIXING_MESSAGE_MAX = 500;

/**
 * Şike cezası: en az bir ceza seçilmeli (400 `no_penalty`). `cancelBets` maç başına bir kez
 * yapılır (409 `bets_already_cancelled`). Kendi kulübünün maçında 403 `own_club_match`;
 * kulüp maçta değilse 400.
 */
export const MatchFixingPenaltyBodySchema = z
  .object({
    clubId: IdSchema,
    reason: z.string().trim().min(5).max(200),
    /** Silinecek puan (0 = yok). */
    points: z.number().int().min(0).max(MATCH_FIXING_MAX_POINTS),
    /** İdari para cezası, € (0 = yok). */
    fine: z.number().int().min(0).max(MATCH_FIXING_MAX_FINE),
    cancelBets: z.boolean(),
    morale: z.boolean(),
    /**
     * Taraftarsız maç cezası: kulübün sonraki iç saha lig maçları (sayısı `matchFixing.closedDoorMatches`)
     * seyircisiz oynanır; bilet geliri yok, ev sahibi avantajı yok. Eski istemci göndermez.
     */
    closedDoors: z.boolean().optional(),
    /** Haber akışında herkese duyuru. */
    announce: z.boolean(),
    /** Duyuruya eklenecek adminin cümlesi (isteğe bağlı). */
    message: z.string().trim().max(MATCH_FIXING_MESSAGE_MAX).optional(),
  })
  .strict();
export type MatchFixingPenaltyBody = z.infer<typeof MatchFixingPenaltyBodySchema>;

export const MatchFixingPenaltySchema = z
  .object({
    id: IdSchema,
    clubId: IdSchema,
    clubName: z.string(),
    points: z.number().int().min(0),
    fine: z.number().int().min(0),
    cancelBets: z.boolean(),
    morale: z.boolean(),
    /** Taraftarsız oynanacak iç saha lig maçı sayısı (0 = ceza yok). */
    closedDoorMatches: z.number().int().min(0),
    announced: z.boolean(),
    reason: z.string(),
    createdAt: IsoDateTimeSchema,
  })
  .strict();
export type MatchFixingPenalty = z.infer<typeof MatchFixingPenaltySchema>;

/** Kupon iptalinin özeti (cezanın yanıtında). */
export const BetCancellationSummarySchema = z
  .object({
    coupons: z.number().int().min(0),
    liveBets: z.number().int().min(0),
    /** Cüzdanlardan geri alınan toplam jeton (iadeler düşülmüş). */
    reclaimed: z.number().int(),
    /** İptalden sonra cüzdanı eksiye düşen kişi sayısı. */
    negativeWallets: z.number().int().min(0),
  })
  .strict();
export type BetCancellationSummary = z.infer<typeof BetCancellationSummarySchema>;

export const MatchFixingPenaltyResultSchema = z
  .object({
    penalty: MatchFixingPenaltySchema,
    bets: BetCancellationSummarySchema.nullable(),
  })
  .strict();
export type MatchFixingPenaltyResult = z.infer<typeof MatchFixingPenaltyResultSchema>;

/** Vakayı temiz say (kulüp için). Kendi kulübünün maçında 403 `own_club_match`. */
export const ClearMatchFixingBodySchema = z
  .object({
    clubId: IdSchema,
    reason: z.string().trim().min(5).max(200),
    /** İnceleme sonucunu haber akışında duyur (Halit isteği, 2026-12-14). */
    announce: z.boolean().optional(),
    /** Duyuruya eklenecek adminin notu (isteğe bağlı). */
    message: z.string().trim().max(MATCH_FIXING_MESSAGE_MAX).optional(),
  })
  .strict();
export type ClearMatchFixingBody = z.infer<typeof ClearMatchFixingBodySchema>;

// --- Detaylı tarama ---

/** Dizilimdeki bir oyuncu: yuva mevkisi ve o yuvadaki gücü (mevki cezası dahil). */
export const MatchFixingLineupEntrySchema = z
  .object({
    playerId: IdSchema,
    name: z.string(),
    position: PositionSchema,
    slotPosition: PositionSchema,
    /** Yuvadaki güç (MY ölçeği, mevki cezası dahil). */
    ability: z.number(),
    condition: z.number().min(0).max(100),
    age: z.number().int(),
  })
  .strict();
export type MatchFixingLineupEntry = z.infer<typeof MatchFixingLineupEntrySchema>;

export const MatchFixingTacticSummarySchema = z
  .object({
    fixtureId: IdSchema,
    round: z.number().int().min(1),
    opponentName: z.string(),
    formation: z.string(),
    mentality: z.number().int().min(1).max(5),
    pressing: z.number().int().min(1).max(5),
  })
  .strict();
export type MatchFixingTacticSummary = z.infer<typeof MatchFixingTacticSummarySchema>;

export const MatchFixingBetSchema = z
  .object({
    userName: z.string(),
    /** Kişinin kulübü (misafirse null). */
    clubName: z.string().nullable(),
    kind: z.enum(["coupon", "live"]),
    /** Seçimin okunur hali (ör. "Maç sonucu: Deplasman", "Skor 0-3"). */
    pick: z.string(),
    /** Kombine kuponda maç sayısı (canlı bahiste 1). */
    selections: z.number().int().min(1),
    stake: z.number().int().min(0),
    status: z.string(),
    payout: z.number().int().nullable(),
    /** Bu takımın kaybına mı oynanmış. */
    against: z.boolean(),
  })
  .strict();
export type MatchFixingBet = z.infer<typeof MatchFixingBetSchema>;

export const MatchFixingTradeSchema = z
  .object({
    at: IsoDateTimeSchema,
    kind: z.enum(["trade", "loan"]),
    proposerName: z.string(),
    receiverName: z.string(),
    proposerValue: z.number().int(),
    receiverValue: z.number().int(),
    money: z.number().int(),
  })
  .strict();
export type MatchFixingTrade = z.infer<typeof MatchFixingTradeSchema>;

const OutcomeShareSchema = z
  .object({
    win: z.number().min(0).max(1),
    draw: z.number().min(0).max(1),
    loss: z.number().min(0).max(1),
  })
  .strict();

/**
 * Karşı-olgu simülasyonu: maç aynı girdiyle hem oynatılan dizilimle hem en iyi dizilimle
 * `runs`'ar farklı tohumla oynatılır. `pending`: maç günü işinde sırada.
 */
export const MatchFixingSimulationSchema = z
  .object({
    status: z.enum(["none", "pending", "done"]),
    runs: z.number().int().min(0),
    clubs: z.array(
      z
        .object({
          clubId: IdSchema,
          played: OutcomeShareSchema,
          best: OutcomeShareSchema,
        })
        .strict(),
    ),
    finishedAt: IsoDateTimeSchema.nullable(),
  })
  .strict();
export type MatchFixingSimulation = z.infer<typeof MatchFixingSimulationSchema>;

export const MatchFixingSuspectDetailSchema = MatchFixingSuspectSchema.extend({
  played: z.array(MatchFixingLineupEntrySchema),
  best: z.array(MatchFixingLineupEntrySchema),
  /** Menajerin bu maçtan önceki son 5 lig maçının taktikleri (yeniden eskiye). */
  recentTactics: z.array(MatchFixingTacticSummarySchema),
  /** Bu maçtaki taktik: kilitte ve canlı değişikliklerden sonraki en pasif hali. */
  tactic: z
    .object({
      formation: z.string(),
      mentality: z.number().int(),
      pressing: z.number().int(),
      minMentality: z.number().int(),
      minPressing: z.number().int(),
      liveChanges: z.number().int().min(0),
    })
    .strict(),
}).strict();
export type MatchFixingSuspectDetail = z.infer<typeof MatchFixingSuspectDetailSchema>;

export const MatchFixingDetailSchema = MatchFixingCaseSchema.omit({ suspects: true })
  .extend({
    /** Menajerli iki kulübün puanı (izleme eşiğinin altındakiler de). */
    suspects: z.array(MatchFixingSuspectDetailSchema),
    bets: z.array(MatchFixingBetSchema),
    trades: z.array(MatchFixingTradeSchema),
    claims: z.array(MatchFixingClaimSchema),
    penalties: z.array(MatchFixingPenaltySchema),
    betsCancelled: z.boolean(),
    simulation: MatchFixingSimulationSchema,
  })
  .strict();
export type MatchFixingDetail = z.infer<typeof MatchFixingDetailSchema>;
