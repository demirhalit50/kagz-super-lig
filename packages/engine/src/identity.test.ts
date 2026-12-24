import type { MatchEvent, Side, TeamInstructions } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { counterChance } from "./counters";
import { FORMATION_SLOTS } from "./formations";
import {
  clearFactor,
  commitment,
  counterIntent,
  counterLength,
  intentCounter,
  lineOf,
  outletGap,
  settledOdds,
  setupShare,
} from "./identity";
import { MODEL } from "./model";
import { simulateMatch } from "./simulate";
import { makeStartingTeams } from "./test-helpers";
import type { MatchResult } from "./types";

const B: TeamInstructions = {
  mentality: 3,
  pressing: 3,
  defensiveLine: 3,
  tempo: 3,
  width: 3,
  passingStyle: 3,
};
const ATTACKING: TeamInstructions = { ...B, mentality: 5, defensiveLine: 4, tempo: 4 };
const DEFENSIVE: TeamInstructions = { ...B, mentality: 1, defensiveLine: 1, pressing: 1, tempo: 2 };
const COUNTER: TeamInstructions = {
  ...B,
  mentality: 2,
  defensiveLine: 1,
  pressing: 2,
  tempo: 5,
  passingStyle: 4,
  transition: "direct",
};
const POSSESSION: TeamInstructions = {
  ...B,
  mentality: 4,
  passingStyle: 1,
  tempo: 2,
  width: 4,
  pressing: 4,
  transition: "hold",
};

describe("kontra niyeti (counterIntent)", () => {
  it("yalnızca derin duran ve hızlı çıkan takım kontracıdır", () => {
    expect(counterIntent(COUNTER)).toBe(1);
    expect(counterIntent(B)).toBe(0);
    expect(counterIntent(DEFENSIVE)).toBe(0);
    expect(counterIntent({ ...B, tempo: 5, passingStyle: 5 })).toBe(0);
    expect(counterIntent(ATTACKING)).toBe(0);
    // Topu tutan takım, derin de olsa kontraya çıkmaz.
    expect(counterIntent({ ...COUNTER, tempo: 4, transition: "hold" })).toBe(0);
    const mild = counterIntent({ ...B, mentality: 2, defensiveLine: 2, tempo: 4 });
    expect(mild).toBeGreaterThan(0);
    expect(mild).toBeLessThan(1);
  });

  it("dengeli takımda ve taktik gücü 0'da bütün çarpanlar 1'dir", () => {
    expect(intentCounter(0, 1)).toBe(1);
    expect(intentCounter(1, 0)).toBe(1);
    expect(settledOdds(4, COUNTER, 0)).toBe(1);
    expect(settledOdds(1, DEFENSIVE, 1)).toBe(1);
    // Defansif takım orta sahada topu rakibe bırakır; dengeli ve hücumcu takımda etki yok.
    expect(settledOdds(2, DEFENSIVE, 1)).toBeLessThan(1);
    expect(settledOdds(2, B, 1)).toBe(1);
    expect(settledOdds(2, ATTACKING, 1)).toBe(1);
    expect(outletGap(3, B, 1)).toBe(1);
    expect(outletGap(3, DEFENSIVE, 1)).toBe(1);
    expect(outletGap(3, COUNTER, 1)).toBeGreaterThan(1);
    expect(clearFactor(0, 3, 1)).toBe(1);
    expect(clearFactor(0, 5, 1)).toBe(1);
    expect(counterLength(0)).toBe(MODEL.counters.counterActions);
    expect(settledOdds(4, B, 1)).toBe(1);
    expect(settledOdds(4, ATTACKING, 1)).toBe(1);
    expect(settledOdds(4, DEFENSIVE, 1)).toBeLessThan(1);
    expect(settledOdds(4, COUNTER, 1)).toBeLessThan(settledOdds(4, DEFENSIVE, 1));
    expect(clearFactor(0, 1, 1)).toBeGreaterThan(1);
  });
});

describe("kontra hazırlığı (setupShare)", () => {
  it("geride beklemek tek başına kontracı yapmaz; topu tutan takım artıyı almaz", () => {
    expect(setupShare(COUNTER)).toBe(1);
    expect(setupShare({ ...DEFENSIVE, transition: "hold" })).toBe(0);
    expect(setupShare(DEFENSIVE)).toBeLessThan(setupShare({ ...DEFENSIVE, tempo: 3 }));
    expect(setupShare({ ...DEFENSIVE, tempo: 3 })).toBeLessThan(
      setupShare({ ...DEFENSIVE, tempo: 5 }),
    );

    const chance = (regain: TeamInstructions, lost = B) =>
      counterChance({ regain, lost, forwardPace: 10, defencePace: 10 }, 1);
    expect(chance({ ...DEFENSIVE, transition: "hold" })).toBeCloseTo(chance(B));
    expect(chance(COUNTER)).toBeGreaterThan(chance(DEFENSIVE));
    // Öne çıkmış takımın kontra eksiği tempoyla ya da topu tutmakla kapanmaz.
    expect(chance({ ...ATTACKING, transition: "hold" })).toBeLessThan(chance(B));
  });
});

