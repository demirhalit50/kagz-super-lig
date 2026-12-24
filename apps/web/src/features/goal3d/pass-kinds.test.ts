import { describe, expect, it } from "vitest";
import { carryHandoff, firstTouch, meetStep, type TouchContext } from "./first-touch";
import { passSpot, type GroundPass } from "./ground-pass";
import { choosePass, passDrag, passHop, passProgress, type PassContext } from "./pass-kinds";

const pass: PassContext = {
  length: 9,
  speed: 6,
  turn: 0,
  pace: 2,
  nearest: 6,
  first: false,
  run: 0,
  seed: 0.5,
};
const touch: TouchContext = {
  facing: [1, 0],
  exit: [1, 0],
  rival: [-60, 0],
  space: 60,
  stride: 3,
  push: 0,
  foot: 1,
  cushion: 0.3,
  seed: 0.1,
};

describe("pas türü", () => {
  it("duruma göre seçilir", () => {
    expect(choosePass(pass)).toBe("inside");
    expect(choosePass({ ...pass, first: true })).toBe("wall");
    expect(choosePass({ ...pass, length: 18, speed: 9 })).toBe("driven");
    expect(choosePass({ ...pass, length: 34 })).toBe("long");
    expect(choosePass({ ...pass, turn: 0.9 })).toBe("outside");
    // Dış ayak yalnız vuran ayağın dış tarafına.
    expect(choosePass({ ...pass, turn: -0.9 })).toBe("inside");
  });
  it("topuk yalnız arkadaki yakın arkadaşa ve baskı yokken seyrek", () => {
    expect(choosePass({ ...pass, turn: 2.8, nearest: 1.8 })).toBe("heel");
    expect(choosePass({ ...pass, turn: 2.8 })).toBe("inside");
    expect(choosePass({ ...pass, turn: 2.8, nearest: 1.8, length: 20 })).not.toBe("heel");
  });
});

describe("yerden pasın topu", () => {
  it("uçlarını korur ve hep yavaşlar", () => {
    for (const drag of [0.1, 0.3, 0.5]) {
      expect(passProgress(0, drag, 0.026)).toBe(0);
      expect(passProgress(1, drag, 0.026)).toBeCloseTo(1);
      let last = Infinity;
      for (let i = 1; i <= 50; i++) {
        const v = passProgress(i / 50, drag, 0.026) - passProgress((i - 1) / 50, drag, 0.026);
        expect(v).toBeGreaterThan(0);
        expect(v).toBeLessThan(last);
        last = v;
      }
    }
  });
  it("uzun süren pas daha çok yavaşlar, saat ve varış değişmez", () => {
    expect(passDrag(20, 3, 0)).toBeGreaterThan(passDrag(20, 1.5, 0));
    const lane: GroundPass = {
      start: 10,
      end: 12,
      x: 1,
      z: 2,
      dx: 15,
      dz: -4,
      drag: 0.3,
      skid: 0.026,
      steps: [],
    };
    const [x, z] = passSpot(lane, 12, 1);
    expect(x).toBeCloseTo(16);
    expect(z).toBeCloseTo(-2);
  });
  it("sert pas alçalarak seker ve yere oturur", () => {
    const peak = (from: number, to: number) => {
      let top = 0;
      for (let t = from; t < to; t += 0.005) top = Math.max(top, passHop(0.12, t));
      return top;
    };
    const first = 2 * Math.sqrt((2 * 0.12) / 9.81);
    expect(peak(0, first)).toBeCloseTo(0.12, 2);
    expect(peak(first, 1)).toBeLessThan(0.04);
    expect(passHop(0.12, 1)).toBe(0);
    expect(passHop(undefined, 0.1)).toBe(0);
  });
});

describe("ilk dokunuş", () => {
  it("baskıda rakibe uzak yana döner", () => {
    // Rakip +y yanında (yaw azalan yön): gövde ters yana açılır.
    const a = firstTouch({ ...touch, rival: [0, 12], space: 12 });
    const b = firstTouch({ ...touch, rival: [0, -12], space: 12 });
    expect([a.how, b.how]).toEqual(["shield", "shield"]);
    expect(a.open).toBeCloseTo(-b.open);
    // yaw = atan2(x, y): yön [1,0] → π/2; açı azalınca +y'ye döner.
    const faced = Math.PI / 2 + a.open;
    expect(Math.cos(faced)).toBeLessThan(0);
  });
  it("dururken taban, çıkarken gövdeyi çıkış yönüne açar", () => {
    expect(firstTouch(touch).how).toBe("sole");
    const go = firstTouch({ ...touch, exit: [0.5, 0.87], push: 3, stride: 14, foot: 1 });
    expect(go.how).toBe("inside");
    expect(Math.cos(Math.PI / 2 + go.open)).toBeGreaterThan(0);
    expect(firstTouch({ ...touch, exit: [0.5, 0.87], push: 3, stride: 14, foot: -1 }).how).toBe(
      "outside",
    );
  });
  it("karşılama adımı ve sürmeye geçiş süreklidir", () => {
    expect(meetStep(-1)).toBe(0);
    expect(meetStep(0)).toBe(1);
    expect(meetStep(1.2)).toBe(0);
    expect(carryHandoff(0.3)).toBe(0);
    expect(carryHandoff(0.8)).toBe(1);
  });
});
