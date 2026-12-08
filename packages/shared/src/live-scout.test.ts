import { describe, expect, it } from "vitest";
import { adviceReadMinute, LiveScoutSchema, type LiveAdviceRules } from "./live-scout";

const rules: LiveAdviceRules = {
  readMinuteBest: 15,
  readMinutePerPoint: 1,
  concreteFrom: 8,
  boldFrom: 15,
  tiredBelow: 55,
  bookedFrom: 60,
};

describe("maç içi danışman", () => {
  it("rakibi okuma dakikası: 20'de en erken, her eksik puan bir dakika geç", () => {
    expect(adviceReadMinute(20, rules)).toBe(15);
    expect(adviceReadMinute(10, rules)).toBe(25);
    expect(adviceReadMinute(1, rules)).toBe(34);
    // Sınır dışı değerler 1–20'ye çekilir.
    expect(adviceReadMinute(25, rules)).toBe(15);
    expect(adviceReadMinute(0, rules)).toBe(34);
  });

  it("şema katı: analist yoksa scout null, fazladan alan reddedilir", () => {
    const base = { fixtureId: "00000000-0000-4000-8000-000000000001", rules, scout: null };
    expect(LiveScoutSchema.parse(base)).toEqual(base);
    expect(() => LiveScoutSchema.parse({ ...base, secret: 1 })).toThrow();
    const withScout = {
      ...base,
      scout: {
        analystId: "00000000-0000-4000-8000-000000000002",
        at: 1200,
        revealed: { instructions: { mentality: 4 }, roles: [], hiddenLeft: 15 },
      },
    };
    expect(LiveScoutSchema.parse(withScout)).toEqual(withScout);
    expect(() =>
      LiveScoutSchema.parse({
        ...withScout,
        scout: { ...withScout.scout, revealed: { ...withScout.scout.revealed, extra: true } },
      }),
    ).toThrow();
  });
});
