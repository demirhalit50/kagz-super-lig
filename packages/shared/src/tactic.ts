import { z } from "zod";
import { IdSchema } from "./common";

export const FORMATIONS = ["4-4-2", "4-3-3", "4-2-3-1", "3-5-2", "5-3-2"] as const;
export const FormationSchema = z.enum(FORMATIONS);
export type Formation = z.infer<typeof FormationSchema>;

/**
 * Paket 2'nin yeni formasyonları (GAME_DESIGN › Paket 2 ayrıntıları). Motor desteklemeden
 * `FORMATIONS`'a girmez (yerleri `UPCOMING_FORMATION_LAYOUTS`); motor hazır olunca taşınır.
 */
export const UPCOMING_FORMATIONS = [
  "4-1-4-1",
  "4-4-1-1",
  "3-4-3",
  "5-4-1",
  "4-3-1-2",
  "4-2-2-2",
] as const;
export type UpcomingFormation = (typeof UPCOMING_FORMATIONS)[number];

/** Her mevki için 2–3 rol (GAME_DESIGN: Taktik ve maç motoru). */
export const ROLES = [
  "goalkeeper",
  "sweeperKeeper",
  "centralDefender",
  "ballPlayingDefender",
  "fullBack",
  "wingBack",
  "anchor",
  "deepPlaymaker",
  "boxToBox",
  "playmaker",
  "ballWinner",
  "advancedPlaymaker",
  "shadowStriker",
  "classicWinger",
  "invertedWinger",
  "targetMan",
  "poacher",
  "falseNine",
] as const;
export const RoleSchema = z.enum(ROLES);
export type Role = z.infer<typeof RoleSchema>;

export const ROLE_LABELS: Record<Role, string> = {
  goalkeeper: "Kaleci",
  sweeperKeeper: "Libero kaleci",
  centralDefender: "Stoper",
  ballPlayingDefender: "Oyun kurucu stoper",
  fullBack: "Bek",
  wingBack: "Kanat bek",
  anchor: "Çapa",
  deepPlaymaker: "Derin oyun kurucu",
  boxToBox: "Box-to-box",
  playmaker: "Oyun kurucu",
  ballWinner: "Top kazanan",
  advancedPlaymaker: "İleri oyun kurucu",
  shadowStriker: "Gölge forvet",
  classicWinger: "Klasik kanat",
  invertedWinger: "Ters ayaklı kanat",
  targetMan: "Hedef santrfor",
  poacher: "Fırsatçı golcü",
  falseNine: "Sahte 9",
};

/**
 * Takım talimatları. Her biri 1–5 ölçeğinde, 3 = dengeli.
 * TODO(design): Ölçek GAME_DESIGN'da tanımlı değil; 1–5 geçici seçimdir.
 */
const Scale = z.number().int().min(1).max(5);
/**
 * Ayrıntılı talimatlar (GAME_DESIGN › Taktik ve maç motoru › Ayrıntılı talimatlar). Hepsi isteğe
 * bağlıdır; alan yoksa `DEFAULT_TACTIC_OPTIONS` geçerlidir (talimat yok = bugünkü davranış).
 */
export const TRANSITIONS = ["balanced", "direct", "hold"] as const;
export const MARKINGS = ["zone", "man"] as const;
export const ATTACK_SIDES = ["mixed", "left", "center", "right"] as const;
export const BUILD_UPS = ["mixed", "short", "long"] as const;
export const AGGRESSIONS = ["careful", "normal", "hard"] as const;
/** Ek taktik seçenekleri, paket 1 (GAME_DESIGN › Paket 1 ayrıntıları). */
export const ON_LOSS = ["balanced", "press", "regroup"] as const;
export const FINAL_THIRD = ["mixed", "cross", "throughBall", "workIntoBox"] as const;

