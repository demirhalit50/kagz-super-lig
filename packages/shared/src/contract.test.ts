import { describe, expect, it } from "vitest";
import { z } from "zod";
import { contract } from "./contract";
import { PlayerPublicSchema, SECRET_PLAYER_FIELDS } from "./player";

/** Bir Zod şemasındaki tüm nesne anahtarlarını (iç içe) toplar. */
function collectKeys(schema: z.ZodTypeAny, out = new Set<string>(), seen = new Set<unknown>()) {
  if (seen.has(schema)) return out;
  seen.add(schema);
  if (schema instanceof z.ZodObject) {
    for (const [k, v] of Object.entries(schema.shape as Record<string, z.ZodTypeAny>)) {
      out.add(k);
      collectKeys(v, out, seen);
    }
  } else if (schema instanceof z.ZodArray) collectKeys(schema.element, out, seen);
  else if (schema instanceof z.ZodEffects) collectKeys(schema.innerType(), out, seen);
  else if (schema instanceof z.ZodNullable || schema instanceof z.ZodOptional)
    collectKeys(schema.unwrap(), out, seen);
  else if (schema instanceof z.ZodTuple)
    schema.items.forEach((i: z.ZodTypeAny) => collectKeys(i, out, seen));
  else if (schema instanceof z.ZodUnion)
    (schema.options as z.ZodTypeAny[]).forEach((o) => collectKeys(o, out, seen));
  return out;
}

describe("API sözleşmesi – gizli değer kuralı", () => {
  it.each(Object.entries(contract))("%s yanıtı gizli oyuncu alanı içermez", (_name, ep) => {
    const keys = collectKeys(ep.response);
    for (const secret of SECRET_PLAYER_FIELDS) expect(keys.has(secret)).toBe(false);
  });

  it("PlayerPublic gizli alanları reddeder (.strict)", () => {
    const base = {
      id: "p1",
      clubId: "c1",
      firstName: "Ali",
      lastName: "Yılmaz",
      age: 22,
      position: "ST",
      shirtNumber: 9,
      attributes: {
        technical: {
          passing: 10,
          shooting: 12,
          dribbling: 11,
          crossing: 8,
          firstTouch: 11,
          heading: 9,
          tackling: 4,
        },
        mental: { vision: 9, positioning: 11, decisions: 10, composure: 12, workRate: 10 },
        physical: { pace: 14, stamina: 12, strength: 11, agility: 13 },
        goalkeeping: { reflexes: 2, gkPositioning: 2, handling: 2, rushingOut: 2 },
      },
      currentAbility: 58,
      personality: "ambitious",
      potentialRange: { min: 65, max: 80 },
    };
    expect(PlayerPublicSchema.safeParse(base).success).toBe(true);
    expect(PlayerPublicSchema.safeParse({ ...base, potential: 74 }).success).toBe(false);
    expect(PlayerPublicSchema.safeParse({ ...base, growthRate: 1.1 }).success).toBe(false);
    // Ham kesirli ilerleme de gizlidir; istemciye yalnızca ara puanı (0,2 adımlı özellik) gider.
    expect(PlayerPublicSchema.safeParse({ ...base, attributeProgress: {} }).success).toBe(false);
    const stepped = structuredClone(base);
    stepped.attributes.physical.pace = 14.4;
    expect(PlayerPublicSchema.safeParse(stepped).success).toBe(true);
    stepped.attributes.physical.pace = 14.3;
    expect(PlayerPublicSchema.safeParse(stepped).success).toBe(false);
  });

  it("yollar benzersizdir", () => {
    const keys = Object.values(contract).map((e) => `${e.method} ${e.path}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("admin uçları /admin altındadır ve admin erişimlidir", () => {
    for (const ep of Object.values(contract)) {
      expect(ep.path.startsWith("/admin")).toBe(ep.access === "admin");
    }
  });
});
