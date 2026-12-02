import { describe, expect, it } from "vitest";
import { ClubSchema } from "./club";
import { crestPrompt, CREST_IMAGE_MAX_BYTES, SetClubCrestBodySchema } from "./crest";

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

describe("kulüp arması", () => {
  it("arması olmayan ve şablon ya da resim armalı kulüp geçerli", () => {
    expect(ClubSchema.safeParse(club).success).toBe(true);
    const template = { kind: "template", shape: "shield", symbol: "star" };
    expect(ClubSchema.safeParse({ ...club, crest: template }).success).toBe(true);
    const image = { kind: "image", url: "/api/clubs/x/crest.png?v=1" };
    expect(ClubSchema.safeParse({ ...club, crest: image }).success).toBe(true);
  });

  it("gövde: bilinmeyen şekil ve çok büyük PNG reddedilir", () => {
    expect(
      SetClubCrestBodySchema.safeParse({ kind: "template", shape: "x", symbol: "ball" }).success,
    ).toBe(false);
    const big = "A".repeat(Math.ceil((CREST_IMAGE_MAX_BYTES * 4) / 3) + 100);
    expect(SetClubCrestBodySchema.safeParse({ kind: "image", pngBase64: big }).success).toBe(false);
    expect(SetClubCrestBodySchema.safeParse({ kind: "image", pngBase64: "iVBORw0K" }).success).toBe(
      true,
    );
  });

  it("istem kulüp adını, renkleri ve PNG biçimini içerir", () => {
    const p = crestPrompt(club);
    expect(p).toContain("Anadolu Aslanları");
    expect(p).toContain("#C62828");
    expect(p).toContain("512×512");
  });
});
