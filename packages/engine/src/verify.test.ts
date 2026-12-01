import type { MatchVerification } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import { ENGINE_VERSION } from "./types";
import { replayVerification } from "./verify";

const [home, away] = makeBalancedTeams("verify-test", 2);
const config = { homeAdvantage: 0.02, substitutions: true };
const played = simulateMatch(home!, away!, "verify-seed", config);
const packet: Pick<MatchVerification, "seed" | "input" | "score" | "stats" | "engineVersion"> = {
  seed: "verify-seed",
  input: { config, home: home!, away: away! },
  score: played.score,
  stats: played.stats,
  engineVersion: ENGINE_VERSION,
};

describe("maç doğrulama (yeniden oynatma)", () => {
  it("açıklanan seed ve girdi aynı skoru ve istatistikleri verir", () => {
    const check = replayVerification(packet);
    expect(check).toMatchObject({ ok: true, sameEngineVersion: true, differences: [] });
    expect(check.score).toEqual(played.score);
  });

  it("JSON'a yazılıp okunmuş paket de doğrulanır (dosyadan okuma)", () => {
    expect(replayVerification(JSON.parse(JSON.stringify(packet))).ok).toBe(true);
  });

  it("değiştirilmiş skor, seed ya da girdi yakalanır", () => {
    const wrongScore = replayVerification({
      ...packet,
      score: { home: played.score.home + 1, away: played.score.away },
    });
    expect(wrongScore.ok).toBe(false);
    expect(wrongScore.differences[0]).toContain("skor");

    expect(replayVerification({ ...packet, seed: "baska-seed" }).ok).toBe(false);

    const swapped = { ...packet, input: { config, home: away!, away: home! } };
    expect(replayVerification(swapped).ok).toBe(false);
  });

  it("farklı motor sürümü işaretlenir", () => {
    expect(replayVerification({ ...packet, engineVersion: "0.1.0" }).sameEngineVersion).toBe(false);
  });
});
