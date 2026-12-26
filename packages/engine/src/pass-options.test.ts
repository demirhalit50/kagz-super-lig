import { DEFAULT_INSTRUCTIONS } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { openPlayReceiver, staysBack, runSkill, deliverySkill } from "./pass-options";
import { openLane, supportDistance, throughDistance } from "./space-run";
import { Rng } from "./rng";
import { makeBalancedTeams } from "./test-helpers";
import { attackSpot, buildTeam, pickReceiver } from "./team";
import { zoneCenter, zoneKey, zoneNearest } from "./zones";

const short = { ...DEFAULT_INSTRUCTIONS, passingStyle: 1, tempo: 5 };
const through = { ...DEFAULT_INSTRUCTIONS, finalThird: "throughBall" as const };
const [home, away] = makeBalancedTeams("pas-alan", 2);
const zone = { band: 2, lane: 1 } as const;
const team = () => buildTeam(home!, "home");
const opp = buildTeam(away!, "away");
describe("Verkaç ve ara pası", () => {
  it("kısa oyunda duvarı seçme ağırlığını artırır, aynı sayıda kura çeker", () => {
    const a = team();
    a.ins = short;
    const rng = new Rng("pas"),
      base = new Rng("pas");
    const weights = a.attackWeights[zoneKey(zone)]!;
    const previous = weights.slice(1, 9).indexOf(Math.max(...weights.slice(1, 9))) + 1;
    let count = 0,
      plain = 0;
    for (let i = 0; i < 1000; i++) {
      if (openPlayReceiver(a, opp, zone, zone, 9, previous, false, rng) === previous) count++;
      if (pickReceiver(a, zone, base, 9) === previous) plain++;
    }
    expect(rng.next()).toBe(base.next());
    expect(count).toBeGreaterThan(plain);
    expect(count).toBeLessThan(1000);
  });
  it("kısa pas uzaktaki arkadaşa daha seyrek gider, kura sayısı değişmez", () => {
    const a = team();
    const [x, y] = zoneCenter(zone);
    const metres = (i: number) => {
      const [u, v] = attackSpot(a, i, x);
      return Math.hypot((u - x) * 105, (v - y) * 68);
    };
    const mean = (pick: (rng: Rng) => number) => {
      const rng = new Rng("uzak");
      let sum = 0;
      for (let i = 0; i < 3000; i++) sum += metres(pick(rng));
      return { mean: sum / 3000, next: rng.next() };
    };
    const now = mean((rng) => openPlayReceiver(a, opp, zone, zone, 7, -1, false, rng));
    const plain = mean((rng) => pickReceiver(a, zone, rng, 7));
    expect(now.mean).toBeLessThan(plain.mean - 0.5);
    expect(now.next).toBe(plain.next);
  });
  it("topu tut geçişinde veya önceki pas yokken iade zorlamaz", () => {
    const a = team();
    a.ins = { ...short, transition: "hold" };
    for (const previous of [-1, 6]) {
      const rng = new Rng("tut"),
        base = new Rng("tut");
      // Alıcı ağırlığı mesafeden etkilenir ama önceki pasın sahibine ek pay yoktur.
      for (let i = 0; i < 100; i++)
        expect(openPlayReceiver(a, opp, zone, zone, 7, previous, true, rng)).toBe(
          openPlayReceiver(a, opp, zone, zone, 7, -1, true, base),
        );
    }
    expect(staysBack(short, { positioning: "holdPosition" }, { x: 0.5, y: 0.5 })).toBe(true);
    expect(staysBack({ ...through, fullBackRuns: "stay" }, undefined, { x: 0.25, y: 0.91 })).toBe(
      true,
    );
  });
  it("önü kapanınca rakibin zıt tarafındaki aralığa koşar, yön değişince saha aynalanır", () => {
    const r = { x: 52, y: 34, dir: 1, fromX: 62, fromY: 24, skill: 0.9, range: 10, through: false };
    const [x, y] = openLane(r, [
      [62, 34, true],
      [60, 29, true],
    ]);
    expect(y).toBeGreaterThan(34);
    const [mx, my] = openLane({ ...r, x: 53, fromX: 43, fromY: 44, dir: -1 }, [
      [43, 34, true],
      [45, 39, true],
    ]);
    expect(x + mx).toBeCloseTo(105);
    expect(y + my).toBeCloseTo(68);
    expect(supportDistance(short, undefined, 0.9, true, false)).toBeGreaterThan(
      supportDistance({ ...short, tempo: 2 }, undefined, 0.25, false, false),
    );
  });
  it("görüş, pas kalitesi ve koşu becerisi arttıkça topu daha ileri ister", () => {
    const a = team().attrs[7]!;
    const strong = {
      ...a,
      technical: { ...a.technical, passing: 20 },
      mental: { ...a.mental, vision: 20, positioning: 20, decisions: 20, workRate: 20 },
      physical: { ...a.physical, pace: 20 },
    };
    const high = throughDistance(through, 14, 0.61, deliverySkill(strong), runSkill(strong), false);
    expect(high).toBeGreaterThan(
      throughDistance(through, 14, 0.61, deliverySkill(a), runSkill(a), false),
    );
    expect(throughDistance(through, -10, 0.61, 1, 1, false)).toBe(0);
    expect(throughDistance(through, 12, 0.2, 1, 1, false)).toBe(0);
    expect(throughDistance({ ...through, transition: "hold" }, 12, 0.7, 1, 1, true)).toBe(0);
  });
});

