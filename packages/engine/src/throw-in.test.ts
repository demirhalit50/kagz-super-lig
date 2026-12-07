import { describe, expect, it } from "vitest";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import type { EngineTeam, MatchResult } from "./types";

/**
 * Taç, uzun taç ve aut (GAME_DESIGN › Taç; sözleşme › `throwIn`, `goalKick`): sıklık gerçekçi,
 * atış aynı oyuncunun ardından gelen olayı, uzun taç hücum bölgesinde kanattan atılır ve ya kafa
 * vuruşuyla ya da uzaklaştırmayla biter.
 */

const teams = makeBalancedTeams("throw-in", 4) as EngineTeam[];
const N = 200;
const pairs = Array.from({ length: N }, (_, i) => ({
  home: teams[i % 4]!,
  away: teams[(i + 1 + (i % 3)) % 4]!,
}));
const results: MatchResult[] = pairs.map((p, i) =>
  simulateMatch(p.home, p.away, `throw:${i}`, { recordFrames: false }),
);
const perMatch = (type: string) =>
  results.reduce((n, r) => n + r.events.filter((e) => e.type === type).length, 0) / N;

describe("taç", () => {
  it("maç başına taç, uzun taç ve aut sayısı gerçekçi", () => {
    expect(perMatch("throwIn")).toBeGreaterThan(30);
    expect(perMatch("throwIn")).toBeLessThan(55);
    expect(perMatch("longThrow")).toBeGreaterThan(0.5);
    expect(perMatch("longThrow")).toBeLessThan(6);
    expect(perMatch("goalKick")).toBeGreaterThan(5);
    expect(perMatch("goalKick")).toBeLessThan(20);
  });

  it("taçta atış aynı oyuncunun pası ya da uzun tacı; alan arkadaş, araya girilirse rakip kapar", () => {
    results.forEach((r, i) => {
      const ids = {
        home: new Set(pairs[i]!.home.players.map((p) => p.id)),
        away: new Set(pairs[i]!.away.players.map((p) => p.id)),
      };
      r.events.forEach((e, k) => {
        const next = r.events[k + 1];
        if (e.type === "goalKick") {
          // Aut ölü top süresinin içine yazılır: araya oyuncu değişikliği, taktik, (zaman
          // geçirmede) sarı kart ya da eklenen süre duyurusu girebilir.
          const kick = r.events
            .slice(k + 1)
            .find(
              (x) => !["substitution", "tacticChange", "yellowCard", "addedTime"].includes(x.type),
            );
          expect(["pass", "longBall", "halfTime", "fullTime"]).toContain(kick?.type);
          if (kick?.type === "pass" || kick?.type === "longBall") {
            expect(kick.playerId).toBe(e.playerId);
          }
          return;
        }
        if (e.type !== "throwIn") return;
        expect(ids[e.side!].has(e.playerId!)).toBe(true);
        expect(e.targetPlayerId).toBeNull();
        expect(["pass", "longThrow"]).toContain(next?.type);
        const atis = next!;
        expect(atis.playerId).toBe(e.playerId);
        expect(atis.side).toBe(e.side);
        expect(atis.t).toBeGreaterThanOrEqual(e.t); // devre sonunda saat durur
        const after = r.events[k + 2];
        if (atis.targetPlayerId) {
          expect(atis.targetPlayerId).not.toBe(e.playerId);
          expect(ids[e.side!].has(atis.targetPlayerId)).toBe(true);
        } else if (atis.type === "pass") {
          expect(after?.type).toBe("interception");
          expect(after?.side).not.toBe(e.side);
        }
        if (atis.type === "longThrow") {
          // Kanattan, hücum üçte birinden (çıktı bölgesi ev sahibinin bakışından 0–8).
          expect(e.side === "home" ? [2, 8] : [0, 6]).toContain(e.zone);
          if (atis.targetPlayerId) {
            expect(after?.type).toBe("shot");
            expect(after?.playerId).toBe(atis.targetPlayerId);
          } else {
            expect(["interception", "ownGoal"]).toContain(after?.type);
          }
        }
      });
    });
  });

  it("aynı seed aynı taçları verir", () => {
    const again = simulateMatch(pairs[0]!.home, pairs[0]!.away, "throw:0", { recordFrames: false });
    const pick = (r: MatchResult) =>
      r.events.filter((e) => ["throwIn", "longThrow", "goalKick"].includes(e.type));
    expect(pick(again)).toEqual(pick(results[0]!));
  });
});