export const TacticOptionsSchema = z
  .object({
    /** Top kazanınca: dengeli / hemen ileri / topu tut. */
    transition: z.enum(TRANSITIONS),
    /** Markaj: alan / adam adama. */
    marking: z.enum(MARKINGS),
    /** Ofsayt tuzağı. */
    offsideTrap: z.boolean(),
    /** Hücum yönü: karışık / sol / merkez / sağ. */
    attackSide: z.enum(ATTACK_SIDES),
    /** Oyun kurulumu (kaleciden): karışık / kısa / uzun. */
    buildUp: z.enum(BUILD_UPS),
    /** Sertlik: dikkatli / normal / sert. */
    aggression: z.enum(AGGRESSIONS),
    /** Top kaybedince: dengeli / hemen bas / yerine dön. */
    onLoss: z.enum(ON_LOSS),
    /** Son bölge: karışık / orta aç / araya pas / ceza sahasına gir. */
    finalThird: z.enum(FINAL_THIRD),
  })
  .strict();
export type TacticOptions = z.infer<typeof TacticOptionsSchema>;

/**
 * Ek taktik seçenekleri, paket 2: duran top talimatları (GAME_DESIGN › Paket 2 ayrıntıları).
 * `TacticOptions`'tan ayrı tutulur: motor bunları henüz kullanmaz; desteklediğinde
 * `TacticOptions`'a katılabilir. Varsayılan talimat yok demektir.
 */
export const CORNER_ROUTINES = ["mixed", "nearPost", "farPost", "short", "edgeOfBox"] as const;
export const CORNER_DEFENSES = ["mixed", "zone", "man"] as const;
export const FREE_KICKS = ["mixed", "shoot", "cross"] as const;

export const SetPieceOptionsSchema = z
  .object({
    /** Korner: karışık / yakın direk / uzak direk / kısa / ceza yayı. */
    corners: z.enum(CORNER_ROUTINES),
    /** Korner savunması: karışık / alan / adam. */
    cornerDefense: z.enum(CORNER_DEFENSES),
    /** Kornerde ileride adam bırak. */
    leaveForward: z.boolean(),
    /** Serbest vuruş: karışık / direkt şut / orta. */
    freeKicks: z.enum(FREE_KICKS),
  })
  .strict();
export type SetPieceOptions = z.infer<typeof SetPieceOptionsSchema>;

export const DEFAULT_SET_PIECE_OPTIONS: SetPieceOptions = {
  corners: "mixed",
  cornerDefense: "mixed",
  leaveForward: false,
  freeKicks: "mixed",
};

export const DEFAULT_TACTIC_OPTIONS: TacticOptions = {
  transition: "balanced",
  marking: "zone",
  offsideTrap: false,
  attackSide: "mixed",
  buildUp: "mixed",
  aggression: "normal",
  onLoss: "balanced",
  finalThird: "mixed",
};

export const TeamInstructionsSchema = z
  .object({
    /** Oyun anlayışı: 1 defansif – 5 hücumcu */
    mentality: Scale,
    /** Pres yoğunluğu: 1 düşük – 5 çok yoğun */
    pressing: Scale,
    /** Savunma hattı: 1 derin – 5 yüksek */
    defensiveLine: Scale,
    /** Tempo: 1 yavaş – 5 hızlı */
    tempo: Scale,
    /** Oyun genişliği: 1 dar – 5 geniş */
    width: Scale,
    /** Pas stili: 1 kısa – 5 uzun */
    passingStyle: Scale,
    ...TacticOptionsSchema.partial().shape,
    ...SetPieceOptionsSchema.partial().shape,
  })
  .strict();
export type TeamInstructions = z.infer<typeof TeamInstructionsSchema>;

export const DEFAULT_INSTRUCTIONS: TeamInstructions = {
  mentality: 3,
  pressing: 3,
  defensiveLine: 3,
  tempo: 3,
  width: 3,
  passingStyle: 3,
};

export const LineupSlotSchema = z
  .object({
    /** Dizilim yuvası, 0 = kaleci. Formasyonun yuva sırasıyla eşleşir. */
    slot: z.number().int().min(0).max(10),
    playerId: IdSchema,
    role: RoleSchema,
  })
  .strict();
export type LineupSlot = z.infer<typeof LineupSlotSchema>;

