import { describe, expect, it } from "vitest";
import { MODEL } from "./model";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import type { EngineTeam } from "./types";

/**
 * Serbest vuruşu kullanan oyuncu topa ikinci kez dokunamaz: ilk hareketi pas, uzun top, orta ya da
 * şuttur (çalım değil). Hücum bandında kısa oynanan vuruş çoğunlukla ileri gider.
 */
const teams = makeBalancedTeams("free-kick", 4) as EngineTeam[];
const N = 60;
const results = Array.from({ length: N }, (_, i) =>
  simulateMatch(teams[i % 4]!, teams[(i + 1 + (i % 3)) % 4]!, `free-kick:${i}`, {
    recordFrames: false,
  }),
);
const BALL = new Set(["pass", "longBall", "cross", "shot", "dribble", "tackle", "interception"]);

describe("serbest vuruş", () => {
  it("vuran topu sürmez: ilk hareket pas, uzun top, orta ya da şut", () => {
    let kicks = 0;
    for (const { events } of results)
      events.forEach((e, i) => {
        if (e.type !== "freeKick") return;
        const next = events
          .slice(i + 1)
          .find((v) => BALL.has(v.type) || v.type === "halfTime" || v.type === "fullTime");
        if (!next || !BALL.has(next.type)) return;
        kicks++;
        // Tutmayan pas `pass` olmadan rakibin araya girmesiyle de görünebilir; çalım görünmez.
        expect(["pass", "longBall", "cross", "shot", "interception"]).toContain(next.type);
      });
    expect(kicks / N).toBeGreaterThan(15);
  });

  it("geri pas payı açık oyundakinden azdır", () => {
    expect(MODEL.restart.freeKickRetreat).toBeGreaterThan(0);
    expect(MODEL.restart.freeKickRetreat).toBeLessThan(1);
  });
});
