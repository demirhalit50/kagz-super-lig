import { describe, expect, it } from "vitest";
import { friendlyTimeProblem } from "./friendly";

const rules = { minLeadMinutes: 10, maxLeadDays: 7, clashHours: 2 };
const now = new Date("2026-12-06T12:00:00Z");
const plus = (ms: number) => new Date(now.getTime() + ms);
const MIN = 60_000;
const HOUR = 60 * MIN;

describe("friendlyTimeProblem", () => {
  it("en erken ve en geç saat", () => {
    expect(friendlyTimeProblem(plus(9 * MIN), now, [], rules)).toBe("too_soon");
    expect(friendlyTimeProblem(plus(10 * MIN), now, [], rules)).toBeNull();
    expect(friendlyTimeProblem(plus(7 * 24 * HOUR), now, [], rules)).toBeNull();
    expect(friendlyTimeProblem(plus(7 * 24 * HOUR + MIN), now, [], rules)).toBe("too_late");
  });

  it("başka maça clashHours saatten yakın olamaz (iki yönde)", () => {
    const busy = [plus(10 * HOUR)];
    expect(friendlyTimeProblem(plus(8 * HOUR + MIN), now, busy, rules)).toBe("clash");
    expect(friendlyTimeProblem(plus(11 * HOUR + 59 * MIN), now, busy, rules)).toBe("clash");
    expect(friendlyTimeProblem(plus(8 * HOUR), now, busy, rules)).toBeNull();
    expect(friendlyTimeProblem(plus(12 * HOUR), now, busy, rules)).toBeNull();
  });
});