describe("Açık oyunda pası karşılama", () => {
  it("kısa sürede hücum bandına yetişebilen koşuyu arar, ek kura tüketmez", () => {
    const a = team();
    const to = { band: 3, lane: 1 } as const;
    const x = zoneCenter(zone)[0];
    function run(seconds?: number) {
      const rng = new Rng("koşu");
      let metres = 0;
      for (let n = 0; n < 1000; n++) {
        const i = openPlayReceiver(a, opp, zone, to, 7, -1, false, rng, seconds);
        const [u, v] = attackSpot(a, i, x);
        const [tx, ty] = zoneNearest(to, u, v);
        metres += Math.sqrt(((tx - u) * 105) ** 2 + ((ty - v) * 68) ** 2);
      }
      return { distance: metres / 1000, next: rng.next() };
    }
    const restart = run(),
      early = run(2.5),
      patient = run(5);
    expect(early.next).toBe(restart.next);
    expect(patient.next).toBe(restart.next);
    expect(early.distance).toBeLessThan(patient.distance);
    expect(early.distance).toBeLessThan(restart.distance);
  });
  it("son bantta şut adayını değiştirmez", () => {
    const a = team(),
      old = new Rng("ceza"),
      now = new Rng("ceza");
    const to = { band: 4, lane: 1 } as const;
    for (let n = 0; n < 200; n++) {
      expect(openPlayReceiver(a, opp, zone, to, 7, 6, true, now, 2.5)).toBe(
        openPlayReceiver(a, opp, zone, to, 7, 6, true, old),
      );
    }
  });
  it("tek kalan destek uzakta bile olsa topu kendisine veya oyundan çıkana göndermez", () => {
    const a = team();
    const weights = a.attackWeights[zoneKey(zone)]!;
    const saved = weights.slice();
    const rng = new Rng("tek");
    try {
      weights.fill(0);
      weights[7] = 10;
      weights[1] = 1;
      expect(openPlayReceiver(a, opp, zone, zone, 7, 6, false, rng, 1)).toBe(1);
    } finally {
      weights.splice(0, weights.length, ...saved);
    }
  });
});

it("karşılama noktasındaki markajı görür, ihraç edilen savunmacıyı saymaz", () => {
  const a = team(),
    d = buildTeam(away!, "away");
  const to = { band: 3, lane: 1 } as const;
  const [x] = zoneCenter(zone);
  const [tx, ty] = zoneNearest(to, ...attackSpot(a, 9, x));
  d.slots = d.slots.map((p, i) =>
    i === 1
      ? { ...p, x: 1 - tx - 0.02 * (d.ins.defensiveLine - 3), y: 0.5 + (0.5 - ty) / 0.82 }
      : p,
  );
  const count = (blocked: boolean, seconds?: number) => {
    d.sentOffAt[1] = blocked ? Infinity : 0;
    const rng = new Rng("markaj");
    let hits = 0;
    for (let k = 0; k < 1500; k++)
      if (openPlayReceiver(a, d, zone, to, 7, -1, false, rng, seconds) === 9) hits++;
    return hits;
  };
  expect(count(true, 3)).toBeLessThan(count(false, 3));
  expect(count(true, 3)).toBeLessThan(count(true));
});
