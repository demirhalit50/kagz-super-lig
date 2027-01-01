import { expect, it } from "vitest";
import { createNet } from "./goal-net";
import { faceDetailDistance, fieldScale, ResolutionPace, softwareScale } from "./resolution";
import { LEVELS, replayScale } from "./quality";

it("maç ve tekrar pencereleri standart ekranlarda da yüksek çözünürlükle açılır", () => {
  expect(fieldScale(960, 540, 1, false)).toBe(2);
  expect(fieldScale(1920, 1080, 1, false)).toBe(1.5);
  expect(fieldScale(3840, 2160, 1, false, 4)).toBe(1);
  expect(fieldScale(1280, 720, 1, true)).toBe(1.25);
  expect(replayScale(960, 540, 1, LEVELS[0]!)).toBeGreaterThan(1.5);
});
it("istikrarlı çizim 4K'ya çıkar, takılma bütçeyi düşürür, sekme beklemesi sayılmaz", () => {
  const pace = new ResolutionPace();
  let now = 1;
  const frames = (count: number, dt: number) => {
    for (let i = 0; i < count; i++) pace.sample((now += dt), false, 2, -1);
  };
  frames(470, 16);
  expect(pace.step).toBe(0);
  frames(50, 16);
  expect(fieldScale(1920, 1080, 1, false, pace.step)).toBe(2);
  frames(1, 3000);
  expect(pace.step).toBe(-1);
  frames(52, 40);
  expect(pace.step).toBe(0);
  frames(280, 40);
  expect(pace.step).toBe(2);
  frames(780, 16);
  expect(pace.step).toBe(1);
});
it("işlemci tamponu geçişte 1080p ile 720p arasında kalır", () => {
  const scales = [0, 1, 2].map((i) => softwareScale(1920, 1080, 1, i));
  expect(scales[0]).toBe(1);
  expect(scales[1]).toBeCloseTo(5 / 6);
  expect(scales[2]).toBeCloseTo(2 / 3);
});
it("yakınlaştırma baş ayrıntısını korur, geniş açıda ek maliyeti sınırlar", () => {
  expect(faceDetailDistance(540, 1, 18, false)).toBe(18);
  expect(faceDetailDistance(1080, 4, 18, false)).toBeCloseTo(28.8);
  expect(faceDetailDistance(2160, 8, 12, true)).toBe(26);
});
it("karşı kaleler aynı mipmap dokusunu paylaşır", () => {
  for (const low of [true, false]) {
    const map = createNet(1, low).mesh.material.map!;
    expect(map.image.width).toBe(low ? 256 : 512);
    expect(map.generateMipmaps).toBe(true);
    expect(createNet(-1, low).mesh.material.map).toBe(map);
  }
});
