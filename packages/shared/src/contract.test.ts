import { describe, expect, it } from "vitest";
import { z } from "zod";
import { contract } from "./contract";
import { PlayerPublicSchema, SECRET_PLAYER_FIELDS } from "./player";

type AnySchema = z.core.$ZodType;
const isSchema = (v: unknown): v is AnySchema => typeof v === "object" && v !== null && "_zod" in v;

/**
 * Bir Zod şemasındaki tüm nesne anahtarlarını (iç içe) toplar. Zod 4'te her şemanın tanımı
 * (`_zod.def`) alt şemalarını taşır (dizi öğesi, optional / nullable / default iç tipi, birleşim
 * seçenekleri, pipe uçları, kayıt anahtar ve değeri …); nesnede alan adları `shape`'tedir.
 */
function collectKeys(schema: AnySchema, out = new Set<string>(), seen = new Set<unknown>()) {
  if (seen.has(schema)) return out;
  seen.add(schema);
  const def = schema._zod.def as unknown as Record<string, unknown>;
  if (def.type === "object") {
    for (const [k, v] of Object.entries(def.shape as Record<string, AnySchema>)) {
      out.add(k);
      collectKeys(v, out, seen);
    }
    if (isSchema(def.catchall)) collectKeys(def.catchall, out, seen);
    return out;
  }
  for (const value of Object.values(def)) {
    if (isSchema(value)) collectKeys(value, out, seen);
    else if (Array.isArray(value))
      for (const v of value) if (isSchema(v)) collectKeys(v, out, seen);
  }
  return out;
}

describe("collectKeys", () => {
  it("iç içe nesne, dizi, optional, nullable, birleşim, refine, transform ve kayıtları gezer", () => {
    const schema = z.object({
      a: z.array(z.object({ b: z.number() }).strict()).optional(),
      c: z.union([z.object({ d: z.string() }), z.null()]),
      e: z
        .object({ f: z.object({ g: z.number() }).nullable() })
        .refine(() => true)
        .transform((v) => v),
      h: z.record(z.string(), z.object({ i: z.boolean() })),
      j: z.tuple([z.object({ k: z.number() })]),
      l: z.discriminatedUnion("kind", [z.object({ kind: z.literal("x"), m: z.number() })]),
    });
    expect([...collectKeys(schema)].sort()).toEqual(
      ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "kind", "l", "m"].sort(),
    );
  });
});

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
