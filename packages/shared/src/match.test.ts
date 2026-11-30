import { describe, expect, it } from "vitest";
import { MatchReplaySchema } from "./match";

const eleven = (v: number) => Array.from({ length: 11 }, () => v);
const base = { fixtureId: "fx-1", frameInterval: 0.5, frames: [] };

describe("MatchReplaySchema.condition", () => {
  it("isteğe bağlıdır: kondisyonsuz eski yanıtlar geçerli kalır", () => {
    expect(MatchReplaySchema.safeParse(base).success).toBe(true);
  });

  it("dakika başına 11+11 oyuncu kondisyonunu kabul eder", () => {
    const r = MatchReplaySchema.safeParse({
      ...base,
      condition: [{ minute: 0, home: eleven(100), away: eleven(100) }],
    });
    expect(r.success).toBe(true);
  });

  it("eksik oyuncu ya da 0–100 dışı değeri reddeder", () => {
    const bad = [
      { minute: 0, home: eleven(100).slice(1), away: eleven(100) },
      { minute: 0, home: eleven(101), away: eleven(100) },
    ];
    for (const c of bad) {
      expect(MatchReplaySchema.safeParse({ ...base, condition: [c] }).success).toBe(false);
    }
  });
});
