import { describe, expect, it } from "vitest";
import { recordDecisions } from "./decision-log";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";

const [home, away] = makeBalancedTeams("decision-log", 2) as [
  ReturnType<typeof makeBalancedTeams>[number],
  ReturnType<typeof makeBalancedTeams>[number],
];

describe("karar kaydı", () => {
  const plain = simulateMatch(home, away, "dl-1");
  const { result, decisions } = recordDecisions(() => simulateMatch(home, away, "dl-1"));

  it("maçı değiştirmez: kayıtlı ve kayıtsız maç birebir aynı", () => {
    expect(result).toEqual(plain);
  });

  it("her adımın kararını olasılıklarıyla kaydeder", () => {
    expect(decisions.length).toBeGreaterThan(300);
    for (const d of decisions) {
      const sum = Object.values(d.probs).reduce((a, b) => a + b, 0);
      expect(sum).toBeCloseTo(1, 6);
      expect(d.probs[d.action]).toBeGreaterThan(0);
      expect(d.after.t).toBeGreaterThanOrEqual(d.t);
    }
    const shots = decisions.filter((d) => d.action === "shot").length;
    const shotEvents = result.events.filter((e) => e.type === "shot").length;
    // Duran toptan şutlar (penaltı, serbest vuruş, korner kafası) seçiciden geçmez.
    expect(shots).toBeLessThanOrEqual(shotEvents);
    expect(shots).toBeGreaterThan(0);
  });

  it("kayıt kapanınca yeni karar yazılmaz", () => {
    const before = decisions.length;
    simulateMatch(home, away, "dl-2");
    expect(decisions.length).toBe(before);
  });
});
