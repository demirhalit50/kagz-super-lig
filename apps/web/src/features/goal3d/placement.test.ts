import { expect, it } from "vitest";
import { finishTarget, finishHeight, saveStep, stepOffset, missTarget } from "./placement";
import { runOff } from "./shot-kinds";
import { drivePath, sendOut } from "./strike";

const pen = {
  seq: 11,
  release: 17.5,
  duration: 0.55,
  x: 41.5,
  z: 0,
  tx: 52.5,
  tz: 0,
  keeperX: 51,
  keeperZ: 0,
};

it("aynı vuruş tekrarlandığında iki kale için de kalecinin açık bıraktığı tarafı bulur", () => {
  for (const sign of [-1, 1]) {
    for (const keeperZ of [-1.75, 1.75]) {
      const aim = {
        ...pen,
        x: sign * pen.x,
        tx: sign * pen.tx,
        keeperX: sign * pen.keeperX,
        keeperZ,
      };
      const z = finishTarget(aim);
      expect(z).toBe(finishTarget({ ...aim }));
      expect(Math.sign(z)).toBe(-Math.sign(keeperZ));
      expect(Math.abs(z)).toBeGreaterThanOrEqual(2.86);
      expect(Math.abs(z)).toBeLessThanOrEqual(3.41);
    }
  }
});

it("simetrik penaltılarda iki yönü ve farklı yükseklikleri kullanır", () => {
  const sample = Array.from({ length: 60 }, (_, seq) => ({ ...pen, seq }));
  expect(new Set(sample.map((a) => Math.sign(finishTarget(a)))).size).toBe(2);
  const heights = sample.map((a) => finishHeight(a, 0.5));
  expect(Math.min(...heights)).toBeLessThan(0.4);
  expect(Math.max(...heights)).toBeGreaterThan(1.65);
  expect(Math.max(...heights)).toBeLessThan(2.2);
});

it("ulaşılamayan hız ve eksik veride kayıtlı konumu korur", () => {
  for (const bad of [{ duration: 0.2 }, { tx: 47 }, { keeperZ: NaN }, { tx: pen.x }])
    expect(finishTarget({ ...pen, ...bad })).toBe(pen.tz);
  expect(saveStep({ ...pen, duration: 0.3 })).toBe(0);
  expect(saveStep({ ...pen, keeperZ: 2 })).toBe(0);
});

it("kaleci ve top aynı adımla yana gider ve kayıtlı konuma döner", () => {
  const offset = saveStep({ ...pen, tx: 51, duration: 0.95 });
  const step = { start: 0.23, hit: 0.95, end: 1.73, offset };
  expect(Math.abs(offset)).toBeGreaterThan(1.22);
  expect(Math.abs(offset)).toBeLessThanOrEqual(1.48);
  expect(stepOffset(step, 0.1)).toBe(0);
  expect(stepOffset(step, 0.59)).toBeCloseTo(offset * 0.5);
  expect(stepOffset(step, 0.95)).toBeCloseTo(offset);
  expect(stepOffset(step, 1.02)).toBeCloseTo(offset);
  expect(stepOffset(step, 1.73)).toBe(0);
});

it("kaçan şutların bir bölümü üstten, kalanı yandan auta çıkar; kaleden geçen olmaz", () => {
  let over = 0;
  let near = 0;
  let wide = 0;
  for (let seq = 0; seq < 600; seq++) {
    const x = 28 + (seq % 20);
    const z = ((seq * 7) % 30) - 15;
    const shot = { seq, release: 40 + seq * 3.5, x, z, tx: 53.7, tz: seq % 2 ? 6.8 : -6.8 };
    const out = missTarget(shot, 1.4);
    expect(missTarget(shot, 1.4)).toEqual(out);
    const part = (52.5 - x) / (53.7 - x);
    const line = z + (out.z - z) * part;
    if (out.over) {
      over++;
      expect(Math.abs(line)).toBeLessThan(3.66);
      expect(out.height * part).toBeGreaterThan(2.6);
      expect(out.height).toBeLessThan(8.5);
    } else {
      expect(line * Math.sign(shot.tz)).toBeGreaterThan(3.9);
      if (Math.abs(line) < 5) near++;
      else wide++;
    }
  }
  expect(over / 600).toBeGreaterThan(0.3);
  expect(over / 600).toBeLessThan(0.5);
  expect(near).toBeGreaterThan(60);
  expect(wide).toBeGreaterThan(60);
});

it("üstten giden top filenin üstünden tribüne kadar sürer, sonra gözden kaybolur", () => {
  const path = drivePath(0, 1, 34, 0, 19.7, 2, 3.4, 1, 0, "rocket");
  sendOut(path, true);
  let last = runOff(path, 0)!;
  expect(last.height).toBeCloseTo(3.4);
  for (let k = 1; k < 169; k++) {
    const now = runOff(path, k / 100)!;
    expect(Math.abs(now.height - last.height)).toBeLessThan(0.12);
    // Filenin üstünden geçer.
    if (53.7 + now.travel < 55) expect(now.height).toBeGreaterThan(2.44);
    last = now;
  }
  expect(last.gone).toBe(true);
});
