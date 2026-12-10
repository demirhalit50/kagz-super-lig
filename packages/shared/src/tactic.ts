import { z } from "zod";
import { IdSchema } from "./common";

/** Formasyonlar; son altısı paket 2'nin yeni formasyonları (GAME_DESIGN › Paket 2 ayrıntıları). */
export const FORMATIONS = [
  "4-4-2",
  "4-3-3",
  "4-2-3-1",
  "3-5-2",
  "5-3-2",
  "4-1-4-1",
  "4-4-1-1",
  "3-4-3",
  "5-4-1",
  "4-3-1-2",
  "4-2-2-2",
] as const;
export const FormationSchema = z.enum(FORMATIONS);
export type Formation = z.infer<typeof FormationSchema>;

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
 * Ölçek GAME_DESIGN'da tanımlı değil; 1–5 seçildi (Hamıbıra onayı, 2026-12-09).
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
 * `TacticOptions`'tan ayrı tutulur (motor kendi varsayılanlarıyla okur: `set-pieces.ts`).
 * Varsayılan talimat yok demektir.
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

/**
 * Ek taktik seçenekleri, paket 3: oyun tarzı talimatları (GAME_DESIGN › Paket 3 ayrıntıları).
 * Duran toplar gibi `TacticOptions`'tan ayrı: motor henüz kullanmaz. Varsayılan talimat yok demektir.
 */
export const SHOOTING = ["balanced", "early", "patient"] as const;
export const CROSS_TYPES = ["mixed", "early", "byline", "lowCross"] as const;
export const FULL_BACK_RUNS = ["balanced", "overlap", "underlap", "stay"] as const;
export const DRIBBLING = ["balanced", "free", "less"] as const;
export const PRESS_DIRECTIONS = ["balanced", "inside", "outside"] as const;
export const DEFENSIVE_WIDTHS = ["normal", "narrow", "wide"] as const;
export const CROSS_DEFENSES = ["normal", "block", "invite"] as const;
export const KEEPER_DISTRIBUTIONS = ["balanced", "fast", "slow"] as const;

export const PlayStyleOptionsSchema = z
  .object({
    /** Şut tercihi: dengeli / gördüğün yerde vur / sabırlı. */
    shooting: z.enum(SHOOTING),
    /** Orta tipi: karışık / erken / çizgiye in / yerden kes. */
    crossType: z.enum(CROSS_TYPES),
    /** Bek bindirmesi: dengeli / bindir / içe kat et / yerinde kal. */
    fullBackRuns: z.enum(FULL_BACK_RUNS),
    /** Hedef forvete oyna (forvet `Tactic.targetForwardId`; yoksa motor seçer). */
    targetForward: z.boolean(),
    /** Çalım: dengeli / serbest / az. */
    dribbling: z.enum(DRIBBLING),
    /** Pres yönü: dengeli / içe zorla / kanada zorla. */
    pressDirection: z.enum(PRESS_DIRECTIONS),
    /** Savunma genişliği: normal / dar / geniş. */
    defensiveWidth: z.enum(DEFENSIVE_WIDTHS),
    /** Ortaya karşı: normal / ortayı engelle / içeri davet et. */
    crossDefense: z.enum(CROSS_DEFENSES),
    /** Kaleci dağıtımı: dengeli / hızlı çıkar / yavaşlat. */
    keeperDistribution: z.enum(KEEPER_DISTRIBUTIONS),
    /** Zaman geçir (yalnızca öndeyken etkili). */
    timeWasting: z.boolean(),
  })
  .strict();
export type PlayStyleOptions = z.infer<typeof PlayStyleOptionsSchema>;

