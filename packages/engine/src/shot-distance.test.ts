import { describe, expect, it } from "vitest";
import { MODEL } from "./model";
import { keeperSkill, shotOutcome } from "./modifiers";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";

/**
 * Şut mesafesi ve kaleci (motor 0.57.0, Burak isteği): oyuncu ceza sahasında açı bulduğu yerden
 * vurur, topu altıpasa sürmez; şut ekranda da oradan çıkar.
 */
const teams = makeBalancedTeams("sut-mesafesi", 4);
const play = (i: number) => simulateMatch(teams[i % 4]!, teams[(i + 1 + (i % 3)) % 4]!, `sut:${i}`);

/** Topun, şutu çekenin hücum ettiği kalenin ortasına uzaklığı (m). */
const toGoal = (side: "home" | "away", ball: readonly number[]) =>
  Math.hypot((side === "home" ? 105 : 0) - ball[0]! / 10, 34 - ball[1]! / 10);

describe("ekrandaki şut mesafesi", () => {
  // Şut olayının anında topun ekrandaki yeri (kare kaydından; vuruş en çok bir iki adım sonra).
  const foot = Array.from({ length: 24 }, (_, i) => play(i))
    .flatMap((r) => r.events)
    .filter((e) => e.type === "shot" && e.shotKind === "foot" && e.side && e.snapshot)
    .map((e) => toGoal(e.side!, e.snapshot!.ball));
  const share = (from: number, to: number) =>
    foot.filter((d) => d >= from && d < to).length / foot.length;

  it("ayak şutu kalecinin dibinden değil, çoğunlukla ceza sahasının içinden", () => {
    expect(foot.length).toBeGreaterThan(300);
    // Ölçülen (parantezde 0.56.0): 6 m'nin içi %1,8 (%15), 8 m'nin içi %8 (%29), 8–18 m %65 (%37).
    expect(share(0, 6)).toBeLessThan(0.04);
    expect(share(0, 8)).toBeLessThan(0.13);
    expect(share(8, 18)).toBeGreaterThan(0.55);
  });
});

describe("kaleci", () => {
  const base = teams[0]!.players.find((p) => p.position === "GK")!.attributes;
  const keeper = (goalkeeping: Partial<typeof base.goalkeeping>) => ({
    ...base,
    goalkeeping: { ...base.goalkeeping, ...goalkeeping },
  });
  it("uzaktan şutta yer tutma, yakından şutta refleks ağır basar", () => {
    const reflexes = keeper({ reflexes: 19, gkPositioning: 11 });
    const placed = keeper({ reflexes: 11, gkPositioning: 19 });
    expect(keeperSkill(reflexes)).toBeGreaterThan(keeperSkill(placed));
    expect(keeperSkill(reflexes, true)).toBeLessThan(keeperSkill(placed, true));
  });
  it("iyi kaleci golü belirgin azaltır; ortalama kalecide etki yok", () => {
    const goal = (v: number) =>
      shotOutcome({
        xg: 0.12,
        kind: "foot",
        zone: { band: 4, lane: 1 },
        shooter: base,
        defPositioning: 10,
        keeper: {
          ...base,
          physical: { ...base.physical, agility: MODEL.pivot.keeperMind },
          goalkeeping: { reflexes: v, gkPositioning: v, handling: v, rushingOut: v },
        },
        homeOdds: 1,
      });
    const average = goal(MODEL.pivot.keeper);
    expect((1 - average.block) * average.goal).toBeCloseTo(0.12, 9);
    expect(goal(17).goal / average.goal).toBeLessThan(0.78);
    expect(goal(9).goal / average.goal).toBeGreaterThan(1.25);
  });
});
