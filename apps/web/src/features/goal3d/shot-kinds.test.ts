import { expect, it } from "vitest";
import {
  chooseKind,
  clearLane,
  fairBend,
  flightLift,
  followArc,
  RUN_OFF,
  runOff,
  shotSeed,
  STYLES,
  type StrikeContext,
  type StrikeKind,
} from "./shot-kinds";
import { shotSteps, approachPlan } from "./shot-steps";
import { driveHeight, drivePath, drivePosition } from "./strike";
import { strikePlan } from "./technique";

const open: StrikeContext = {
  foot: -1,
  power: 1,
  distance: 14,
  height: 1,
  freeKick: false,
  penalty: false,
  speed: 2,
  lateral: 0,
  offset: 0,
  nearest: 4,
  angle: 0.2,
  duration: 1,
  seed: 0.9,
};
const KINDS = Object.keys(STYLES) as StrikeKind[];

it("türü mesafe, tempo, kaleci ve duran top durumundan seçer", () => {
  const pick = (c: Partial<StrikeContext>) => chooseKind({ ...open, ...c }, 0);
  expect(pick({})).toBe("instep");
  expect(pick({ seed: 0.2 })).toBe("placed");
  expect(pick({ distance: 5 })).toBe("tap");
  // Blokta biten kısa yol, kaleye uzak şutu dokunuşa çevirmez.
  expect(pick({ distance: 3, range: 22 })).toBe("instep");
  expect(pick({ distance: 26 })).toBe("knuckle");
  expect(pick({ distance: 22, freeKick: true, seed: 0.7 })).toBe("curl");
  expect(pick({ distance: 22, freeKick: true, seed: 0.4 })).toBe("leaf");
  expect(pick({ distance: 22, freeKick: true, seed: 0.95 })).toBe("trivela");
  expect(pick({ distance: 22, freeKick: true, seed: 0.1 })).toBe("knuckle");
  expect(pick({ keeper: { gap: 7, off: 5, side: 0.4 } })).toBe("chip");
  // Kaleci çizgisindeyken ya da hattın dışındayken aşırtma yok.
  expect(pick({ keeper: { gap: 14, off: 0.5, side: 0.4 } })).toBe("instep");
  expect(pick({ keeper: { gap: 7, off: 5, side: 4 } })).toBe("instep");
  expect(chooseKind({ ...open, nearest: 1 }, 0.8)).toBe("toe");
  expect(shotSeed(3, 4, 5)).toBe(shotSeed(3, 4, 5));
});

it.each(KINDS)("%s: uçlar sabit, top yerin altına girmez, yol kopmaz", (kind) => {
  const foot = 1;
  const p = drivePath(2, 3.2, 28, -4, 24.5, 6, 1.1, 1, foot * STYLES[kind].arc, kind);
  expect(drivePosition(p, 2, 1)).toEqual([28, -4]);
  expect(drivePosition(p, 3.2, 1)[0]).toBeCloseTo(52.5);
  expect(drivePosition(p, 3.2, 1)[1]).toBeCloseTo(2);
  expect(driveHeight(p, 3.2)).toBeCloseTo(1.1);
  let last = drivePosition(p, 2, 1),
    y = 0;
  for (let k = 1; k <= 240; k++) {
    const t = 2 + k / 200;
    const at = drivePosition(p, t, 1),
      h = driveHeight(p, t);
    expect(h).toBeGreaterThanOrEqual(0);
    expect(Math.hypot(at[0] - last[0], at[1] - last[1])).toBeLessThan(0.24);
    expect(Math.abs(h - y)).toBeLessThan(0.15);
    last = at;
    y = h;
  }
});

it("plase ve falso belirgin açılır, ölü yaprak sonda düşer, aşırtma kalecinin üstünden geçer", () => {
  const side = (kind: StrikeKind) => {
    const p = drivePath(0, 1.2, 0, 0, 20, 0, 1, 1, STYLES[kind].arc, kind);
    let most = 0;
    for (let k = 0; k <= 60; k++) most = Math.max(most, Math.abs(drivePosition(p, k / 50, 1)[1]));
    return most;
  };
  expect(side("instep")).toBeLessThan(0.3);
  expect(side("placed")).toBeGreaterThan(1.3);
  expect(side("curl")).toBeGreaterThan(side("placed"));
  const knuckle = drivePath(0, 1.2, 0, 0, 25, 0, 0.8, 1, 0, "knuckle");
  const tail = [0.8, 1, 1.2].map((t) => driveHeight(knuckle, t));
  expect(tail[0]! - tail[1]!).toBeGreaterThan(0.2);
  expect(tail[1]! - tail[2]!).toBeGreaterThan(1.5 * (tail[0]! - tail[1]!));
  const chip = drivePath(0, 1, 0, 0, 14, 0, 1, 0.8, 0, "chip");
  expect(Math.max(...[0.4, 0.5, 0.6].map((t) => driveHeight(chip, t)))).toBeGreaterThan(2.8);
});

