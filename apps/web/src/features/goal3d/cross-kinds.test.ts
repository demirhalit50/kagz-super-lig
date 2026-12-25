import { describe, expect, it } from "vitest";
import * as mock from "@/mocks/data";
import {
  chooseCross,
  FLIGHTS,
  loftCurve,
  loftHeight,
  loftSpin,
  type CrossContext,
  type Loft,
} from "./cross-kinds";
import { describePlay, legSpot, playFrame, trackOf } from "./play-track";

const wing: CrossContext = {
  cross: true,
  depth: 12,
  wide: 28,
  targetDepth: 9,
  targetWide: 1,
  distance: 28,
  aerial: true,
  seed: 0.62,
};

describe("orta türü", () => {
  it("duruma göre seçilir", () => {
    expect(chooseCross(wing)).toBe("outswing");
    expect(chooseCross({ ...wing, depth: 4 })).toBe("inswing");
    expect(chooseCross({ ...wing, seed: 0.8 })).toBe("inswing");
    expect(chooseCross({ ...wing, depth: 34 })).toBe("early");
    expect(chooseCross({ ...wing, targetWide: 5, distance: 23, seed: 0.3 })).toBe("driven");
    expect(chooseCross({ ...wing, targetWide: -8, seed: 0.3 })).toBe("float");
    expect(chooseCross({ ...wing, depth: 5, aerial: false, distance: 20 })).toBe("cutback");
    expect(chooseCross({ ...wing, seed: 0.95, distance: 25 })).toBe("trivela");
    const deep = { ...wing, cross: false, depth: 60, targetDepth: 52 };
    expect(chooseCross({ ...deep, targetWide: -25, distance: 54 })).toBe("switch");
    expect(chooseCross({ ...deep, targetDepth: 12, targetWide: 20, distance: 49 })).toBe("long");
  });
});

describe("havadan uçuş", () => {
  const { frames } = mock.matchReplay(mock.fixturesWithScores().find((f) => f.score)!);
  const fixture = mock.fixturesWithScores().find((f) => f.score)!;
  const { events, lineups } = mock.matchDetail(fixture);
  describePlay(frames, events, lineups, true);
  const lofts = trackOf(frames, 0.5).legs.filter((l) => l.loft);

  it("iki ucu ve saati kayıttaki gibidir, arada gözle görülür açılır", () => {
    expect(lofts.length).toBeGreaterThan(80);
    let straight = 0;
    for (const leg of lofts) {
      const { a, b } = leg;
      expect(legSpot(leg, a.t)).toEqual([a.x, a.y]);
      const [x, y] = legSpot(leg, b.t);
      expect(Math.hypot(x - b.x, y - b.y)).toBeLessThan(1e-6);
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      let off = 0;
      for (let u = 0; u <= 1; u += 0.02) {
        const [px, py] = legSpot(leg, a.t + u * leg.travel);
        off = Math.max(off, Math.abs((px - a.x) * (b.y - a.y) - (py - a.y) * (b.x - a.x)) / length);
        // Çizgiden çıkan top düdüksüz oyuna dönmez.
        expect(px).toBeGreaterThan(Math.min(0, a.x, b.x) - 1);
        expect(px).toBeLessThan(Math.max(1050, a.x, b.x) + 1);
        expect(py).toBeGreaterThan(Math.min(0, a.y, b.y) - 1);
        expect(py).toBeLessThan(Math.max(680, a.y, b.y) + 1);
      }
      expect(off).toBeLessThanOrEqual(10 * FLIGHTS[leg.loft!.kind].most + 0.5);
      if (leg.loft!.kind !== "cutback" && off < 8) straight++;
    }
    expect(straight / lofts.length).toBeLessThan(0.03);
  });

  it("yüksekliği ve yönü sürekli değişir, yerin altına inmez", () => {
    for (const leg of lofts) {
      let last = loftHeight(leg, leg.a.t);
      for (let t = leg.a.t; t <= leg.b.t; t += 0.02) {
        const h = loftHeight(leg, t);
        expect(h).toBeGreaterThanOrEqual(0);
        expect(Math.abs(h - last)).toBeLessThan(0.65);
        last = h;
      }
      const { reach } = leg.loft!;
      const slope = (s: number) =>
        (loftCurve(leg.loft!, s + 1e-5) - loftCurve(leg.loft!, s - 1e-5)) / 2e-5;
      // Sekmede dönüş yolu yalnız kavisin içine doğru, en çok birkaç derece kırar.
      const kink = slope(reach + 1e-4) - slope(reach - 1e-4);
      if (leg.loft!.keep) {
        expect(kink * Math.sign(leg.loft!.bend)).toBeLessThan(0.002);
        expect(Math.abs(kink)).toBeLessThan(0.25);
      } else expect(kink).toBeCloseTo(0, 2);
    }
  });

  it("geri sarınca aynı kavis, dönüş kavisin yönünde", () => {
    const leg = lofts[3]!;
    const t = (leg.a.t + leg.b.t) / 2;
    const first = playFrame(frames, t);
    playFrame(frames, t + 40);
    expect(playFrame(frames, t)).toEqual(first);
    const spin = (kind: Loft["kind"], bend: number) => loftSpin({ kind, bend }, 1).side;
    expect(spin("inswing", 0.1)).toBeGreaterThan(0);
    expect(spin("outswing", -0.1)).toBeLessThan(0);
  });
});
