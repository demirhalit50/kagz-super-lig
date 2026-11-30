import { z } from "zod";
import {
  GOALKEEPING_ATTRIBUTES,
  MENTAL_ATTRIBUTES,
  PHYSICAL_ATTRIBUTES,
  TECHNICAL_ATTRIBUTES,
  type AttributeKey,
} from "./attributes";
import { IdSchema, IsoDateTimeSchema } from "./common";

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

/** Kulübün antrenman odağı. Hiç seçilmediyse `balanced` ve `updatedAt: null`. */
export const ClubTrainingSchema = z
  .object({
    clubId: IdSchema,
    focus: TrainingFocusSchema,
    updatedAt: IsoDateTimeSchema.nullable(),
  })
  .strict();
export type ClubTraining = z.infer<typeof ClubTrainingSchema>;

export const SaveTrainingBodySchema = z.object({ focus: TrainingFocusSchema }).strict();
