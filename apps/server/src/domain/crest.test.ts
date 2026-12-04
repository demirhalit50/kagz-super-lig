import { CREST_IMAGE_MAX_BYTES } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { makePng } from "../test/png";
import {
  afterCrestChange,
  checkCrestPng,
  crestChange,
  decodeBase64,
  toCrest,
  type CrestRights,
} from "./crest";

describe("arma görseli denetimi", () => {
  const good = makePng(512, 512);

  it("512×512 PNG kabul edilir", () => {
    expect(good.length).toBeLessThan(CREST_IMAGE_MAX_BYTES);
    expect(checkCrestPng(good)).toBeNull();
  });

  it("PNG olmayan, yanlış ölçülü ve büyük dosya reddedilir", () => {
    expect(checkCrestPng(Buffer.from("merhaba dünya, ben bir arma değilim"))).toBe("not_png");
    expect(checkCrestPng(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0]))).toBe("not_png");
    expect(checkCrestPng(makePng(256, 256))).toBe("wrong_size");
    expect(checkCrestPng(makePng(512, 256))).toBe("wrong_size");
    const big = makePng(512, 512, CREST_IMAGE_MAX_BYTES);
    expect(checkCrestPng(big)).toBe("too_big");
    // Sınırın tam altı geçer.
    const edge = makePng(512, 512, CREST_IMAGE_MAX_BYTES - good.length - 12);
    expect(edge.length).toBe(CREST_IMAGE_MAX_BYTES);
    expect(checkCrestPng(edge)).toBeNull();
  });

  it("yalnızca başlığı PNG olan, kesik ya da sonuna veri eklenmiş dosya reddedilir", () => {
    expect(checkCrestPng(good.subarray(0, 33))).toBe("not_png");
    expect(checkCrestPng(good.subarray(0, good.length - 4))).toBe("not_png");
    expect(checkCrestPng(Buffer.concat([good, Buffer.from("<script>")]))).toBe("not_png");
    // IDAT'sız (görüntü verisi olmayan) dosya.
    const noData = Buffer.concat([good.subarray(0, 33), good.subarray(good.length - 12)]);
    expect(checkCrestPng(noData)).toBe("not_png");
  });

  it("base64 çözme: geçersiz metin null döner", () => {
    expect(decodeBase64(good.toString("base64"))?.equals(good)).toBe(true);
    expect(decodeBase64("abc")).toBeNull();
    expect(decodeBase64("ab!d")).toBeNull();
    expect(decodeBase64("data:image/png;base64,AAAA")).toBeNull();
  });
});

describe("arma değiştirme hakkı (sezonda bir kez)", () => {
  const fresh: CrestRights = { changedSeason: null, freeNext: true };

  it("ilk seçim hakkı harcamaz; sonraki değişiklik harcar ve sezon sonuna kadar kilitler", () => {
    expect(crestChange(fresh, 1)).toEqual({ canChange: true, nextChangeSeason: null });
    const first = afterCrestChange(fresh, 1);
    expect(first).toEqual({ changedSeason: null, freeNext: false });
    expect(crestChange(first, 1).canChange).toBe(true);
    const second = afterCrestChange(first, 1);
    expect(second).toEqual({ changedSeason: 1, freeNext: false });
    expect(crestChange(second, 1)).toEqual({ canChange: false, nextChangeSeason: 2 });
    // Yeni sezonda hak yenilenir.
    expect(crestChange(second, 2)).toEqual({ canChange: true, nextChangeSeason: null });
    expect(afterCrestChange(second, 2)).toEqual({ changedSeason: 2, freeNext: false });
  });

  it("admin kaldırdıktan sonraki seçim hakkı harcamaz ama harcanmış hakkı da geri vermez", () => {
    const removed: CrestRights = { changedSeason: 1, freeNext: true };
    expect(crestChange(removed, 1).canChange).toBe(true);
    const again = afterCrestChange(removed, 1);
    expect(again).toEqual({ changedSeason: 1, freeNext: false });
    expect(crestChange(again, 1).canChange).toBe(false);
  });

  it("ara dönemde (lig iptal edildi) sınır yok ve seçim hakkı harcamaz", () => {
    const spent: CrestRights = { changedSeason: 1, freeNext: false };
    expect(crestChange(spent, 1, true)).toEqual({ canChange: true, nextChangeSeason: null });
    expect(afterCrestChange(spent, 1, true)).toEqual(spent);
    expect(afterCrestChange(fresh, 1, true)).toEqual(fresh);
  });
});

describe("saklanan arma → yanıt", () => {
  it("şablon olduğu gibi, görsel sürümlü adresle döner; arma yoksa alan yoktur", () => {
    expect(toCrest("c1", null)).toBeUndefined();
    expect(toCrest("c1", { kind: "template", shape: "shield", symbol: "star" })).toEqual({
      kind: "template",
      shape: "shield",
      symbol: "star",
    });
    expect(toCrest("c1", { kind: "image", version: 3 })).toEqual({
      kind: "image",
      url: "/api/clubs/c1/crest.png?v=3",
    });
  });
});
