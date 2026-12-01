import { ClubSchema } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { leagueSize, pickBotIdentities } from "./bot-clubs";

describe("eksikleri dolduran botlar", () => {
  it("lig en az 12 takım; tek sayıda kulüpte bir bot daha", () => {
    expect(leagueSize(3, 12)).toBe(12);
    expect(leagueSize(12, 12)).toBe(12);
    expect(leagueSize(13, 12)).toBe(14);
    expect(leagueSize(14, 12)).toBe(14);
    expect(leagueSize(1, 2)).toBe(2);
    expect(leagueSize(5, 5)).toBe(6);
  });

  it("kullanılmamış adları sırayla verir (büyük/küçük harf farkı sayılmaz)", () => {
    const first = pickBotIdentities([], 3).map((b) => b.name);
    expect(first).toHaveLength(3);
    const next = pickBotIdentities([first[0]!.toLocaleUpperCase("tr"), first[2]!], 2);
    expect(next.map((b) => b.name)).not.toContain(first[0]);
    expect(next[0]!.name).toBe(first[1]);
  });

  it("havuz bitince de benzersiz ve şemaya uygun kimlik üretir", () => {
    const many = pickBotIdentities(["Bot Takım 1"], 30);
    expect(new Set(many.map((b) => b.name)).size).toBe(30);
    expect(many.map((b) => b.name)).not.toContain("Bot Takım 1");
    for (const b of many) {
      const club = ClubSchema.safeParse({
        id: "00000000-0000-4000-8000-000000000001",
        ownerName: null,
        isBot: true,
        stadiumName: "Arena",
        ...b,
      });
      expect(club.success).toBe(true);
    }
  });
});