/** Maç başına oyuncu değişikliği hakkı (otomatik değişiklikler dahil). TODO(design): GAME_DESIGN'da yok. */
export const MAX_SUBSTITUTIONS = 5;

/** Senaryoya bağlı oyuncu değişikliği: senaryo devredeyken, en erken `minute`'te yapılır. */
export const SubstitutionPlanSchema = z
  .object({
    /** Çıkacak oyuncu (ilk 11'den). */
    outPlayerId: IdSchema,
    /** Girecek oyuncu (yedeklerden). */
    inPlayerId: IdSchema,
    /** En erken dakika. Verilmezse 60. */
    minute: z.number().int().min(1).max(90).optional(),
  })
  .strict();
export type SubstitutionPlan = z.infer<typeof SubstitutionPlanSchema>;

const ScenarioSubstitutions = z.array(SubstitutionPlanSchema).max(MAX_SUBSTITUTIONS);

/**
 * Senaryolar (GAME_DESIGN › Senaryo taktikleri ve Paket 2 ayrıntıları). Aynı anda birden çok
 * uyarsa öncelik bu listenin tersi: 10 kişi kalınca > son 15 dakika > erken gol > geride / önde.
 * Paket 2 senaryolarını (`downToTen`, `drawingLate`, `concededEarly`) motor henüz kullanmaz.
 */
export const SCENARIOS = [
  "losing",
  "winning",
  "concededEarly",
  "drawingLate",
  "downToTen",
] as const;
export type Scenario = (typeof SCENARIOS)[number];

/** Senaryo başına bir değer. Tip açıkça yazılır (çıkarım sözleşme tipini çok büyütüyor). */
export type PerScenario<T> = { [K in Scenario]?: T };

const perScenario = <T extends z.ZodTypeAny>(schema: T) =>
  z
    .object({
      losing: schema.optional(),
      winning: schema.optional(),
      concededEarly: schema.optional(),
      drawingLate: schema.optional(),
      downToTen: schema.optional(),
    })
    .strict() as unknown as z.ZodType<
    PerScenario<z.output<T>>,
    z.ZodTypeDef,
    PerScenario<z.input<T>>
  >;

/**
 * Senaryoda formasyon değişikliği (paket 2): yeni formasyon ve aynı 11 oyuncunun yeni yuvaları.
 * Senaryo değişikliğiyle giren oyuncu çıkanın yuvasına geçer.
 */
export const ScenarioShapeSchema = z
  .object({
    formation: FormationSchema,
    lineup: z
      .array(LineupSlotSchema)
      .length(11)
      .refine((l) => new Set(l.map((s) => s.slot)).size === 11, "Her yuva bir kez kullanılmalı")
      .refine((l) => new Set(l.map((s) => s.playerId)).size === 11, "Bir oyuncu iki yuvada olamaz"),
  })
  .strict();
export type ScenarioShape = z.infer<typeof ScenarioShapeSchema>;

/**
 * Duran top vurucuları ve kaptan (paket 2), ilk 11'den. Verilmeyen ya da sahada olmayan için
 * motor seçer. Kaptanın oyuna etkisi yok (yalnızca kol bandı).
 */
export const SET_PIECE_TAKERS = ["penalty", "freeKick", "corner", "captain"] as const;
export type SetPieceTaker = (typeof SET_PIECE_TAKERS)[number];
export const SetPieceTakersSchema = z
  .object({
    penalty: IdSchema.optional(),
    freeKick: IdSchema.optional(),
    corner: IdSchema.optional(),
    captain: IdSchema.optional(),
  })
  .strict();
export type SetPieceTakers = z.infer<typeof SetPieceTakersSchema>;

