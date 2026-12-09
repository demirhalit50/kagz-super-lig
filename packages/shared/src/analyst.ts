import { z } from "zod";
import { MoneySchema } from "./auction";
import { CoachCandidateSchema, COACH_CONTRACT_SEASONS_MAX, ClubCoachSchema } from "./coach";
import { IdSchema, IsoDateTimeSchema } from "./common";
import { FormationSchema, RoleSchema, TeamInstructionsSchema } from "./tactic";

/**
 * Analist (Halit kararı, 2026-12-06; GAME_DESIGN › Analist). Antrenör gibi kiralanan ikinci
 * personel; maçları analiz eder. 3 özellik (1–20), 1 güçlü ve 1 zayıf yön. Kiralama antrenörle
 * aynı: haftalık, kulübe özel aday listesi, maaş + imza ücreti, 1–3 sezon, kovma kalan maaşın
 * yarısı, haftada en fazla bir imza. Adı, yaşı ve özellikleri herkese açık; sözleşme, aday listesi
 * ve raporlar yalnızca kulübün sahibine (403 başkası).
 *
 * Analisti olmayan kulüp: maç sonu ve rakip raporu `null`, rakibin gizli bilgileri görünmez.
 * Herkese açık rakip analizi (son 3 maçın girdileri, `getOpponentAnalysis`) analistten bağımsız
 * olarak kalır; analist bunun üstüne yorum ekler.
 */

export const ANALYST_ATTRIBUTES = ["matchReading", "opponentScouting", "observation"] as const;
export const AnalystAttributeKeySchema = z.enum(ANALYST_ATTRIBUTES);
export type AnalystAttributeKey = z.infer<typeof AnalystAttributeKeySchema>;

export const ANALYST_ATTRIBUTE_LABELS: Record<AnalystAttributeKey, string> = {
  matchReading: "Maç okuma",
  opponentScouting: "Rakip analizi",
  observation: "Gözlem",
};

export const ANALYST_ATTRIBUTE_EFFECTS: Record<AnalystAttributeKey, string> = {
  matchReading: "Maç sonu raporunun derinliği",
  opponentScouting: "Rakip raporunun derinliği ve karşı taktiğin maça etkisi",
  observation: "Rakibin gizli rollerinden ve talimatlarından ne kadarının göründüğü",
};

const RatingSchema = z.number().int().min(1).max(20);
export const AnalystAttributesSchema = z
  .object({
    matchReading: RatingSchema,
    opponentScouting: RatingSchema,
    observation: RatingSchema,
  })
  .strict();
export type AnalystAttributes = z.infer<typeof AnalystAttributesSchema>;

/** Herkese açık analist bilgisi. */
export const AnalystPublicSchema = z
  .object({
    id: IdSchema,
    clubId: IdSchema.nullable(),
    firstName: z.string().min(1),
    lastName: z.string().min(1),
    age: z.number().int().min(25).max(80),
    attributes: AnalystAttributesSchema,
  })
  .strict();
export type AnalystPublic = z.infer<typeof AnalystPublicSchema>;

/** En yüksek özellik güçlü, en düşük zayıf yön (eşitlikte tablo sırası). */
export function analystProfile(a: AnalystAttributes): {
  strength: AnalystAttributeKey;
  weakness: AnalystAttributeKey;
} {
  const sorted = [...ANALYST_ATTRIBUTES].sort((x, y) => a[y] - a[x]);
  return { strength: sorted[0]!, weakness: sorted[sorted.length - 1]! };
}

/**
 * Rapor derinliği (1–3): özelliğe göre. Eşikler: GAME_DESIGN › Analist (Hamıbıra onayı,
 * 2026-12-09); sunucu `settings` › `analyst.reportLevels`'ten okur, bu yalnızca varsayılan ve mock
 * içindir.
 */
export const ANALYST_REPORT_LEVEL_FROM = [1, 8, 15] as const;
export function analystReportLevel(rating: number): 1 | 2 | 3 {
  return rating >= ANALYST_REPORT_LEVEL_FROM[2]
    ? 3
    : rating >= ANALYST_REPORT_LEVEL_FROM[1]
      ? 2
      : 1;
}

/** Kulübün analisti ve sözleşmesi (yalnızca sahibine). Analist yoksa `analyst: null`. */
export const ClubAnalystSchema = z
  .object({
    clubId: IdSchema,
    analyst: AnalystPublicSchema.nullable(),
    contract: ClubCoachSchema.shape.contract,
  })
  .strict();
export type ClubAnalyst = z.infer<typeof ClubAnalystSchema>;

export const AnalystCandidateSchema = CoachCandidateSchema.omit({ coach: true })
  .extend({ analyst: AnalystPublicSchema })
  .strict();
export type AnalystCandidate = z.infer<typeof AnalystCandidateSchema>;

/** Haftalık analist aday listesi (antrenör listesinden ayrı; aynı yenilenme kuralı). */
export const AnalystShortlistSchema = z
  .object({
    clubId: IdSchema,
    candidates: z.array(AnalystCandidateSchema),
    refreshesAt: IsoDateTimeSchema,
    /** Bu hafta analist imzalandı mı (haftada en fazla bir). */
    signedThisWeek: z.boolean(),
    /** İmzalanırsa mevcut analistin tazminatı; analist yoksa null. */
    replaceCost: MoneySchema.nullable(),
    available: MoneySchema,
    serverTime: IsoDateTimeSchema,
  })
  .strict();
