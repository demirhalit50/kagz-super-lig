import { DEFAULT_INSTRUCTIONS, type TeamInstructions } from "@kagz/shared";
import { describe, it, expect } from "vitest";
import { passRhythm, nextGroundPass } from "./pass-rhythm";
import { BALL_SPEED, type Keyframe } from "./positions";
import { simulateMovement } from "./movement";
import { buildTeam } from "./team";
import { makeBalancedTeams } from "./test-helpers";

const fast = { ...DEFAULT_INSTRUCTIONS, tempo: 5, passingStyle: 1, dribbling: "less" as const };
const slow = { ...fast, tempo: 1 };
const reception = {
  technique: 12,
  space: 6,
  distance: 14,
  returnPass: false,
  forward: true,
  counter: false,
  depth: 0.5,
};
const pass: Keyframe = {
  t: 6,
  x: 650,
  y: 350,
  holder: 7,
  side: "home",
  phase: "open",
  speed: BALL_SPEED.pass,
  kickAt: 3,
};
const back: Keyframe = { ...pass, t: 9, x: 525, holder: 9, kickAt: 6 };

describe("Taktiğe bağlı yerden pas", () => {
  it("aynı topa farklı tempo, pas tipi, teknik ve baskıda farklı tepki verir", () => {
    const quick = passRhythm(fast, reception);
    expect(quick.link).toBe(true);
    expect(passRhythm(slow, reception).link).toBe(false);
    expect(quick.speed).toBeGreaterThan(passRhythm(slow, reception).speed);
    expect(passRhythm({ ...fast, passingStyle: 5 }, reception).link).toBe(false);
    expect(passRhythm(fast, { ...reception, technique: 5 }).link).toBe(false);
    const tight = passRhythm(fast, { ...reception, space: 0.7 });
    expect(tight.link).toBe(false);
    expect(tight.touch).toBeLessThan(quick.touch);
    expect(passRhythm(fast, { ...reception, distance: 35 }).link).toBe(false);
  });
  it("oyuncunun pas talimatını ve iade seçeneğini hesaba katar", () => {
    const base = { ...DEFAULT_INSTRUCTIONS, passingStyle: 1 };
    expect(passRhythm(base, reception).link).toBe(false);
    expect(passRhythm(base, { ...reception, returnPass: true }).link).toBe(true);
    expect(passRhythm(base, { ...reception, order: { focus: "passMore" } }).link).toBe(true);
  });
  it("geçişi top kazanıldığında, oyun kurma ve son bölge tercihlerini kendi bölgesinde uygular", () => {
    const tactic = {
      ...fast,
      transition: "direct" as const,
      buildUp: "short" as const,
      finalThird: "throughBall" as const,
    };
    const normal = passRhythm(fast, reception);
    expect(passRhythm(tactic, reception)).toEqual(normal);
    expect(passRhythm(tactic, { ...reception, depth: 0.8 }).speed).toBeGreaterThan(normal.speed);
    expect(passRhythm(tactic, { ...reception, depth: 0.2 }).touch).toBeLessThan(normal.touch);
    const counter = { ...reception, counter: true };
    expect(passRhythm(tactic, counter).speed).toBeGreaterThan(
      passRhythm({ ...tactic, transition: "hold" }, counter).speed,
    );
  });
  it("kaybedilen, taşınan, duran ve havaya kaldırılan top yeni pasla birleştirilmez", () => {
    expect(nextGroundPass(pass, back)).toBe(true);
    for (const other of [
      { holder: 7 },
      { holder: -1 },
      { side: "away" as const },
      { place: true },
      { kickAt: 6.2 },
      { speed: BALL_SPEED.cross },
    ]) {
      expect(nextGroundPass(pass, { ...back, ...other })).toBe(false);
    }
  });
  it("canlı talimat sadece değişimden sonra verilen pasın karelerini etkiler", () => {
    const [a, b] = makeBalancedTeams("pas-talimat", 2);
    const run = (ins: TeamInstructions, t: number) =>
      simulateMovement(
        {
          keyframes: [
            { t: 0, x: 525, y: 340, holder: 9, side: "home", phase: "open", place: true },
            pass,
            back,
          ],
          teams: { home: buildTeam(a!, "home"), away: buildTeam(b!, "away") },
          insChanges: [
            { side: "home", t: 0, ins: slow },
            { side: "home", t, ins },
          ],
          subs: [],
          condition: [],
          seedHash: 917,
          half: 100,
          dt: 0.5,
          end: 10,
        },
        [],
        true,
      ).frames.map((f) => f.ball);
    const a1 = run(fast, 3);
    const a2 = run(slow, 3);
    expect(a1.slice(0, 7)).toEqual(a2.slice(0, 7));
    expect(a1.slice(7, 13)).not.toEqual(a2.slice(7, 13));
    expect(run(fast, 3)).toEqual(a1);
    expect(run(fast, 11)).toEqual(a2);
  });
});