export const TacticSchema = z
  .object({
    formation: FormationSchema,
    lineup: z
      .array(LineupSlotSchema)
      .length(11)
      .refine((l) => new Set(l.map((s) => s.slot)).size === 11, "Her yuva bir kez kullanılmalı")
      .refine((l) => new Set(l.map((s) => s.playerId)).size === 11, "Bir oyuncu iki yuvada olamaz"),
    bench: z.array(IdSchema).max(7),
    instructions: TeamInstructionsSchema,
    /**
     * Yakın markaj: rakibin maç öncesi görünen ilk 11'inden bir oyuncu. Takip edeni motor seçer;
     * oyuncu maçta oynamıyorsa etkisizdir. Senaryolarda değişmez.
     */
    tightMarking: IdSchema.optional(),
    /** Senaryo taktikleri (Faz 1'de motor kullanacak). */
    scenarios: perScenario(TeamInstructionsSchema.partial()).optional(),
    /**
     * Senaryolara bağlı oyuncu değişiklikleri (GAME_DESIGN › Senaryo taktikleri). Senaryo
     * devredeyken (geride / önde) yapılır; çıkan ilk 11'den, giren yedeklerden olmalı.
     */
    substitutions: perScenario(ScenarioSubstitutions).optional(),
    /** Senaryoda formasyon değişikliği (paket 2); yalnızca açık senaryolar için anlamlı. */
    scenarioShapes: perScenario(ScenarioShapeSchema).optional(),
    /** Duran top vurucuları ve kaptan (paket 2). */
    setPieceTakers: SetPieceTakersSchema.optional(),
  })
  .strict()
  .refine((t) => !t.bench.some((id) => t.lineup.some((s) => s.playerId === id)), {
    message: "Yedekteki oyuncu ilk 11'de olamaz",
  })
  .refine(
    (t) =>
      SCENARIOS.flatMap((k) => t.substitutions?.[k] ?? []).every(
        (sub) =>
          t.lineup.some((s) => s.playerId === sub.outPlayerId) && t.bench.includes(sub.inPlayerId),
      ),
    { message: "Senaryo değişikliğinde çıkan ilk 11'den, giren yedeklerden olmalı" },
  )
  .refine(
    (t) => {
      const ids = new Set(t.lineup.map((s) => s.playerId));
      return SCENARIOS.every((k) => {
        const shape = t.scenarioShapes?.[k];
        return !shape || shape.lineup.every((s) => ids.has(s.playerId));
      });
    },
    { message: "Senaryo formasyonunda ilk 11'deki oyuncular olmalı" },
  )
  .refine(
    (t) =>
      Object.values(t.setPieceTakers ?? {}).every((id) => t.lineup.some((s) => s.playerId === id)),
    { message: "Vurucular ve kaptan ilk 11'den seçilmeli" },
  );
export type Tactic = z.infer<typeof TacticSchema>;

export const SavedTacticSchema = z
  .object({
    clubId: IdSchema,
    tactic: TacticSchema,
    updatedAt: z.string(),
  })
  .strict();
export type SavedTactic = z.infer<typeof SavedTacticSchema>;

/**
 * Rakip analizi (GAME_DESIGN › Paket 1 ayrıntıları): sıradaki rakibin son 3 oynanmış maçı.
 * Veriler maçtan sonra açıklanan girdiden gelir (taktikler zaten herkese açık). `for` / `against`
 * rakibin gözünden; `againstClubId` rakibin o maçtaki karşısındaki kulüp.
 */
export const OPPONENT_ANALYSIS_MATCHES = 3;

export const OpponentAnalysisMatchSchema = z
  .object({
    fixtureId: IdSchema,
    playedAt: z.string(),
    againstClubId: IdSchema,
    home: z.boolean(),
    score: z.object({ for: z.number().int().min(0), against: z.number().int().min(0) }).strict(),
    formation: FormationSchema,
    instructions: TeamInstructionsSchema,
  })
  .strict();
export type OpponentAnalysisMatch = z.infer<typeof OpponentAnalysisMatchSchema>;

export const OpponentAnalysisSchema = z
  .object({
    opponentClubId: IdSchema,
    /** Yeniden eskiye, en çok `OPPONENT_ANALYSIS_MATCHES`. */
    matches: z.array(OpponentAnalysisMatchSchema).max(OPPONENT_ANALYSIS_MATCHES),
  })
  .strict();
export type OpponentAnalysis = z.infer<typeof OpponentAnalysisSchema>;
