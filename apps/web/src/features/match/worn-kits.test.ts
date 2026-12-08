import { clubKits, defaultClubKits, type Club, type KitDesign } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { clubs } from "@/mocks/data";
import { withUploadedImages } from "./worn-kits";

const strip = ({ imageUrl: _i, backImageUrl: _b, ...k }: KitDesign): KitDesign => k;

const base = clubs[0]!;
const kits = defaultClubKits(base);
const club: Club = {
  ...base,
  kits: {
    home: { ...kits.home, imageUrl: "/home.png", backImageUrl: "/home-back.png" },
    away: { ...kits.away, imageUrl: "/away.png" },
  },
};

describe("giyilen formaya görselin geri bağlanması", () => {
  it("dondurulan şablon kulübün hangi formasıysa onun görselleri eklenir", () => {
    expect(withUploadedImages(strip(clubKits(club).home), club)).toEqual(club.kits!.home);
    expect(withUploadedImages(strip(clubKits(club).away), club)).toEqual(club.kits!.away);
  });

  it("renk büyük-küçük harf farkı aynı şablon sayılır", () => {
    const worn = { ...strip(club.kits!.home), base: club.kits!.home.base.toUpperCase() };
    expect(withUploadedImages(worn, club).imageUrl).toBe("/home.png");
  });

  it("kilitten sonra şablon değiştiyse, kulüp yoksa ya da görsel yüklenmemişse olduğu gibi", () => {
    const changed = { ...strip(club.kits!.home), collar: "polo" as const };
    expect(withUploadedImages(changed, club)).toEqual(changed);
    expect(withUploadedImages(strip(club.kits!.home), undefined)).toEqual(strip(club.kits!.home));
    const plain = { ...base, kits };
    expect(withUploadedImages(kits.home, plain)).toEqual(kits.home);
  });
});
