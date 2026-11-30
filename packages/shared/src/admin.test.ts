import { describe, expect, it } from "vitest";
import { AdminUpdatePlayerBodySchema } from "./admin";
import { SECRET_PLAYER_FIELDS } from "./player";

describe("süper admin oyuncu düzeltmesi", () => {
  it("açık alanları gerekçeyle kabul eder", () => {
    const ok = AdminUpdatePlayerBodySchema.safeParse({
      changes: { age: 23, shirtNumber: null, clubId: null },
      reason: "yaş hatalı girilmiş",
    });
    expect(ok.success).toBe(true);
  });

  it("gizli değerleri, hesaplanan alanları, boş değişikliği ve gerekçesizliği reddeder", () => {
    for (const field of [...SECRET_PLAYER_FIELDS, "currentAbility", "potentialRange", "id"]) {
      const r = AdminUpdatePlayerBodySchema.safeParse({
        changes: { [field]: 1 },
        reason: "deneme amaçlı",
      });
      expect(r.success, field).toBe(false);
    }
    expect(
      AdminUpdatePlayerBodySchema.safeParse({ changes: {}, reason: "boş değişik" }).success,
    ).toBe(false);
    expect(
      AdminUpdatePlayerBodySchema.safeParse({ changes: { age: 20 }, reason: "kısa" }).success,
    ).toBe(false);
  });
});
