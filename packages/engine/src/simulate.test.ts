import {
  FRAME_INTERVAL_SECONDS,
  MatchEventSchema,
  MatchStatsSchema,
  PITCH_LENGTH,
  PITCH_WIDTH,
  PositionFrameSchema,
} from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { PITCH_L, PITCH_W, simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import { DEFAULT_ENGINE_CONFIG } from "./types";

const [home, away] = makeBalancedTeams("sim-test", 2) as [
  ReturnType<typeof makeBalancedTeams>[number],
  ReturnType<typeof makeBalancedTeams>[number],
];

describe("simulateMatch", () => {
  const result = simulateMatch(home, away, "seed-1");

  it("deterministiktir: aynı girdi + seed → birebir aynı çıktı", () => {
    const again = simulateMatch(home, away, "seed-1");
    expect(again).toEqual(result);
  });

  it("farklı seed farklı maç üretir", () => {
    const other = simulateMatch(home, away, "seed-2");
    expect(other.events).not.toEqual(result.events);
  });

  it("konum örneklerini kapatmak sonucu değiştirmez", () => {
    const noFrames = simulateMatch(home, away, "seed-1", { recordFrames: false });
    expect(noFrames.score).toEqual(result.score);
    expect(noFrames.events).toEqual(result.events);
    expect(noFrames.frames).toHaveLength(0);
  });

  it("saniyede 2 konum örneği üretir", () => {
    const expected = DEFAULT_ENGINE_CONFIG.matchLengthSeconds / FRAME_INTERVAL_SECONDS + 1;
    expect(result.frames).toHaveLength(expected);
    expect(result.frames[1]!.t - result.frames[0]!.t).toBe(0.5);
  });

  it("çıktı shared şemalarına uyar", () => {
    expect(() => MatchStatsSchema.parse(result.stats)).not.toThrow();
    for (const e of result.events) MatchEventSchema.parse(e);
    for (const f of result.frames.filter((_, i) => i % 100 === 0)) PositionFrameSchema.parse(f);
  });

  it("her olay 22 oyuncu ve topun konumunu taşır, koordinatlar saha içinde", () => {
    for (const e of result.events) {
      expect(e.snapshot.home).toHaveLength(22);
      expect(e.snapshot.away).toHaveLength(22);
      const xs = [e.snapshot.ball[0], ...e.snapshot.home.filter((_, i) => i % 2 === 0)];
      for (const x of xs) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(PITCH_L);
      }
    }
  });

  it("skor gol olaylarıyla tutarlı", () => {
    const goals = result.events.filter((e) => e.type === "goal");
    expect(goals.filter((g) => g.side === "home")).toHaveLength(result.score.home);
    expect(goals.filter((g) => g.side === "away")).toHaveLength(result.score.away);
  });

  it("olaylar zamana göre sıralı, devre arası ve maç sonu var", () => {
    for (let i = 1; i < result.events.length; i++) {
      expect(result.events[i]!.t).toBeGreaterThanOrEqual(result.events[i - 1]!.t);
    }
    expect(result.events.filter((e) => e.type === "halfTime")).toHaveLength(1);
    expect(result.events.at(-1)!.type).toBe("fullTime");
  });

  it("topa sahip olma toplamı 100", () => {
    expect(result.stats.possession.home + result.stats.possession.away).toBe(100);
  });

  it("saha ölçüleri shared ile aynı", () => {
    expect(PITCH_L).toBe(PITCH_LENGTH);
    expect(PITCH_W).toBe(PITCH_WIDTH);
  });

  it("geçersiz dizilimi reddeder", () => {
    const broken = {
      ...home,
      tactic: {
        ...home.tactic,
        lineup: home.tactic.lineup.map((s, i) => (i === 3 ? { ...s, playerId: "yok" } : s)),
      },
    };
    expect(() => simulateMatch(broken, away, "x")).toThrow();
  });
});
