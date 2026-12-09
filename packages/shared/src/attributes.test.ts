import { describe, expect, it } from "vitest";
import {
  ALL_ATTRIBUTES,
  AttributeDeltaSchema,
  AttributesSchema,
  VisibleAttributeValueSchema,
  VisibleAttributesSchema,
  attributeDiff,
  attributeStep,
  attributeValue,
  visibleAttributes,
  wholeAttributes,
  type AttributeProgress,
  type Attributes,
} from "./attributes";

const flat = (v: number): Attributes => ({
  technical: {
    passing: v,
    shooting: v,
    dribbling: v,
    crossing: v,
    firstTouch: v,
    heading: v,
    tackling: v,
  },
  mental: { vision: v, positioning: v, decisions: v, composure: v, workRate: v },
  physical: { pace: v, stamina: v, strength: v, agility: v },
  goalkeeping: { reflexes: v, gkPositioning: v, handling: v, rushingOut: v },
});

describe("ara puanlar", () => {
  it("kesirli ilerlemenin adımı 0–4: beşte bir dolunca bir ara puan", () => {
    expect(attributeStep(undefined)).toBe(0);
    expect(attributeStep(0)).toBe(0);
    expect(attributeStep(0.199)).toBe(0);
    expect(attributeStep(0.2)).toBe(1);
    expect(attributeStep(0.59)).toBe(2);
    expect(attributeStep(0.8)).toBe(4);
    expect(attributeStep(0.999)).toBe(4);
    // Sınır dışı (eski ya da bozuk veri) taşmaz: en çok 4 ara puan, tam puan artmaz.
    expect(attributeStep(1.7)).toBe(4);
    expect(attributeStep(-0.3)).toBe(0);
  });

  it("görünen özellik tam puan + ara puan; 20'deki özelliğe ara puan eklenmez", () => {
    const base = flat(14);
    base.physical.pace = 20;
    base.technical.passing = 1;
    const progress: AttributeProgress = { shooting: 0.45, pace: 0.9, passing: 0.999, vision: 0.1 };
    const seen = visibleAttributes(base, progress);
    expect(seen.technical.shooting).toBe(14.4);
    expect(seen.physical.pace).toBe(20);
    expect(seen.technical.passing).toBe(1.8);
    expect(seen.mental.vision).toBe(14);
    // İlerlemesi olmayan özellik tam puanında kalır; girdi değişmez.
    expect(seen.technical.heading).toBe(14);
    expect(base.technical.shooting).toBe(14);
    expect(VisibleAttributesSchema.safeParse(seen).success).toBe(true);
    // Tam puan şeması (veritabanı, admin düzeltmesi) ara puanı kabul etmez.
    expect(AttributesSchema.safeParse(seen).success).toBe(false);
    expect(wholeAttributes(seen)).toEqual(base);
  });

  it("her ara puan ekranda tam sayıdır (×5)", () => {
    const base = flat(1);
    for (let whole = 1; whole <= 19; whole++) {
      for (let step = 0; step < 5; step++) {
        base.technical.shooting = whole;
        const v = visibleAttributes(base, { shooting: step / 5 + 0.01 }).technical.shooting;
        expect(Math.round(v * 5)).toBe(whole * 5 + step);
        expect(VisibleAttributeValueSchema.safeParse(v).success, String(v)).toBe(true);
      }
    }
  });

  it("görünen değer şeması yalnızca 0,2 adımlarını ve 1–20 aralığını kabul eder", () => {
    for (const ok of [1, 14, 14.2, 14.4, 14.6, 14.8, 19.8, 20]) {
      expect(VisibleAttributeValueSchema.safeParse(ok).success, String(ok)).toBe(true);
    }
    for (const bad of [0.8, 14.1, 14.25, 14.5, 20.2, Number.NaN]) {
      expect(VisibleAttributeValueSchema.safeParse(bad).success, String(bad)).toBe(false);
    }
  });

  it("fark ara puan adımına yuvarlanır (kayan nokta artığı kalmaz) ve yalnızca değişeni verir", () => {
    const before = visibleAttributes(flat(14), { shooting: 0.2, pace: 0.8, vision: 0.5 });
    const afterWhole = flat(14);
    afterWhole.physical.pace = 15;
    const after = visibleAttributes(afterWhole, { shooting: 0.45, pace: 0.05, vision: 0.5 });
    const diff = attributeDiff(after, before);
    // 14,4 − 14,2 ve 15 − 14,8 kayan noktada tam 0,2 etmez; fark yine 0,2'dir.
    expect(diff).toEqual({ shooting: 0.2, pace: 0.2 });
    for (const d of Object.values(diff))
      expect(AttributeDeltaSchema.safeParse(d).success).toBe(true);
    expect(attributeDiff(before, after)).toEqual({ shooting: -0.2, pace: -0.2 });
    expect(AttributeDeltaSchema.safeParse(0.5).success).toBe(false);
    expect(Object.keys(attributeDiff(after, after))).toHaveLength(0);
    for (const key of ALL_ATTRIBUTES) expect(attributeValue(after, key)).toBeGreaterThanOrEqual(14);
  });
});