describe("hücuma katılım (commitment)", () => {
  const FREE = {};
  const slots = FORMATION_SLOTS["4-4-2"];
  const push = (line: ReturnType<typeof lineOf>, mentality: number, ballX = 0.8) =>
    commitment(
      slots.find((s) => s.position !== "GK" && lineOf(s) === line)!,
      FREE,
      { ...B, mentality },
      ballX,
      1,
    );

  it("dengede ve top kendi yarısındayken 0; hücumcuda en çok bek ve orta saha çıkar", () => {
    for (const s of slots) {
      expect(commitment(s, FREE, B, 0.9, 1)).toBe(0);
      expect(commitment(s, FREE, ATTACKING, 0.3, 1)).toBe(0);
    }
    expect(push("fullBack", 5)).toBeGreaterThan(push("back", 5));
    expect(push("mid", 5)).toBeGreaterThan(push("front", 5));
    expect(push("fullBack", 5)).toBeGreaterThan(push("fullBack", 4));
    expect(push("fullBack", 1)).toBeLessThan(0);
    // Topa sahip olan takımın beki de yükselir (kısa pas + düşük tempo); yalnız kısa pasta değil.
    const back = slots.find((s) => s.position === "LB")!;
    expect(commitment(back, FREE, { ...B, passingStyle: 1, tempo: 2 }, 0.8, 1)).toBeGreaterThan(0);
    expect(commitment(back, FREE, { ...B, passingStyle: 1 }, 0.8, 1)).toBe(0);
    // Ön libero takımın arkasında kalır; "yerinde kal" denen oyuncu hiç katılmaz.
    const anchor = FORMATION_SLOTS["4-1-4-1"].find((s) => s.position === "DM")!;
    const centre = FORMATION_SLOTS["4-1-4-1"].find((s) => s.position === "CM")!;
    const all = commitment(centre, FREE, ATTACKING, 0.8, 1);
    expect(commitment(anchor, FREE, ATTACKING, 0.8, 1)).toBeLessThan(all / 2);
    expect(commitment(centre, { holds: true }, ATTACKING, 0.8, 1)).toBe(0);
    // Taktik gücü yarıyken katılım da yarıdır, 0'da yoktur.
    expect(commitment(centre, FREE, ATTACKING, 0.8, 0.5)).toBeCloseTo(all / 2);
    expect(commitment(centre, FREE, ATTACKING, 0.8, 0)).toBe(0);
    // Bek "yerinde kal" talimatı kimlikten önce gelir.
    expect(commitment(back, FREE, { ...ATTACKING, fullBackRuns: "stay" }, 0.8, 1)).toBe(0);
  });
});

const TOUCH = new Set<MatchEvent["type"]>(["pass", "dribble", "cross", "tackle", "interception"]);

/** Konum kaydından takımın sahadaki resmi (metre; ölçülen takım hep ev sahibi). */
function picture(ins: TeamInstructions, matches = 6) {
  const [A, X] = makeStartingTeams("kimlik", 2);
  const team = { ...A!, tactic: { ...A!.tactic, instructions: ins } };
  const opponent = { ...X!, tactic: { ...X!.tactic, instructions: B } };
  const sums = { finalThird: [0, 0], stayBack: [0, 0], line: [0, 0], outlet: [0, 0] };
  const add = (key: keyof typeof sums, v: number) => {
    sums[key][0]! += v;
    sums[key][1]! += 1;
  };
  let possession = 0;
  let passes = 0;
  for (let m = 0; m < matches; m++) {
    const r: MatchResult = simulateMatch(team, opponent, `kimlik:${m}`, { recordFrames: true });
    possession += r.stats.possession.home / matches;
    passes += r.events.filter((e) => e.side === "home" && e.type === "pass").length / matches;
    let next = 0;
    let side: Side | null = null;
    for (const f of r.frames) {
      for (; next < r.events.length && r.events[next]!.t <= f.t; next++) {
        const e = r.events[next]!;
        side = TOUCH.has(e.type) ? (e.side ?? null) : null;
      }
      if (!side) continue;
      const ball = f.ball[0] / 10;
      const xs = Array.from({ length: 10 }, (_, i) => f.home[2 * (i + 1)]! / 10);
      if (side === "home" && ball > 70) {
        add("finalThird", xs.filter((x) => x > 70).length);
        add("stayBack", xs.filter((x) => x < 55).length);
      } else if (side === "away" && ball > 25 && ball < 60) {
        xs.sort((a, b) => a - b);
        add("line", (xs[0]! + xs[1]! + xs[2]!) / 3);
        add("outlet", (xs[8]! + xs[9]!) / 2);
      }
    }
  }
  const mean = (key: keyof typeof sums) => sums[key][0]! / sums[key][1]!;
  return {
    finalThird: mean("finalThird"),
    stayBack: mean("stayBack"),
    line: mean("line"),
    outlet: mean("outlet"),
    possession,
    passes,
  };
}

describe("kimlik konum kaydında görünür", () => {
  const attacking = picture(ATTACKING);
  const balanced = picture(B);
  const defensive = picture(DEFENSIVE);
  const counter = picture(COUNTER);
  const possession = picture(POSSESSION);

  it("hücumcu takım rakip alana yığılır, arkada az adam bırakır", () => {
    expect(attacking.finalThird).toBeGreaterThan(balanced.finalThird + 1);
    expect(balanced.finalThird).toBeGreaterThan(defensive.finalThird + 0.2);
    expect(attacking.stayBack).toBeLessThan(balanced.stayBack - 1);
    expect(defensive.stayBack).toBeGreaterThan(balanced.stayBack + 1);
  });

  it("kontra takımı derin bekler ama iki hücumcusu ileride kalır", () => {
    expect(counter.line).toBeLessThan(balanced.line - 6);
    expect(counter.outlet).toBeGreaterThan(defensive.outlet + 8);
  });

  it("topa sahip olan çok, kontra takımı az pas yapar", () => {
    expect(possession.passes).toBeGreaterThan(balanced.passes);
    expect(balanced.passes).toBeGreaterThan(counter.passes);
    // Alçak blok topu rakibe bırakır (0.60.0; önce %52 ile dengeliden çok sahipti).
    expect(balanced.passes).toBeGreaterThan(defensive.passes);
    expect(defensive.possession).toBeLessThan(51);
    expect(possession.possession).toBeGreaterThan(counter.possession + 8);
  });
});