export type AnalystShortlist = z.infer<typeof AnalystShortlistSchema>;

export const ANALYST_CONTRACT_SEASONS_MAX = COACH_CONTRACT_SEASONS_MAX;
export const SignAnalystBodySchema = z
  .object({ contractSeasons: z.number().int().min(1).max(ANALYST_CONTRACT_SEASONS_MAX) })
  .strict();
export type SignAnalystBody = z.infer<typeof SignAnalystBodySchema>;

/** İmza hataları (409); 404 `candidate_not_found`. */
export const SIGN_ANALYST_ERROR_CODES = [
  "already_signed_this_week",
  "insufficient_funds",
  "wage_cap_exceeded",
] as const;
/** Kovma hataları (409). */
export const FIRE_ANALYST_ERROR_CODES = ["no_analyst", "insufficient_funds"] as const;

/** Gözlem eşikleriyle açılan takım talimatlarının sırası (ilk eşikte ilki). */
export const TEAM_INSTRUCTION_REVEAL_ORDER = [
  "mentality",
  "pressing",
  "defensiveLine",
  "tempo",
  "width",
  "passingStyle",
] as const;

/** Sahanın kanadı, kulübün kendi hücum yönüne göre. */
export const FLANKS = ["left", "center", "right"] as const;
export const FlankSchema = z.enum(FLANKS);
export type Flank = z.infer<typeof FlankSchema>;
export const FLANK_LABELS: Record<Flank, string> = {
  left: "sol kanat",
  center: "merkez",
  right: "sağ kanat",
};

const RatedPlayerSchema = z
  .object({ playerId: IdSchema, name: z.string(), rating: z.number().min(0).max(10) })
  .strict();

/**
 * Maç sonu raporu (maç kesinleşince; yalnızca sahibine). Derinlik analistin Maç okumasına göre:
 * 1: özet, en iyi ve en kötü oyuncu; 2: + gol bölgeleri, yorulanlar, sakatlık ve kartlar;
 * 3: + işe yarayan / yaramayan ve sıradaki maç için öneri. Seviyenin altında kalan alanlar null.
 */
export const AnalystMatchReportSchema = z
  .object({
    fixtureId: IdSchema,
    clubId: IdSchema,
    analystId: IdSchema,
    level: z.number().int().min(1).max(3),
    /** Bir iki cümlelik özet (sunucu Türkçe üretir). */
    summary: z.string(),
    best: RatedPlayerSchema.nullable(),
    worst: RatedPlayerSchema.nullable(),
    goalsFor: z.array(FlankSchema).nullable(),
    goalsAgainst: z.array(FlankSchema).nullable(),
    /** Maçı %60 altında bitirenler. */
    tired: z
      .array(z.object({ playerId: IdSchema, name: z.string(), condition: z.number() }).strict())
      .nullable(),
    incidents: z.array(z.string()).nullable(),
    worked: z.array(z.string()).nullable(),
    didntWork: z.array(z.string()).nullable(),
    suggestion: z.string().nullable(),
  })
  .strict();
export type AnalystMatchReport = z.infer<typeof AnalystMatchReportSchema>;

/**
 * Gözlem eşiklerine göre rakibin taktiğinden açılan gizli bilgiler: takım talimatlarından bir kısmı
 * (`TEAM_INSTRUCTION_REVEAL_ORDER` sırasıyla) ve bazı oyuncuların rolü. `hiddenLeft` görünmeyen
 * bilgi sayısıdır (ekranda "N bilgi daha gizli"). Rakip raporu ve maç içi danışman kullanır.
 */
export const RevealedTacticSchema = z
  .object({
    instructions: TeamInstructionsSchema.partial(),
    roles: z.array(z.object({ playerId: IdSchema, role: RoleSchema }).strict()),
    hiddenLeft: z.number().int().min(0),
  })
  .strict();
export type RevealedTactic = z.infer<typeof RevealedTacticSchema>;

/**
 * Rakip raporu (sıradaki maç; yalnızca sahibine). Derinlik Rakip analizine göre: 1: en sık
 * dizilim ve en tehlikeli oyuncu; 2: + en çok gol yediği bölge; 3: + karşı taktik önerisi.
 * `revealed`: Gözlem eşiklerine göre rakibin o an kayıtlı (maça kadar değişebilir) gizli
 * bilgileri: takım talimatlarından bir kısmı ve bazı oyuncuların rolü. `hiddenLeft` görünmeyen
 * bilgi sayısıdır (ekranda "N bilgi daha gizli").
 */
export const AnalystOpponentReportSchema = z
  .object({
    fixtureId: IdSchema,
    opponentClubId: IdSchema,
    analystId: IdSchema,
    level: z.number().int().min(1).max(3),
    formation: FormationSchema.nullable(),
    /** En tehlikeli oyuncu; `rating` burada MY ÷ 10. */
    dangerousPlayer: RatedPlayerSchema.nullable(),
    weakFlank: FlankSchema.nullable(),
    counterSuggestion: z.string().nullable(),
    revealed: RevealedTacticSchema,
  })
  .strict();
export type AnalystOpponentReport = z.infer<typeof AnalystOpponentReportSchema>;