export const DEFAULT_PLAY_STYLE_OPTIONS: PlayStyleOptions = {
  shooting: "balanced",
  crossType: "mixed",
  fullBackRuns: "balanced",
  targetForward: false,
  dribbling: "balanced",
  pressDirection: "balanced",
  defensiveWidth: "normal",
  crossDefense: "normal",
  keeperDistribution: "balanced",
  timeWasting: false,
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
    ...PlayStyleOptionsSchema.partial().shape,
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

/**
 * Maç başına oyuncu değişikliği hakkı (otomatik değişiklikler dahil). Hamıbıra onayı (2026-12-09).
 */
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
 * Motor yalnızca tanımlı senaryoları (talimatı, değişikliği ya da formasyonu olan) devreye alır.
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
 * motor seçer. Kaptan (GAME_DESIGN › Vurucular ve kaptan): sahadayken takımı gol yediğinde moral
 * düşüşü azalır (soğukkanlılık ve karar verme ortalaması 10 ve altında %0, 20'de %40). Seçilmezse
 * motor ilk 11'den bu ortalaması en yüksek oyuncuyu seçer; kaptan oyundan çıkınca etki biter, yeni
 * kaptan atanmaz.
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

/**
 * Kendi oyuncusuna talimat (paket 3): ilk 11'den, kaleci hariç. Yalnızca varsayılandan farklı
 * alanlar yazılır. Senaryoya göre değişmez; oyuna sonradan giren oyuncu talimatsız oynar.
 */
export const PLAYER_POSITIONINGS = ["getForward", "holdPosition"] as const;
export const PLAYER_FOCUSES = ["shootMore", "passMore"] as const;
export const PlayerInstructionSchema = z
  .object({
    playerId: IdSchema,
    /** Konum: ileri çık / yerinde kal (yoksa normal). */
    positioning: z.enum(PLAYER_POSITIONINGS).optional(),
    /** Oyun tarzı: daha çok şut / daha çok pas (yoksa normal). */
    focus: z.enum(PLAYER_FOCUSES).optional(),
    /** Serbest dolaş; takımda en fazla 1 oyuncu. */
    freeRole: z.literal(true).optional(),
  })
  .strict();
export type PlayerInstruction = z.infer<typeof PlayerInstructionSchema>;

/** Rakip oyuncuya talimat (paket 3): rakibin görünen ilk 11'inden en fazla 2 oyuncu. */
export const MAX_OPPONENT_INSTRUCTIONS = 2;
export const OPPONENT_ACTIONS = ["hardTackle", "press"] as const;
export const OpponentInstructionSchema = z
  .object({
    playerId: IdSchema,
    /** Sert gir / pres yap. */
    action: z.enum(OPPONENT_ACTIONS),
  })
  .strict();
export type OpponentInstruction = z.infer<typeof OpponentInstructionSchema>;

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
    /** Hedef forvet (paket 3), ilk 11'den; `targetForward` açıkken anlamlı, yoksa motor seçer. */
    targetForwardId: IdSchema.optional(),
    /**
     * Çift markaj (paket 3): rakibin görünen ilk 11'inden bir oyuncu, yakın markajdakinden farklı.
     * Oyuncu maçta oynamıyorsa etkisizdir. Senaryolarda değişmez.
     */
    doubleMarking: IdSchema.optional(),
    /** Kendi oyuncularına talimatlar (paket 3). */
    playerInstructions: z.array(PlayerInstructionSchema).max(10).optional(),
    /** Rakip oyunculara talimatlar (paket 3). */
    opponentInstructions: z
      .array(OpponentInstructionSchema)
      .max(MAX_OPPONENT_INSTRUCTIONS)
      .optional(),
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
    (t) => {
      const keeper = t.lineup.find((s) => s.slot === 0)?.playerId;
      return SCENARIOS.every((k) => {
        const shape = t.scenarioShapes?.[k];
        return !shape || shape.lineup.find((s) => s.slot === 0)?.playerId === keeper;
      });
    },
    { message: "Senaryo formasyonunda kaleci (0. yuva) değişmez" },
  )
  .refine(
    (t) =>
      Object.values(t.setPieceTakers ?? {}).every((id) => t.lineup.some((s) => s.playerId === id)),
    { message: "Vurucular ve kaptan ilk 11'den seçilmeli" },
  )
  .refine((t) => !t.targetForwardId || t.lineup.some((s) => s.playerId === t.targetForwardId), {
    message: "Hedef forvet ilk 11'den seçilmeli",
  })
  .refine((t) => !t.doubleMarking || t.doubleMarking !== t.tightMarking, {
    message: "Çift markaj ve yakın markaj aynı oyuncuya olamaz",
  })
  .refine(
    (t) => {
      const list = t.playerInstructions ?? [];
      const outfield = new Set(t.lineup.filter((s) => s.slot !== 0).map((s) => s.playerId));
      return (
        list.every((p) => outfield.has(p.playerId)) &&
        new Set(list.map((p) => p.playerId)).size === list.length &&
        list.filter((p) => p.freeRole).length <= 1
      );
    },
    {
      message:
        "Oyuncu talimatları ilk 11'den (kaleci hariç), oyuncu başına bir kez; serbest dolaş en fazla 1",
    },
  )
  .refine(
    (t) => {
      const ids = (t.opponentInstructions ?? []).map((o) => o.playerId);
      return new Set(ids).size === ids.length;
    },
    { message: "Bir rakip oyuncuya tek talimat verilir" },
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
 * Taktiğin kaynağı: `saved` kulübün kaydettiği taktik (kadrodan çıkan, sakat ya da cezalı oyuncunun
 * yuvası sunucuda doldurulmuş olabilir), `auto` sunucunun kurduğu otomatik dizilim (kayıt yok ya
 * da kullanılamıyor).
 */
export const TacticSourceSchema = z.enum(["saved", "auto"]);
export type TacticSource = z.infer<typeof TacticSourceSchema>;

/**
 * Sunucunun kulübün sıradaki maçında oynatacağı taktik (`getTactic`; yalnızca kulübün sahibine).
 * Maç saatindeki kadroya göre çözülür: sakat ve cezalı oyuncular dizilimde yer almaz. Maç
 * kilitlendiyse dondurulmuş girdideki taktiktir (maçta oynanacak olanın aynısı).
 */
export const MatchTacticSchema = z
  .object({
    tactic: TacticSchema,
    source: TacticSourceSchema,
  })
  .strict();
export type MatchTactic = z.infer<typeof MatchTacticSchema>;

/**
 * Bir formasyonun benimseme oranı (GAME_DESIGN › Taktik uyumu), kulübün sıradaki maçına göre.
 * `percent`: 100 tam alışkın, 0 son maçlarda hiç oynanmamış (ilk maçta en büyük verim kaybı).
 * `loss`: bu formasyonla oynanırsa o maçtaki verim kaybı (0 … `coach.tacticFamiliarity.maxLoss`).
 * `matchesLeft`: tam alışmak için bu formasyonla daha kaç maç oynanmalı (0: alışkın).
 */
export const FormationFamiliaritySchema = z
  .object({
    formation: FormationSchema,
    percent: z.number().int().min(0).max(100),
    loss: z.number().min(0).max(1),
    matchesLeft: z.number().int().min(0),
  })
  .strict();
export type FormationFamiliarity = z.infer<typeof FormationFamiliaritySchema>;

/**
 * Takımın taktik uyumu (`getTactic`; yalnızca kulübün sahibine): her formasyon için benimseme
 * oranı. Takım son `window` resmi maçına bakılarak hesaplanır; yeni bir formasyona
 * `matchesNeeded` maçta alışır (antrenörün taktik bilgisine göre, antrenörsüz sabit). Hiç resmi
 * maçı olmayan takımda kayıp yoktur (hepsi 100).
 */
export const TacticFamiliaritySchema = z
  .object({
    matchesNeeded: z.number().int().min(1),
    window: z.number().int().min(1),
    formations: z.array(FormationFamiliaritySchema),
  })
  .strict();
export type TacticFamiliarity = z.infer<typeof TacticFamiliaritySchema>;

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
