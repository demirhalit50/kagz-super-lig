import { expect, it } from "vitest";
import type { PositionFrame } from "@kagz/shared";
import { finishStyle, keeperCut, releaseLead, showCut } from "./finishing";
import { strikePlan } from "./technique";
import { drivePath } from "./strike";
import { ACTION_LEAD, type ClipAction } from "./clip";
import { shotBlocks } from "./defence";

const chance = {
  position: "ST",
  foot: 1,
  range: 8,
  distance: 8,
  height: 0.83,
  power: 0.92,
  speed: 3.2,
  lateral: 0,
  offset: 0,
  angle: 0.38,
  nearest: 1.8,
  freeKick: false,
  penalty: false,
  seed: 0.33,
  duration: 0.55,
};
it("aynı topu santrfor çabuk çıkarır, kanat iç ayakla, hızlı koşucu güçlü vurur", () => {
  expect(finishStyle(chance)).toBe("quick");
  expect(finishStyle({ ...chance, position: "RW" })).toBe("guide");
  const hard = { ...chance, speed: 5.2, position: "CM" };
  expect(finishStyle(hard)).toBe("power");
  expect(strikePlan(hard).back).toBeGreaterThan(strikePlan(chance).back);
  expect(finishStyle({ ...chance, penalty: true })).toBeUndefined();
  expect(finishStyle({ ...chance, keeper: { gap: 5, off: 3, side: 0.5 }, duration: 0.68 })).toBe(
    "lift",
  );
});
function frame(t: number): PositionFrame {
  const home = Array(22).fill(200),
    away = Array(22).fill(300);
  home[2] = 945;
  home[3] = 340;
  away[0] = 1030;
  away[1] = 350;
  return { t, home, away, ball: [950, 340] };
}
it("sadece kontrol edilmiş top erken çıkar, hızlı uçuş ve kaleci saati korunur", () => {
  const at = (t: number) => ({ ...frame(t), ball: [t > 3 ? 1050 : 950, 340] as [number, number] });
  const lead = releaseLead(at, "home", 1, 3, 3.42, "ST");
  expect(lead).toBeGreaterThan(0.15);
  expect(10 / (0.42 + lead)).toBeGreaterThanOrEqual(14.99);
  expect(releaseLead((t) => ({ ...at(t), ballHeight: 9 }), "home", 1, 3, 3.42)).toBe(0);
  expect(releaseLead(at, "home", 1, 3, 4)).toBe(0);
});
it("kaleciye karşı dokunuş iki uçta kayda döner, boşluğu yoksa yapılmaz", () => {
  const frames = Array.from({ length: 14 }, (_, i) => frame(i / 2));
  const cut = keeperCut(frames, 0.5, "home", 1, 5)!;
  expect(cut.sign).toBe(-1);
  const out = frame(3);
  showCut(cut, out, (cut.start + cut.end) / 2);
  expect(out.ball[1]).toBeLessThan(330);
  expect(out.home[3]).toBeCloseTo(out.ball[1]);
  const end = frame(4);
  showCut(cut, end, cut.end);
  expect(end).toEqual(frame(4));
  for (const f of frames) {
    f.away[2] = 950;
    f.away[3] = 329;
  }
  expect(keeperCut(frames, 0.5, "home", 1, 5)).toBeUndefined();
});
it("blok biçimi gerçek uçuşun savunmacıyı geçtiği yükseklikten gelir", () => {
  const frames = Array.from({ length: 12 }, (_, i) => frame(i / 2));
  for (const f of frames) {
    f.away[2] = 1010;
    f.away[3] = 342;
  }
  const block = (height: number) => {
    const drive = drivePath(3, 3.5, 42.5, 0, 10, 0, height, 1, 0, "low");
    const a: ClipAction = {
      t: 3 - ACTION_LEAD.strike,
      kind: "strike",
      slot: 1,
      side: "home",
      target: { time: 3.5, height },
      launch: { x: 42.5, z: 0, dx: 10, dz: 0 },
      drive,
    };
    return shotBlocks(a, frames, 0.5)[0];
  };
  expect(block(0.2)?.shield).toBe("foot");
  expect(block(1.6)?.shield).toBe("body");
  expect(block(2.7)?.shield).toBe("jump");
  expect(block(4.8)).toBeUndefined();
});
