import { describe, expect, it } from "vitest";
import {
  CHEER_SECONDS,
  cheerPose,
  fansCheer,
  MATE_CHEERS,
  mateCheer,
  SCORER_CHEERS,
  scorerCheer,
  wallPose,
  type CheerPose,
} from "./cheer";

const arms = (p: CheerPose) => [p.left.upper, p.left.fore, p.right.upper, p.right.fore].flat();
const apart = (a: CheerPose, b: CheerPose) =>
  Math.hypot(...arms(a).map((v, i) => v - arms(b)[i]!)) + Math.abs(a.kneel - b.kneel);

describe("sevinç duruşları", () => {
  it("her duruş hareketin her anında geçerlidir ve kendine özgüdür", () => {
    const all = [...SCORER_CHEERS, ...MATE_CHEERS];
    for (const cheer of all)
      for (let s = 0; s <= CHEER_SECONDS; s += 0.1) {
        const p = cheerPose(cheer, s, 0.3);
        expect(arms(p).every(Number.isFinite)).toBe(true);
        for (const dir of [p.left.upper, p.left.fore, p.right.upper, p.right.fore])
          expect(Math.hypot(...dir)).toBeGreaterThan(0.4);
        expect(p.hop).toBeGreaterThanOrEqual(0);
        expect(p.hop).toBeLessThan(0.5);
      }
    // Aynı anda iki farklı sevinç birbirine benzemez.
    for (const a of all)
      for (const b of all)
        if (a !== b)
          expect(apart(cheerPose(a, 1.3, 0.3), cheerPose(b, 1.3, 0.3))).toBeGreaterThan(0.2);
  });

  it("golcünün sevinci golün sırasıyla değişir; yalnızca yanındakiler sarılır", () => {
    expect(new Set([0, 1, 2, 3, 4, 5].map(scorerCheer)).size).toBe(SCORER_CHEERS.length);
    expect(scorerCheer(6)).toBe(scorerCheer(0));
    expect(mateCheer(3, true)).toBe("hug");
    const others = new Set([0, 1, 2, 3, 4, 5, 6].map((v) => mateCheer(v, false)));
    expect(others.has("hug")).toBe(false);
    expect(others.size).toBe(MATE_CHEERS.length - 1);
    expect(new Set([0, 1, 2, 3, 4, 5, 6].map(fansCheer)).size).toBeGreaterThan(4);
  });

  it("barajdaki dört oyuncu dört ayrı duruşla, farklı yükseklikte sıçrar", () => {
    const wall = [0, 1, 2, 3].map(wallPose);
    wall.forEach((a, i) =>
      wall.slice(i + 1).forEach((b) => expect(apart(a, b)).toBeGreaterThan(0.3)),
    );
    expect(new Set(wall.map((p) => p.hop)).size).toBeGreaterThan(2);
  });
});
