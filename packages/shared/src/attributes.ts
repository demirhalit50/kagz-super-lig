import { z } from "zod";

/**
 * Özelliğin tam puanı, 1–20 (GAME_DESIGN: Oyuncu modeli). Veritabanı, gelişim, MY hesabı ve admin
 * düzeltmesi tam puanla çalışır.
 */
export const AttributeValueSchema = z.number().int().min(1).max(20);

/**
 * Ara puan (GAME_DESIGN › Oyuncu modeli › Ara puanlar): bir tam puan ekranda 5 puandır (×5);
 * gelişimin kesirli kısmı beşte birlik adımlarla görünür ve maçta da sayılır.
 */
export const ATTRIBUTE_STEPS = 5;

/** Değer bir ara puan adımı mı (0,2'nin katı; kayan nokta artığına toleranslı). */
export const isAttributeStep = (v: number) =>
  Math.abs(v * ATTRIBUTE_STEPS - Math.round(v * ATTRIBUTE_STEPS)) < 1e-6;

/**
 * Görünen özellik: tam puan + ara puan, 1–20 arası 0,2 adımlı (14,4 ekranda 72). İstemciye giden
 * oyuncu ve motor girdisi bunu taşır.
 */
export const VisibleAttributeValueSchema = z
  .number()
  .min(1)
  .max(20)
  .refine(isAttributeStep, "Özellik 0,2 adımlı olmalı");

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

const group = <K extends readonly string[], V extends z.ZodType<number>>(keys: K, value: V) =>
  z.object(Object.fromEntries(keys.map((k) => [k, value])) as { [P in K[number]]: V }).strict();

export const TechnicalAttributesSchema = group(TECHNICAL_ATTRIBUTES, AttributeValueSchema);
export const MentalAttributesSchema = group(MENTAL_ATTRIBUTES, AttributeValueSchema);
export const PhysicalAttributesSchema = group(PHYSICAL_ATTRIBUTES, AttributeValueSchema);
export const GoalkeepingAttributesSchema = group(GOALKEEPING_ATTRIBUTES, AttributeValueSchema);

export const AttributesSchema = z
  .object({
    technical: TechnicalAttributesSchema,
    mental: MentalAttributesSchema,
    physical: PhysicalAttributesSchema,
    /** Yalnızca kalecilerde anlamlıdır; saha oyuncularında düşük değerler taşır. */
    goalkeeping: GoalkeepingAttributesSchema,
  })
  .strict();

/** Görünen özellikler (tam puan + ara puan); biçimi `AttributesSchema` ile aynıdır. */
export const VisibleAttributesSchema = z
  .object({
    technical: group(TECHNICAL_ATTRIBUTES, VisibleAttributeValueSchema),
    mental: group(MENTAL_ATTRIBUTES, VisibleAttributeValueSchema),
    physical: group(PHYSICAL_ATTRIBUTES, VisibleAttributeValueSchema),
    goalkeeping: group(GOALKEEPING_ATTRIBUTES, VisibleAttributeValueSchema),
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

/**
 * Özellik başına birikmiş kesirli gelişim (0–1). GİZLİ: ham değer sunucuda kalır; istemciye
 * yalnızca beşte birlik adımı (ara puan) gider.
 */
export type AttributeProgress = Partial<Record<AttributeKey, number>>;

/** Kesirli ilerlemenin görünen adımı: 0–4 ara puan. */
export const attributeStep = (progress: number | undefined): number =>
  Math.max(0, Math.min(ATTRIBUTE_STEPS - 1, Math.floor((progress ?? 0) * ATTRIBUTE_STEPS)));

/**
 * Görünen özellikler: tam puan + ara puan (0,2 adımlı). 20'deki özelliğin ara puanı yoktur.
 * Ekranda ve maçta bu değerler geçerlidir; MY ve potansiyel sınırı tam puanla hesaplanır.
 */
export function visibleAttributes(attributes: Attributes, progress: AttributeProgress): Attributes {
  const withSteps = <T extends Record<string, number>>(g: T): T =>
    Object.fromEntries(
      Object.entries(g).map(([k, v]) => [
        k,
        v >= 20 ? 20 : v + attributeStep(progress[k as AttributeKey]) / ATTRIBUTE_STEPS,
      ]),
    ) as T;
  return {
    technical: withSteps(attributes.technical),
    mental: withSteps(attributes.mental),
    physical: withSteps(attributes.physical),
    goalkeeping: withSteps(attributes.goalkeeping),
  };
}

/** Görünen özelliklerin tam puanları (ara puan atılır): admin düzeltmesi tam puanla çalışır. */
export function wholeAttributes(attributes: Attributes): Attributes {
  const floor = <T extends Record<string, number>>(g: T): T =>
    Object.fromEntries(Object.entries(g).map(([k, v]) => [k, Math.floor(v + 1e-6)])) as T;
  return {
    technical: floor(attributes.technical),
    mental: floor(attributes.mental),
    physical: floor(attributes.physical),
    goalkeeping: floor(attributes.goalkeeping),
  };
}

/**
 * İki özellik setinin farkı (`after − before`); yalnızca değişen özellikler. Fark ara puan
 * adımına (0,2) yuvarlanır: 14,4 − 14,2 kayan noktada tam 0,2 etmez.
 */
export function attributeDiff(
  after: Attributes,
  before: Attributes,
): Partial<Record<AttributeKey, number>> {
  const out: Partial<Record<AttributeKey, number>> = {};
  for (const key of ALL_ATTRIBUTES) {
    const d =
      Math.round((attributeValue(after, key) - attributeValue(before, key)) * ATTRIBUTE_STEPS) /
      ATTRIBUTE_STEPS;
    if (d !== 0) out[key] = d;
  }
  return out;
}

/** Özellik değişimi (gelişim okları, antrenman raporu): ara puan adımlı, artı ya da eksi. */
export const AttributeDeltaSchema = z.number().refine(isAttributeStep, "Değişim 0,2 adımlı olmalı");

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
