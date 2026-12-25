import * as THREE from "three";
import { describe, expect, it } from "vitest";
import * as mock from "@/mocks/data";
import { describePlay, playFrame, trackOf } from "./play-track";
import { keeperKits } from "./players";
import { refereeAt } from "./referee";
import { refereeKit } from "./referee-kit";

describe("hakem", () => {
  const fixture = mock.fixturesWithScores().find((f) => f.score)!;
  const { events, lineups } = mock.matchDetail(fixture);
  const { frames } = mock.matchReplay(fixture);
  describePlay(frames, events, lineups);
  const { fouls } = trackOf(frames, 0.5);
  const at = (t: number) => refereeAt(frames, 0.5, fouls, playFrame(frames, t, 0.5)!.ball, t);

  it("faulden birkaç saniye sonra olay yerindedir, yönü ve kartı gösterir", () => {
    const calm = fouls.filter((v) => v.resume - v.t > 12);
    expect(calm.length).toBeGreaterThan(5);
    for (const foul of calm) {
      const there = at(foul.t + 4.6);
      expect(Math.hypot(there.x - foul.x, there.y - foul.y)).toBeLessThan(75);
      expect(at(foul.t + 1.5).point).toBeCloseTo(1);
      expect(at(foul.t - 0.1).point).toBe(0);
      expect(at(foul.t + 6).raise).toBe(foul.card ? 1 : 0);
    }
  });

  it("sahada kalır ve koşarak gider, ışınlanmaz", () => {
    let last = at(600);
    for (let t = 600.25; t < 2400; t += 0.25) {
      const p = at(t);
      expect(p.x).toBeGreaterThan(30);
      expect(p.x).toBeLessThan(1020);
      expect(p.y).toBeGreaterThan(10);
      expect(p.y).toBeLessThan(670);
      const speed = Math.hypot(p.x - last.x, p.y - last.y) * 4;
      expect(speed).toBeLessThan(80);
      last = p;
    }
  });

  it("forması iki takıma da benzemez", () => {
    const kit = (primary: string) => ({ primary, secondary: "#ffffff" });
    expect(refereeKit(kit("#ffffff"), kit("#d00000")).primary).toBe("#15171c");
    expect(refereeKit(kit("#111111"), kit("#d00000")).primary).not.toBe("#15171c");
    // Kaleciyle de karışmaz (sarı kaleci, sarı hakem olmasın).
    for (const [h, a] of [
      ["#111111", "#2ec4d6"],
      ["#5b2a1f", "#22c1d6"],
      ["#0b1f4d", "#1d8f4e"],
    ] as const) {
      const keepers = keeperKits(kit(h), kit(a));
      const own = new THREE.Color(refereeKit(kit(h), kit(a)).primary);
      for (const k of [keepers.home, keepers.away]) {
        const c = new THREE.Color(k.primary);
        expect(Math.hypot(c.r - own.r, c.g - own.g, c.b - own.b)).toBeGreaterThan(0.3);
      }
    }
  });
});
