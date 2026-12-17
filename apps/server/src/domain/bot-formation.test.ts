import { createHash } from "node:crypto";
import type { Formation } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { SETTINGS } from "../settings/defaults";
import { botFormation } from "./bot-formation";

const POOL = SETTINGS["bot.formations"].default;
const id = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;

describe("bot formasyonu (botFormation)", () => {
  it("varsayılan havuz: 4-2-3-1, 4-3-3, 5-3-2, 5-4-1 (4-4-2 yok)", () => {
    expect(POOL).toEqual(["4-2-3-1", "4-3-3", "5-3-2", "5-4-1"]);
    expect(SETTINGS["bot.formations"].schema.safeParse(POOL).success).toBe(true);
  });

  it("kulüp kimliğinden doğrulanabilir: sha256 özetinin ilk 8 hanesi, havuz uzunluğuna göre kalan", () => {
    for (let i = 1; i <= 20; i++) {
      const digest = createHash("sha256")
        .update(`kagz-bot-formation:v1:${id(i)}`)
        .digest("hex");
      expect(botFormation(id(i), POOL)).toBe(
        POOL[Number.parseInt(digest.slice(0, 8), 16) % POOL.length],
      );
    }
  });

  it("aynı kulüp hep aynı formasyonu alır; kulüpler havuza yayılır", () => {
    const seen = new Map<Formation, number>();
    for (let i = 1; i <= 400; i++) {
      const f = botFormation(id(i), POOL);
      expect(botFormation(id(i), POOL)).toBe(f);
      seen.set(f, (seen.get(f) ?? 0) + 1);
    }
    expect([...seen.keys()].sort()).toEqual([...POOL].sort());
    // Her formasyon kabaca dörtte bir (400 kulüpte 100 ± 40).
    for (const n of seen.values()) expect(Math.abs(n - 100)).toBeLessThan(40);
  });

  it("tek formasyonlu havuz herkese onu verir; boş havuz hata", () => {
    expect(botFormation(id(1), ["5-4-1"])).toBe("5-4-1");
    expect(() => botFormation(id(1), [])).toThrow();
  });

  it("ayar şeması: boş havuz ve tekrar eden formasyon reddedilir", () => {
    const schema = SETTINGS["bot.formations"].schema;
    expect(schema.safeParse([]).success).toBe(false);
    expect(schema.safeParse(["4-3-3", "4-3-3"]).success).toBe(false);
    expect(schema.safeParse(["4-6-0"]).success).toBe(false);
  });
});
