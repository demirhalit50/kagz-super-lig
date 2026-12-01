import { describe, expect, it } from "vitest";
import { bannerTextProblem, COSMETIC_SLOTS, COSMETICS, CosmeticItemSchema } from "./cosmetics";

describe("kozmetik kataloğu", () => {
  it("şemaya uyar, kimlikler tekil, her türde her kademeden eşya var", () => {
    for (const c of COSMETICS) CosmeticItemSchema.parse(c);
    expect(new Set(COSMETICS.map((c) => c.id)).size).toBe(COSMETICS.length);
    for (const slot of COSMETIC_SLOTS) {
      const r = new Set(COSMETICS.filter((c) => c.slot === slot).map((c) => c.rarity));
      expect([...r].sort()).toEqual(["common", "legendary", "rare"]);
    }
  });
});

describe("pankart filtresi", () => {
  it("temiz yazı geçer, küfür ve uzun yazı geçmez", () => {
    expect(bannerTextProblem("Şampiyon geri döndü!", 40)).toBeNull();
    expect(bannerTextProblem("Topu götür, golü at", 40)).toBeNull();
    expect(bannerTextProblem("  ", 40)).toMatch(/boş/);
    expect(bannerTextProblem("x".repeat(41), 40)).toMatch(/40/);
    expect(bannerTextProblem("hakem AMK", 40)).toMatch(/uygunsuz/);
    expect(bannerTextProblem("0r0spu", 40)).toMatch(/uygunsuz/);
    expect(bannerTextProblem("s i k t i r", 40)).toMatch(/uygunsuz/);
  });
});
