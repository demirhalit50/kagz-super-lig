import { SeasonLeadersSchema } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { seasonLeaders } from "@/mocks/leaders";

describe("krallık (mock)", () => {
  it("şemaya uyar, sıralı ve sınırlı", () => {
    const l = seasonLeaders();
    expect(SeasonLeadersSchema.safeParse(l).success).toBe(true);
    expect(l.scorers.length).toBeGreaterThan(0);
    for (let i = 1; i < l.scorers.length; i++) {
      expect(l.scorers[i - 1]!.value).toBeGreaterThanOrEqual(l.scorers[i]!.value);
    }
  });
});
