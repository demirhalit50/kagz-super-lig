import { it, expect } from "vitest";
import { simulateMatch } from "./simulate";
import { makeStartingTeams } from "./test-helpers";

it("iki kanattaki kısa taçlar sonraki vuruş öncesi kayıtlı alıcıya ulaşır", () => {
  const teams = makeStartingTeams("league", 12);
  const { events, frames, lineups } = simulateMatch(teams[3]!, teams[7]!, "test48:7", {
    substitutions: true,
  });
  for (const t of [493.3, 1455.6]) {
    const i = events.findIndex((e) => e.t === t && e.type === "pass");
    expect(events[i - 1]?.type).toBe("throwIn");
    const e = events[i]!,
      next = events[i + 1]!,
      side = e.side!;
    expect(next.playerId).toBe(e.targetPlayerId);
    const j = lineups[side].find((p) => p.playerId === e.targetPlayerId)!.slot * 2;
    const samples = frames.slice(Math.ceil(t * 2), Math.ceil(next.t * 2));
    expect(
      Math.min(
        ...samples.map((f) => Math.hypot(f.ball[0] - f[side][j]!, f.ball[1] - f[side][j + 1]!)),
      ),
    ).toBeLessThanOrEqual(13);
  }
}, 60000);
