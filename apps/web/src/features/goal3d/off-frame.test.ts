import { describe, expect, it } from "vitest";
import { netImpact } from "./goal";
import { catchBall, POST_Z } from "./goal-net";
import {
  glance,
  IN_OFF_SHARE,
  inOffFrame,
  backOff,
  ontoPost,
  SAVED_ONTO_POST_SHARE,
} from "./off-frame";
import type { ClipAction } from "./clip";

const shot = { x: 38, z: -4, tx: 52.5, keeperX: 51.5, keeperZ: 0 };

describe("direkten gol ve direğe çelinen top", () => {
  it("direğe çelinen top önce sahaya seker, sonra çizgi dışına döner", () => {
    expect(backOff(0)).toBe(0);
    expect(backOff(0.35)).toBeGreaterThan(1);
    expect(backOff(1.1)).toBe(0);
  });

  it("oran azdır, aynı şut hep aynı sonucu verir", () => {
    let goals = 0,
      saves = 0;
    const parts = new Set<string>();
    for (let seq = 0; seq < 20000; seq++) {
      const hit = inOffFrame(seq, shot, 3);
      expect(inOffFrame(seq, shot, 3)).toEqual(hit);
      if (hit) {
        goals++;
        parts.add(hit.part);
      }
      if (ontoPost(seq, 51, 2.6, 0.8)) saves++;
    }
    expect(goals / 20000).toBeCloseTo(IN_OFF_SHARE, 2);
    expect(saves / 20000).toBeCloseTo(SAVED_ONTO_POST_SHARE, 2);
    expect(parts).toEqual(new Set(["post", "bar"]));
  });

  it("direkten seken top kaleye girer ve ağda durur, dışarı çıkmaz", () => {
    for (const part of ["post", "bar"] as const)
      for (const z of part === "post" ? [-3.52, 3.52] : [-2, 0, 2.5]) {
        const at = [0, part === "bar" ? 2.3 : 0.9, z] as const;
        const run = catchBall({
          at,
          speed: glance(part, [28, 0, Math.sign(z) * 6], z),
          force: 0.3,
        });
        for (let t = 0.03; t < 5; t += 0.05) {
          const b = run.ball(t);
          expect(b[0]).toBeGreaterThan(0.05);
          expect(Math.abs(b[2])).toBeLessThan(POST_Z + 1.2);
        }
        // Yan direkten karşı yana, üst direkten yere gider.
        if (part === "post") expect(run.ball(0.2)[2] * Math.sign(z)).toBeLessThan(2.7);
        else expect(run.ball(0.2)[1]).toBeLessThan(1.4);
      }
  });

  it("direkten giren golde kale titrer bilgisi ağla birlikte gelir", () => {
    const goal: ClipAction = {
      t: 9.6,
      side: "away",
      slot: 0,
      kind: "concede",
      lineAt: 10,
      frame: "post",
      reach: { height: 0.8, lateral: 2 },
      flight: {
        x: 38,
        z: -4,
        dx: 14.5,
        dz: 7.52,
        drive: 0,
        curl: 0,
        extra: 0,
        deflection: 0,
        release: 9.3,
        end: 10,
      },
    };
    expect(netImpact([goal], 10.1)?.frame).toBe("post");
    expect(netImpact([{ ...goal, frame: undefined }], 10.1)?.frame).toBeUndefined();
  });
});
