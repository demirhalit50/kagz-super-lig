import { z } from "zod";

/** Tüm özellikler 1–20 arasıdır (GAME_DESIGN: Oyuncu modeli). */
export const AttributeValueSchema = z.number().int().min(1).max(20);

export const TECHNICAL_ATTRIBUTES = [
  "passing",
  "shooting",
  "dribbling",
  "crossing",
  "firstTouch",
  "heading",
  "tackling",
] as const;

export const MENTAL_ATTRIBUTES = [
  "vision",
  "positioning",
  "decisions",
  "composure",
  "workRate",
] as const;

export const PHYSICAL_ATTRIBUTES = ["pace", "stamina", "strength", "agility"] as const;

export const GOALKEEPING_ATTRIBUTES = [
  "reflexes",
  "gkPositioning",
  "handling",
  "rushingOut",
] as const;

export const ALL_ATTRIBUTES = [
  ...TECHNICAL_ATTRIBUTES,
  ...MENTAL_ATTRIBUTES,
  ...PHYSICAL_ATTRIBUTES,
  ...GOALKEEPING_ATTRIBUTES,
] as const;

export type AttributeKey = (typeof ALL_ATTRIBUTES)[number];
export const AttributeKeySchema = z.enum(ALL_ATTRIBUTES);

const group = <K extends readonly string[]>(keys: K) =>
  z
    .object(
      Object.fromEntries(keys.map((k) => [k, AttributeValueSchema])) as {
        [P in K[number]]: typeof AttributeValueSchema;
      },
    )
    .strict();

export const TechnicalAttributesSchema = group(TECHNICAL_ATTRIBUTES);
export const MentalAttributesSchema = group(MENTAL_ATTRIBUTES);
export const PhysicalAttributesSchema = group(PHYSICAL_ATTRIBUTES);
export const GoalkeepingAttributesSchema = group(GOALKEEPING_ATTRIBUTES);

export const AttributesSchema = z
  .object({
    technical: TechnicalAttributesSchema,
    mental: MentalAttributesSchema,
    physical: PhysicalAttributesSchema,
    /** Yalnızca kalecilerde anlamlıdır; saha oyuncularında düşük değerler taşır. */
    goalkeeping: GoalkeepingAttributesSchema,
  })
  .strict();

export type TechnicalAttributes = z.infer<typeof TechnicalAttributesSchema>;
export type MentalAttributes = z.infer<typeof MentalAttributesSchema>;
export type PhysicalAttributes = z.infer<typeof PhysicalAttributesSchema>;
export type GoalkeepingAttributes = z.infer<typeof GoalkeepingAttributesSchema>;
export type Attributes = z.infer<typeof AttributesSchema>;

/** Özelliğin değeri, hangi grupta olduğuna bakmadan. */
export function attributeValue(a: Attributes, key: AttributeKey): number {
  for (const g of [a.technical, a.mental, a.physical, a.goalkeeping]) {
    const v = (g as Partial<Record<AttributeKey, number>>)[key];
    if (v !== undefined) return v;
  }
  return 0;
}

/** İki özellik setinin farkı (`after − before`); yalnızca değişen özellikler. */
export function attributeDiff(
  after: Attributes,
  before: Attributes,
): Partial<Record<AttributeKey, number>> {
  const out: Partial<Record<AttributeKey, number>> = {};
  for (const key of ALL_ATTRIBUTES) {
    const d = attributeValue(after, key) - attributeValue(before, key);
    if (d !== 0) out[key] = d;
  }
  return out;
}

/** Arayüz etiketleri (Türkçe). */
export const ATTRIBUTE_LABELS: Record<AttributeKey, string> = {
  passing: "Pas",
  shooting: "Şut",
  dribbling: "Dribling",
  crossing: "Orta",
  firstTouch: "Top kontrolü",
  heading: "Kafa",
  tackling: "Müdahale",
  vision: "Oyun görüşü",
  positioning: "Pozisyon alma",
  decisions: "Karar verme",
  composure: "Soğukkanlılık",
  workRate: "Çalışkanlık",
  pace: "Hız",
  stamina: "Kondisyon",
  strength: "Güç",
  agility: "Çeviklik",
  reflexes: "Refleks",
  gkPositioning: "Pozisyon (KL)",
  handling: "Top tutma",
  rushingOut: "Çıkışlar",
};
