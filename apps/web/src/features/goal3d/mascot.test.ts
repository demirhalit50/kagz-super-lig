import { describe, expect, it } from "vitest";
import { MASCOT_ANIMALS } from "@kagz/shared";
import { withMascots, type Shot } from "./director";
import { JOY, MASCOT_Z, mascotAt } from "./mascot-act";
import { mascotGeometry } from "./mascot-body";
import { mascotLook } from "./mascot-heads";
import { mainColor, outline, pillow } from "./mascot-image";

const quiet = { cheerT: null, cheerSide: null };
const white = [1, 1, 1] as const;

describe("maskotun hareketi", () => {
  it("kendi tribününün önünde kalır, kulübeye ve köşeye girmez, ışınlanmaz", () => {
    for (const side of ["home", "away"] as const) {
      const sign = side === "home" ? -1 : 1;
      let last = mascotAt(side, 0, quiet);
      for (let t = 0.1; t < 400; t += 0.1) {
        const m = mascotAt(side, t, quiet);
        expect(m.z).toBe(MASCOT_Z);
        expect(m.x * sign).toBeGreaterThan(22);
        expect(m.x * sign).toBeLessThan(45);
        expect(Math.abs(m.x - last.x)).toBeLessThan(0.2);
        const turn = Math.atan2(Math.sin(m.yaw - last.yaw), Math.cos(m.yaw - last.yaw));
        expect(Math.abs(turn)).toBeLessThan(0.8);
        expect(Math.abs(m.pose.upperL[1] - last.pose.upperL[1])).toBeLessThan(0.95);
        last = m;
      }
    }
  });

  it("takımı atınca kolları havada zıplar, yiyince elleri başında durur; aynı an hep aynıdır", () => {
    const cue = { cheerT: 100, cheerSide: "home" as const };
    let top = 0;
    let low = 0;
    for (let t = 105; t < 107; t += 0.05) {
      top = Math.max(top, mascotAt("home", t, cue).pose.hop);
      low = Math.max(low, mascotAt("away", t, cue).pose.hop);
    }
    expect(top).toBeGreaterThan(0.35);
    expect(low).toBeLessThan(0.01);
    expect(mascotAt("away", 103, cue).pose.upperL[1]).toBeGreaterThan(0.5);
    const after = 100 + JOY + 4;
    expect(mascotAt("home", after, cue)).toEqual(mascotAt("home", after, quiet));
    // Sevincin ve üzüntünün sonunda olağan gezintiye sıçramadan döner.
    for (const side of ["home", "away"] as const)
      for (let t = 100; t < after; t += 0.05)
        expect(Math.abs(mascotAt(side, t + 0.05, cue).x - mascotAt(side, t, cue).x)).toBeLessThan(
          0.25,
        );
  });
});

describe("maskotun bedeni", () => {
  it("16 hayvanın hepsi kurulur, ayakları yerde, boyları insan boyunu biraz geçer", () => {
    const seen = new Set<number>();
    for (const animal of MASCOT_ANIMALS) {
      const { body, shirt } = mascotGeometry(
        mascotLook(animal),
        { shorts: white, socks: white, boots: white },
        true,
      );
      body.computeBoundingBox();
      const { min, max } = body.boundingBox!;
      expect(min.y).toBeGreaterThan(-0.02);
      expect(max.y).toBeGreaterThan(1.85);
      expect(max.y).toBeLessThan(2.35);
      const w = body.getAttribute("skinWeight");
      for (let i = 0; i < w.count; i += 37)
        expect(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i)).toBeCloseTo(1, 4);
      expect(shirt.getAttribute("position").count).toBeGreaterThan(300);
      seen.add(body.getAttribute("position").count);
    }
    expect(seen.size).toBe(MASCOT_ANIMALS.length);
  });

  it("yüklenen görselin dış çizgisi yastık gibi şişer: ortası kalın, kenarı ince", () => {
    const n = 48;
    const alpha = Array.from({ length: n * n }, (_, i) =>
      Math.hypot((i % n) - 23.5, Math.floor(i / n) - 23.5) < 15 ? 255 : 0,
    );
    const field = outline(alpha, n);
    expect(field[24 * n + 24]).toBeLessThan(-0.2);
    expect(field[0]).toBeGreaterThan(0.1);
    const g = pillow(field, n, 0.05);
    g.computeBoundingBox();
    expect(g.boundingBox!.max.z).toBeGreaterThan(0.15);
    expect(g.boundingBox!.max.x).toBeLessThan(0.42);
    const [r, , b] = mainColor([200, 30, 40, 255, 200, 30, 40, 255, 10, 10, 10, 255]);
    expect(r).toBeGreaterThan(b * 4);
  });
});

it("maskotu olmayan kulüpte golde sevinç sürer, duraklama planı kalkar", () => {
  const shots: Shot[] = [
    { kind: "mascot", from: 1, until: 5, side: "home", slot: 9 },
    { kind: "mascot", from: 9, until: 14, side: "away" },
  ];
  expect(withMascots(shots, { home: true, away: true })).toEqual(shots);
  expect(withMascots(shots, { home: false, away: false })).toEqual([
    { kind: "party", from: 1, until: 5, side: "home", slot: 9 },
  ]);
});
