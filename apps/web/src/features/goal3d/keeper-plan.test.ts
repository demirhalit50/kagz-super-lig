import { expect, it } from "vitest";
import { openFinish, planIntervention } from "./keeper-plan";
import type { ClipAction } from "./clip";

const shot = (z: number, changes: Partial<ClipAction> = {}): ClipAction => ({
  kind: "catch",
  side: "away",
  slot: 0,
  t: 10,
  saveOrigin: { x: 50, z: 0.2 },
  toward: { x: 50, z: 0.2 + z },
  reach: { height: 1.18, lateral: Math.abs(z) },
  ...changes,
});

it("müdahale mesafe, hız ve mevcut sonuca uyar; geri sarınca seçim değişmez", () => {
  const closeDown = { release: 9.9, step: 1 };
  const cases = [
    [shot(0), 21, 1.4, 0.15, "smother"],
    [shot(0), 21, 1.4, 0.85, "wrap"],
    [shot(0.18), 12, 0.45, 0.48, "reflex"],
    [shot(-0.51, { closeDown }), 4, 0.44, 0.8, "split"],
    [shot(1.6, { kind: "dive", parry: true }), 18, 0.7, 0.53, "palm"],
    [shot(-2.3, { kind: "dive", parry: true }), 21, 1.1, 0.82, "tip"],
    [shot(-1.52, { kind: "dive" }), 17, 0.82, 0.15, "collapse"],
    [shot(1.2, { followUp: true }), 5, 0.4, 0.15, "recover"],
  ] as const;
  for (const [a, d, dt, seed, style] of cases) {
    const snapshot = structuredClone(a);
    const r = planIntervention(a, d, dt, seed, false)!;
    expect(r.plan.style).toBe(style);
    expect(planIntervention(a, d, dt, seed, false)).toEqual(r);
    expect(a).toEqual(snapshot);
    expect(r.height).toBeGreaterThan(0);
    expect(r.height).toBeLessThan(2.2);
  }
  expect(planIntervention(shot(1, { kind: "concede" }), 15, 1, 0.5, false)).toBeUndefined();
  expect(planIntervention(shot(0), 15, 0, 0.5, false)).toBeUndefined();
});
it("iki kalede de adım ve uzanma toplamı aynı şut genişliğini karşılar", () => {
  for (const dir of [1, -1]) {
    const step = { offset: dir * 1.4, start: 0, hit: 1, end: 1.78 };
    const a = shot(step.offset, { kind: "dive", side: dir > 0 ? "away" : "home", sideStep: step });
    const p = planIntervention(a, 13, 0.78, 0.47, false)!.plan;
    expect(p.side).toBe(1);
    expect(p.span).toBeGreaterThan(0.9);
    expect(p.span + Math.abs(step.offset) * (1 - p.reachShare)).toBeCloseTo(1.4);
  }
});
it("kalecinin açık bıraktığı aralık dar ise hedef içeri kaymaz", () => {
  for (const s of [-1, 1]) {
    const z = openFinish(3.21 * s, 34 * s, 1.1 * s, 52.5 * s, 50 * s, -1.4 * s, 0.2);
    expect(z * s).toBeGreaterThan(1.85);
    expect(z * s).toBeLessThan(2.8);
    expect(openFinish(3.21 * s, 34 * s, 1.1 * s, 52.5 * s, 50 * s, 0.9 * s, 0.2)).toBe(3.21 * s);
  }
});
it("hızlı yer topunu göğse yükseltmez ve açıda ayakla kapatır", () => {
  const low = shot(0.25, { reach: { height: 0.17, lateral: 0.25 } });
  const split = shot(0.72, {
    reach: { height: 0.12, lateral: 0.72 },
    closeDown: { release: 9.9, step: 1 },
  });
  expect(planIntervention(low, 11, 0.42, 0.8, false)).toMatchObject({
    height: 0.17,
    plan: { style: "smother" },
  });
  expect(planIntervention(split, 6, 0.4, 0.8, false)?.plan.style).toBe("split");
});
