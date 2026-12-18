import { describe, expect, it } from "vitest";
import { fakeJpeg, fakePng } from "../test/decor-images";
import { checkDecorImage, jpegSize, pngSize } from "./decor-image";

describe("özel pankart görseli", () => {
  it("PNG ve JPEG ölçüsünü okur", () => {
    expect(pngSize(fakePng(1024, 256))).toEqual({ width: 1024, height: 256 });
    expect(jpegSize(fakeJpeg(1024, 256))).toEqual({ width: 1024, height: 256 });
  });
  it("1024×256 geçer; yanlış ölçü, yanlış tür, büyük ve sonu eklenmiş dosya geçmez", () => {
    expect(checkDecorImage(fakePng(1024, 256), "image/png")).toBeNull();
    expect(checkDecorImage(fakeJpeg(1024, 256), "image/jpeg")).toBeNull();
    expect(checkDecorImage(fakePng(512, 512), "image/png")).toBe("wrong_size");
    expect(checkDecorImage(fakeJpeg(1024, 255), "image/jpeg")).toBe("wrong_size");
    expect(checkDecorImage(fakeJpeg(1024, 256), "image/png")).toBe("bad_format");
    expect(checkDecorImage(fakePng(1024, 256), "image/jpeg")).toBe("bad_format");
    expect(checkDecorImage(fakePng(1024, 256, 310 * 1024), "image/png")).toBe("too_big");
    const tail = Buffer.concat([fakePng(1024, 256), Buffer.from("<script>")]);
    expect(checkDecorImage(tail, "image/png")).toBe("bad_format");
  });
});