it("kavis golü ve autu değiştirmez, gövdelerin arasından geçen payı seçer", () => {
  // Köşeye giden gol: en çok açılan yerde bile çizgiyi direğin içinde geçer.
  const at = (bend: number, z: number, dz: number) => {
    const p = drivePath(0, 1, 35, z, 19, dz, 1, 1, bend);
    for (let k = 0; k <= 2000; k++) {
      const [x, side] = drivePosition(p, k / 2000, 1);
      if (x >= 52.5) return Math.abs(side);
    }
    return NaN;
  };
  for (const bend of [-0.09, 0.09]) {
    expect(at(fairBend(35, 0, 19, 3.55, bend), 0, 3.55)).toBeLessThan(3.66);
    expect(at(fairBend(35, 0, 19, 4.4, bend), 0, 4.4)).toBeGreaterThan(3.66);
  }
  // Çizgiye çok yakından auta giden top direğin dışından dolaşır.
  const wide = fairBend(49, 1, 4.8, 5.8, 0, true);
  const p = drivePath(0, 1, 49, 1, 4.8, 5.8, 1, 1, wide);
  let k = 0;
  while (drivePosition(p, k / 500, 1)[0] < 52.5) k++;
  expect(drivePosition(p, k / 500, 1)[1]).toBeGreaterThan(3.66);
  expect(clearLane(0.08, false, () => 0)).toBe(0.08);
  expect(clearLane(0.08, false, (b) => (b > 0.06 ? 1 : 0))).toBeLessThan(0.06);
});

it("destek ayağı topun yanında durur, temasta kaymaz; takip türün boyuna uyar", () => {
  for (const [context, kind] of [
    [{}, "instep"],
    [{ seed: 0.2 }, "placed"],
    [{ distance: 26 }, "knuckle"],
    [{ distance: 5 }, "tap"],
  ] as const) {
    const plan = strikePlan({ ...open, ...context });
    expect(plan.kind).toBe(kind);
    const path = approachPlan(1.6, 0.4, false, plan);
    const hold = [-0.17, -0.1, 0, 0.06].map((t) => shotSteps(path, plan, t, false).support);
    for (const s of hold) {
      expect(Math.abs(s.u)).toBeGreaterThan(0.2);
      expect(Math.abs(s.u)).toBeLessThan(0.28);
      expect(Math.hypot(s.u - hold[0]!.u, s.z - hold[0]!.z)).toBeLessThan(0.012);
    }
  }
  expect(followArc(STYLES.instep).height).toBeGreaterThan(3 * followArc(STYLES.knuckle).height);
});

it("auta giden top kesintisiz sürer, panoyu geçmez ve kayda karışır", () => {
  const path = drivePath(0, 1, 34, 0, 19.7, 6.8, 1.4, 1, 0);
  let last = runOff(path, 0)!;
  expect(last.travel).toBe(0);
  expect(last.height).toBeCloseTo(1.4);
  for (let k = 1; k < RUN_OFF * 100; k++) {
    const now = runOff(path, k / 100)!;
    expect(Math.abs(now.travel - last.travel)).toBeLessThan(0.18);
    expect(Math.abs(now.height - last.height)).toBeLessThan(0.08);
    expect(now.height).toBeGreaterThanOrEqual(0);
    expect(53.7 + (now.travel * 19.7) / Math.hypot(19.7, 6.8)).toBeLessThan(58.6);
    last = now;
  }
  expect(last.weight).toBeLessThan(0.01);
  expect(runOff(path, RUN_OFF)).toBeNull();
});

it("sert, plase ve üst falsolu şutlar aynı koşulda bile tek tipe düşmez", () => {
  const base = {
    foot: 1,
    power: 0.95,
    distance: 19,
    range: 19,
    height: 1.6,
    freeKick: false,
    penalty: false,
    speed: 3,
    lateral: 0,
    offset: 0,
    nearest: 4,
    angle: 0.35,
  };
  const kinds = new Set<string>();
  for (let seed = 0; seed < 1; seed += 0.05) {
    kinds.add(chooseKind({ ...base, seed }, 0.2));
    kinds.add(chooseKind({ ...base, height: 0.9, angle: 0.05, seed }, 0.2));
  }
  for (const kind of ["finesse", "rocket", "dip", "instep"]) expect(kinds).toContain(kind);
});

it("panenka yalnızca kaleci yatınca ve yavaş penaltıda; top ortadan yükselip iner", () => {
  const penalty = {
    foot: 1,
    power: 0.7,
    distance: 11,
    height: 1,
    freeKick: false,
    penalty: true,
    speed: 0,
    lateral: 0,
    offset: 0,
    nearest: 9,
    angle: 0.03,
    seed: 0.2,
  };
  const beaten = { gap: 11, off: 0, side: 2 };
  expect(chooseKind({ ...penalty, keeper: beaten }, 0)).toBe("panenka");
  expect(chooseKind(penalty, 0)).not.toBe("panenka");
  expect(flightLift("dip", 1, 0.6)).toBeGreaterThan(flightLift("instep", 1, 0.6));
});

it("altıpasta boş kaleye dokunuş ile baskıdaki bitirişi ayırır", () => {
  const near = { ...open, distance: 5.7, range: 5.2, seed: 0.45 };
  expect(chooseKind({ ...near, range: 1.8 }, 0)).toBe("tap");
  expect(chooseKind({ ...near, height: 1.8 }, 0.6)).toBe("instep");
  expect(chooseKind({ ...near, height: 0.3 }, 0.5)).toBe("low");
  expect(chooseKind(near, 0.1)).toBe("placed");
  expect(chooseKind({ ...near, angle: 0.45, lateral: 2, offset: 0.15 }, 0.3)).toBe("outside");
});
