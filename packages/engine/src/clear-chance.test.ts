import { describe, expect, it } from "vitest";
import { recordDecisions } from "./decision-log";
import { clearChance } from "./modifiers";
import { simulateMatch } from "./simulate";
import { makeStartingTeams } from "./test-helpers";

/** Net pozisyon (GAME_DESIGN › Net gol pozisyonu): kaleciyle baş başa kalan vurur, xG'si yüksektir. */
describe("net pozisyon", () => {
  const teams = makeStartingTeams("net", 6);
  const n = 300;
  let big = 0;
  let clear = 0;
  let taken = 0;
  for (let i = 0; i < n; i++) {
    const { result, decisions } = recordDecisions(() =>
      simulateMatch(teams[i % 6]!, teams[(i + 1 + (i % 5)) % 6]!, `net:${i}`, {
        recordFrames: false,
      }),
    );
    for (const e of result.events)
      if (e.type === "shot" && e.shotKind !== "penalty" && e.xg! >= 0.3) big++;
    for (const d of decisions) {
      if (d.quality !== 2 || d.zone.band !== 4 || d.zone.lane !== 1) continue;
      clear++;
      if (d.action === "shot") taken++;
    }
  }

  it("maçta 1–3 net pozisyon olur (penaltı dışı, xG en az 0,30)", () => {
    expect(big / n).toBeGreaterThan(1);
    expect(big / n).toBeLessThan(3);
  });

  it("kaleciyle baş başa kalan oyuncu çoğunlukla vurur", () => {
    expect(taken / clear).toBeGreaterThan(0.8);
  });

  it("iyi pasör daha çok, iyi yerleşen savunma daha az net pozisyon verir", () => {
    expect(clearChance(17, 12)).toBeGreaterThan(clearChance(8, 12));
    expect(clearChance(12, 17)).toBeLessThan(clearChance(12, 8));
  });
});
