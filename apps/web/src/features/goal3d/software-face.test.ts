import { expect, it } from "vitest";
import { playerLook } from "./appearance";
import { HAIRCUTS } from "./face-look";
import { FACE_OFFSET_Y } from "./head-bake";
import { facePixel, hairLift, headVertex } from "./software-face";

const base = playerLook("test-57", "ST");

it("işlemci çiziminde saç hacmi kesime bağlıdır, ense ve gözler sabittir", () => {
  const curls = { ...base, style: HAIRCUTS.indexOf("curlyFade") };
  const bald = { ...base, style: HAIRCUTS.indexOf("shaved") };
  expect(hairLift(curls, 0, 0.18, 0)).toBeGreaterThan(0.01);
  expect(hairLift(bald, 0, 0.18, 0)).toBe(0);
  expect(hairLift(curls, 0, 0.05, 0)).toBe(0);
  expect(headVertex(curls, 0.0305, 0.1001 + FACE_OFFSET_Y, 0.0759, true)).toBe(base.iris);
});

it("bıyık ve sakal ayrı bölgeleri boyar", () => {
  const clean = { ...base, beard: 0 };
  const moustache = { ...base, beard: 5 };
  const chin = 0.006 + FACE_OFFSET_Y;
  expect(headVertex(moustache, 0.01, chin, 0.08, false)).toBe(clean.skin);
  expect(headVertex({ ...base, beard: 2 }, 0.01, chin, 0.08, false)).not.toBe(clean.skin);
  expect(headVertex(moustache, 0, 0.046 + FACE_OFFSET_Y, 0.08, false)).not.toBe(clean.skin);
});

it("yüz üçgeninin üç rengini de derinlik tamponunun RGBA sırasında karıştırır", () => {
  expect(facePixel(0xff0000, 0x00ff00, 0x0000ff, 0.25, 0.25, 1) >>> 0).toBe(0xff3f3f7f);
});
