import { z } from "zod";
import {
  GOALKEEPING_ATTRIBUTES,
  MENTAL_ATTRIBUTES,
  PHYSICAL_ATTRIBUTES,
  TECHNICAL_ATTRIBUTES,
  type AttributeKey,
} from "./attributes";
import { AttributeDeltaSchema, AttributeKeySchema } from "./attributes";
import { IdSchema, IsoDateTimeSchema } from "./common";
import { PositionSchema } from "./player";

/**
 * Haftalık antrenman odağı (GAME_DESIGN > Gelişim, "A" çarpanı). Halit kararı: kulüp tüm kadro
 * için **tek** odak seçer; seçenekler oyuncu kartındaki özellik gruplarıyla aynıdır. Seçilen grup
 * daha hızlı, diğerleri biraz daha yavaş gelişir; "Dengeli"de hepsi eşit. Çarpanlar sunucuda
 * `settings`'tedir. Odak her an değiştirilebilir; bir sonraki haftalık gelişim hesabında geçerlidir.
 *
 * PAF takımın ayrı bir odağı vardır (Halit kararı, 2026-12-01): aynı seçenekler ve çarpanlar,
 * yalnızca PAF oyuncularına uygulanır (`getYouthTraining` / `saveYouthTraining`).
 */
export const TRAINING_FOCUSES = [
  "balanced",
  "technical",
  "mental",
  "physical",
  "goalkeeping",
] as const;
export const TrainingFocusSchema = z.enum(TRAINING_FOCUSES);
export type TrainingFocus = z.infer<typeof TrainingFocusSchema>;

export const TRAINING_FOCUS_LABELS: Record<TrainingFocus, string> = {
  balanced: "Dengeli",
  technical: "Teknik",
  mental: "Zihinsel",
  physical: "Fiziksel",
  goalkeeping: "Kalecilik",
};

/** Her odağın hızlandırdığı özellikler ("Dengeli" hiçbirini öne almaz). */
export const TRAINING_FOCUS_ATTRIBUTES: Record<TrainingFocus, readonly AttributeKey[]> = {
  balanced: [],
  technical: TECHNICAL_ATTRIBUTES,
  mental: MENTAL_ATTRIBUTES,
  physical: PHYSICAL_ATTRIBUTES,
  goalkeeping: GOALKEEPING_ATTRIBUTES,
};

/** Odakla hızlanan ya da yavaşlayan özellik grupları ("Dengeli" dışındaki seçenekler). */
export const TRAINING_GROUPS = ["technical", "mental", "physical", "goalkeeping"] as const;
export type TrainingGroup = (typeof TRAINING_GROUPS)[number];

/**
 * Antrenman odağının çarpanları (`settings` › `training.focusMultiplier` / `otherMultiplier`):
 * seçilen grup `focus` ile, diğerleri `other` ile gelişir; "Dengeli"de hepsi 1.
 */
export const TrainingRatesSchema = z
  .object({
    focus: z.number().min(1).max(2),
    other: z.number().min(0).max(1),
  })
  .strict();
export type TrainingRates = z.infer<typeof TrainingRatesSchema>;

/** Bir odakta grubun çalışma oranı: "Dengeli"ye göre gelişim hızı (1 = aynı). */
export function trainingGroupRate(
  focus: TrainingFocus,
  group: TrainingGroup,
  rates: TrainingRates,
): number {
  if (focus === "balanced") return 1;
  return focus === group ? rates.focus : rates.other;
}

/**
 * Kulübün antrenman odağı. Hiç seçilmediyse `balanced` ve `updatedAt: null`. `rates`: odakların
 * çalışma oranlarını göstermek için çarpanlar (A takım ve PAF'ta aynı).
 */
export const ClubTrainingSchema = z
  .object({
    clubId: IdSchema,
    focus: TrainingFocusSchema,
    updatedAt: IsoDateTimeSchema.nullable(),
    rates: TrainingRatesSchema,
  })
  .strict();
export type ClubTraining = z.infer<typeof ClubTrainingSchema>;

export const SaveTrainingBodySchema = z.object({ focus: TrainingFocusSchema }).strict();

/**
 * Günlük antrenman raporunda bir oyuncu (GAME_DESIGN › Günlük gelişim): o günün gelişiminde
 * görünen değişim. `changes` yalnızca değişen özellikler (artı gelişme; ara puan adımlı, 0,2 ekranda
 * 1). Gizli değer (PO, GK, ham kesirli ilerleme) yoktur.
 */
export const TrainingReportEntrySchema = z
  .object({
    playerId: IdSchema,
    firstName: z.string().min(1),
    lastName: z.string().min(1),
    position: PositionSchema,
    /** A takım ya da PAF. */
    squad: z.enum(["first", "paf"]),
    currentAbility: z.number().int().min(1).max(100),
    /** O günkü MY değişimi. */
    abilityChange: z.number().int(),
    changes: z.partialRecord(AttributeKeySchema, AttributeDeltaSchema),
  })
  .strict();
export type TrainingReportEntry = z.infer<typeof TrainingReportEntrySchema>;

/**
 * Günlük antrenman raporu: kulübün son günlük gelişimi (her gün lig saatiyle sabah). Yalnızca
 * kulübün sahibine. `day`: raporun günü (lig saat diliminde, YYYY-MM-DD); henüz günlük gelişim
 * yoksa null ve liste boş. `players` yalnızca özelliği ya da MY'si değişen oyunculardır, MY artışı
 * çok olandan aza. `trained`: o gün antrenman yapan (gelişimi hesaplanan) oyuncu sayısı.
 */
export const TrainingReportSchema = z
  .object({
    clubId: IdSchema,
    day: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable(),
    trained: z.number().int().min(0),
    players: z.array(TrainingReportEntrySchema),
  })
  .strict();
export type TrainingReport = z.infer<typeof TrainingReportSchema>;
