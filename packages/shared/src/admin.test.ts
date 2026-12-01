import { describe, expect, it } from "vitest";
import {
  AdminCreateBotClubBodySchema,
  AdminUpdateClubBodySchema,
  AdminUpdatePlayerBodySchema,
  BOT_STRENGTHS,
} from "./admin";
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

describe("süper admin kulüp düzeltmesi", () => {
  it("görünen alanları kabul eder; sahiplik, bot durumu ve bozuk rengi reddeder", () => {
    const ok = (changes: object) =>
      AdminUpdateClubBodySchema.safeParse({ changes, reason: "yazım hatası" }).success;
    expect(ok({ name: "Yeni Ad", primaryColor: "#112233" })).toBe(true);
    expect(ok({ ownerName: "Biri" })).toBe(false);
    expect(ok({ isBot: false })).toBe(false);
    expect(ok({ primaryColor: "kırmızı" })).toBe(false);
    expect(ok({ shortName: "ÇOKUZUN" })).toBe(false);
    expect(ok({})).toBe(false);
  });
});

describe("bot takım oluşturma", () => {
  const body = {
    name: "Ege Fırtınası",
    shortName: "EGF",
    primaryColor: "#123456",
    secondaryColor: "#FFFFFF",
    stadiumName: "Ege Arena",
    strength: "average",
  };
  it("5 güç seviyesini kabul eder", () => {
    expect(BOT_STRENGTHS).toHaveLength(5);
    for (const strength of BOT_STRENGTHS) {
      expect(AdminCreateBotClubBodySchema.safeParse({ ...body, strength }).success).toBe(true);
    }
  });
  it("bilinmeyen güç, sahiplik, bozuk renk ve kısa adı reddeder", () => {
    const bad = (x: object) => AdminCreateBotClubBodySchema.safeParse({ ...body, ...x }).success;
    expect(bad({ strength: "legend" })).toBe(false);
    expect(bad({ isBot: false })).toBe(false);
    expect(bad({ ownerName: "Ali" })).toBe(false);
    expect(bad({ primaryColor: "red" })).toBe(false);
    expect(bad({ name: "A" })).toBe(false);
    expect(bad({ shortName: "ABCDE" })).toBe(false);
  });
});
