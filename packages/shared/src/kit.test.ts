import { describe, expect, it } from "vitest";
import { AdminRemoveKitImageBodySchema } from "./admin";
import { ClubSchema } from "./club";
import {
  AWAY_KIT_NAVY,
  AWAY_KIT_WHITE,
  colorDistance,
  colorsClash,
  defaultClubKits,
  KIT_IMAGE_MAX_BYTES,
  kitImageField,
  kitPrompt,
  matchKits,
  RemoveKitImageQuerySchema,
  SetClubKitsBodySchema,
  SetKitImageBodySchema,
} from "./kit";
import { MatchDetailSchema } from "./match";

const club = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "Anadolu Aslanları",
  shortName: "ANA",
  ownerName: "Can",
  isBot: false,
  primaryColor: "#C62828",
  secondaryColor: "#FFFFFF",
  stadiumName: "Aslan Arena",
};

describe("forma", () => {
  it("formasız ve formalı kulüp geçerli; görselli forma da", () => {
    expect(ClubSchema.safeParse(club).success).toBe(true);
    const kits = defaultClubKits(club);
    kits.home.imageUrl = "/api/clubs/x/kits/home.png?v=1";
    kits.home.backImageUrl = "/api/clubs/x/kits/home-back.png?v=2";
    expect(ClubSchema.safeParse({ ...club, kits }).success).toBe(true);
    expect(
      ClubSchema.safeParse({ ...club, kits: { ...kits, home: { ...kits.home, collar: "x" } } })
        .success,
    ).toBe(false);
  });

  it("varsayılan: iç saha kulüp renkleri ve deseni, deplasman beyaz; açık iç sahada lacivert", () => {
    const k = defaultClubKits({ ...club, kitPattern: "sash" });
    expect(k.home).toMatchObject({
      pattern: "sash",
      base: "#C62828",
      patternColor: "#FFFFFF",
      sleeveColor: "#C62828",
      collar: "round",
      numberColor: "#FFFFFF",
    });
    expect(k.away).toMatchObject({ pattern: "plain", base: AWAY_KIT_WHITE, collar: "round" });
    expect(k.away.numberColor).toBe("#111827");
    const light = defaultClubKits({ primaryColor: "#FFEB3B", secondaryColor: "#000000" });
    expect(light.away.base).toBe(AWAY_KIT_NAVY);
    expect(light.away.numberColor).toBe("#FFFFFF");
  });

  it("göz farkı: aynı renk 0, kırmızı–bordo yakın, kırmızı–mavi uzak", () => {
    expect(colorDistance("#C62828", "#C62828")).toBe(0);
    expect(colorsClash("#C62828", "#B71C1C")).toBe(true);
    expect(colorsClash("#C62828", "#1565C0")).toBe(false);
    expect(colorDistance("#000000", "#FFFFFF")).toBeGreaterThan(99);
  });

  it("maçta: zeminler yakınsa deplasman takımı deplasman formasını giyer", () => {
    const red = defaultClubKits(club);
    const darkRed = defaultClubKits({ primaryColor: "#B71C1C", secondaryColor: "#000000" });
    const blue = defaultClubKits({ primaryColor: "#1565C0", secondaryColor: "#FFFFFF" });
    expect(matchKits(red, blue).away).toBe(blue.home);
    expect(matchKits(red, darkRed).away).toBe(darkRed.away);
    expect(matchKits(red, darkRed).home).toBe(red.home);
    // Eşik ayardan gelir.
    expect(matchKits(red, blue, 200).away).toBe(blue.away);
  });

  it("maç ayrıntısında giyilen formalar isteğe bağlı", () => {
    const base = {
      fixture: {
        id: club.id,
        season: 1,
        round: 1,
        homeClubId: club.id,
        awayClubId: club.id,
        scheduledAt: "2026-12-04T18:00:00.000Z",
        status: "played",
        seedHash: "x",
        score: { home: 1, away: 0 },
      },
      seed: null,
      stats: null,
      lineups: null,
      events: [],
    };
    expect(MatchDetailSchema.safeParse(base).success).toBe(true);
    const k = defaultClubKits(club);
    expect(
      MatchDetailSchema.safeParse({ ...base, kits: { home: k.home, away: k.away } }).success,
    ).toBe(true);
  });

  it("gövde: iç saha zemin rengi alamaz, deplasman alır; büyük PNG reddedilir", () => {
    const tpl = { pattern: "plain", sleeveColor: "#FFFFFF", collar: "v", numberColor: "#000000" };
    const away = { ...tpl, base: "#FFFFFF", patternColor: "#000000" };
    expect(SetClubKitsBodySchema.safeParse({ home: tpl, away }).success).toBe(true);
    expect(SetClubKitsBodySchema.safeParse({ home: away, away }).success).toBe(false);
    expect(SetClubKitsBodySchema.safeParse({ home: tpl, away: tpl }).success).toBe(false);
    const big = "A".repeat(Math.ceil((KIT_IMAGE_MAX_BYTES * 4) / 3) + 100);
    expect(SetKitImageBodySchema.safeParse({ pngBase64: big }).success).toBe(false);
    expect(SetKitImageBodySchema.safeParse({ pngBase64: "iVBORw0K" }).success).toBe(true);
  });

  it("görselin yüzü: ön ya da arka; verilmezse ön yüz sayılır", () => {
    const body = { pngBase64: "iVBORw0K" };
    expect(SetKitImageBodySchema.safeParse({ ...body, side: "back" }).success).toBe(true);
    expect(SetKitImageBodySchema.safeParse({ ...body, side: "front" }).success).toBe(true);
    expect(SetKitImageBodySchema.safeParse({ ...body, side: "left" }).success).toBe(false);
    expect(RemoveKitImageQuerySchema.safeParse({}).success).toBe(true);
    expect(RemoveKitImageQuerySchema.safeParse({ side: "back" }).success).toBe(true);
    expect(RemoveKitImageQuerySchema.safeParse({ side: "back", x: 1 }).success).toBe(false);
    expect(AdminRemoveKitImageBodySchema.safeParse({ reason: "Uygunsuz görsel" }).success).toBe(
      true,
    );
    expect(
      AdminRemoveKitImageBodySchema.safeParse({ reason: "Uygunsuz görsel", side: "back" }).success,
    ).toBe(true);
    expect(kitImageField("front")).toBe("imageUrl");
    expect(kitImageField("back")).toBe("backImageUrl");
  });

  it("istem kulüp adını, renkleri ve PNG biçimini içerir", () => {
    const p = kitPrompt(club, "away", defaultClubKits(club).away);
    expect(p).toContain("Anadolu Aslanları");
    expect(p).toContain("deplasman");
    expect(p).toContain("#FFFFFF");
    expect(p).toContain("512×512");
    expect(p).toContain("forma önden");
    expect(p).not.toContain("arkadan");
  });

  it("arka yüz istemi formayı arkadan çizdirir", () => {
    const p = kitPrompt(club, "home", defaultClubKits(club).home, "back");
    expect(p).toContain("iç saha formasının arka yüzünü tasarla");
    expect(p).toContain("forma arkadan (sırt tarafı)");
    expect(p).toContain("oyuncu adı yazma");
    expect(p).toContain("512×512");
  });
});
