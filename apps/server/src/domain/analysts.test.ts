import { Rng } from "@kagz/engine";
import { ANALYST_ATTRIBUTES, analystProfile } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { SETTINGS } from "../settings/defaults";
import {
  analystAverage,
  analystBaseAverage,
  analystSalary,
  generateAnalystAtLevel,
} from "./analysts";

const RULES = SETTINGS["analyst.generator"].default;

describe("analist üretimi", () => {
  it("1 güçlü, 1 zayıf yön; özellikler 1–20; yaş aralıkta", () => {
    const rng = new Rng("analyst-gen");
    for (let i = 0; i < 200; i++) {
      const a = generateAnalystAtLevel(rng, RULES, 0);
      const values = ANALYST_ATTRIBUTES.map((k) => a.attributes[k]);
      expect(values.every((v) => v >= 1 && v <= 20)).toBe(true);
      const { strength, weakness } = analystProfile(a.attributes);
      expect(strength).not.toBe(weakness);
      expect(a.attributes[strength]).toBeGreaterThan(a.attributes[weakness]);
      expect(a.age).toBeGreaterThanOrEqual(RULES.ageMin);
      expect(a.age).toBeLessThanOrEqual(RULES.ageMax);
    }
  });

  it("seviye ortalamayı kaydırır; maaş ortalamayla artar", () => {
    const rng = new Rng("analyst-level");
    const avg = (level: number) => {
      let total = 0;
      for (let i = 0; i < 200; i++)
        total += analystAverage(generateAnalystAtLevel(rng, RULES, level).attributes);
      return total / 200;
    };
    expect(avg(0)).toBeCloseTo(analystBaseAverage(RULES), 0);
    expect(avg(3)).toBeGreaterThan(avg(-3) + 4);
    const rule = SETTINGS["analyst.salary"].default;
    const low = analystSalary({ matchReading: 5, opponentScouting: 5, observation: 5 }, rule);
    const high = analystSalary({ matchReading: 15, opponentScouting: 15, observation: 15 }, rule);
    expect(high).toBeGreaterThan(low);
  });
});
