import { describe, expect, it } from "vitest";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import type { EngineTeam, MatchResult } from "./types";

/**
 * Kart, sakatlık, penaltı, kendi kalesine gol ve kaleci hatası (GAME_DESIGN › Nadir olaylar):
 * sıklıklar hedef aralıkta ve olay dizileri tutarlı. Sonuçlar deterministiktir.
 */

const teams = makeBalancedTeams("rare-events", 4) as EngineTeam[];
const N = 300;
const results: MatchResult[] = Array.from({ length: N }, (_, i) =>
  simulateMatch(teams[i % 4]!, teams[(i + 1 + (i % 3)) % 4]!, `rare:${i}`, {
    recordFrames: false,
  }),
);
const perMatch = (type: string) =>
  results.reduce((n, r) => n + r.events.filter((e) => e.type === type).length, 0) / N;

describe("nadir olaylar", () => {
  it("maç başına sıklıklar gerçekçi aralıkta", () => {
    expect(perMatch("yellowCard")).toBeGreaterThan(2.5);
    expect(perMatch("yellowCard")).toBeLessThan(4.5);
    expect(perMatch("redCard")).toBeGreaterThan(0.03);
    expect(perMatch("redCard")).toBeLessThan(0.3);
    expect(perMatch("penalty")).toBeGreaterThan(0.15);
    expect(perMatch("penalty")).toBeLessThan(0.45);
    expect(perMatch("ownGoal")).toBeGreaterThan(0);
    expect(perMatch("ownGoal")).toBeLessThan(0.15);
    expect(perMatch("keeperError")).toBeGreaterThan(0);
    expect(perMatch("keeperError")).toBeLessThan(0.12);
    expect(perMatch("injury")).toBeGreaterThan(0.1);
    expect(perMatch("injury")).toBeLessThan(0.45);
  });

  it("kendi kalesine gol rakibe yazılır; kaleci hatası golle biter; penaltıyı aynı oyuncu çeker", () => {
    for (const r of results) {
      r.events.forEach((e, k) => {
        const next = r.events[k + 1];
        if (e.type === "ownGoal") {
          expect(next?.type).toBe("goal");
          expect(next?.side).not.toBe(e.side);
          expect(next?.playerId).toBe(e.playerId);
        }
        if (e.type === "keeperError") {
          expect(next?.type).toBe("goal");
          expect(next?.side).not.toBe(e.side);
        }
        if (e.type === "penalty") {
          expect(next?.type).toBe("shot");
          expect(next?.playerId).toBe(e.playerId);
          expect(next?.xg).toBeGreaterThan(0.6);
        }
      });
      const goals = r.events.filter((e) => e.type === "goal");
      expect(goals.filter((g) => g.side === "home")).toHaveLength(r.score.home);
      expect(goals.filter((g) => g.side === "away")).toHaveLength(r.score.away);
    }
  });

  it("kırmızı kart gören oyuncu oyundan çıkar; ikinci sarı kırmızıdır", () => {
    let reds = 0;
    for (const r of results) {
      r.events.forEach((e, k) => {
        if (e.type !== "redCard") return;
        reds++;
        const later = r.events.slice(k + 1).filter((x) => x.playerId === e.playerId);
        expect(later.filter((x) => x.type !== "fullTime")).toHaveLength(0);
        const yellows = r.events
          .slice(0, k)
          .filter((x) => x.type === "yellowCard" && x.playerId === e.playerId).length;
        expect(yellows).toBeLessThanOrEqual(2);
      });
      // Kırmızı görmeyen hiçbir oyuncu iki sarı görmez.
      const yellows = new Map<string, number>();
      for (const e of r.events) {
        if (e.type === "yellowCard" && e.playerId) {
          yellows.set(e.playerId, (yellows.get(e.playerId) ?? 0) + 1);
        }
      }
      for (const [id, n] of yellows) {
        if (n >= 2) {
          expect(r.events.some((e) => e.type === "redCard" && e.playerId === id)).toBe(true);
        }
      }
    }
    expect(reds).toBeGreaterThan(0);
  });

  it("sakatlıklar sonuca yazılır: her sakatlık olayı için kaç maç yok olduğu", () => {
    for (const r of results) {
      const events = r.events.filter((e) => e.type === "injury");
      expect(r.injuries).toHaveLength(events.length);
      r.injuries.forEach((inj, i) => {
        expect(inj.playerId).toBe(events[i]!.playerId);
        expect(inj.matches).toBeGreaterThanOrEqual(1);
        expect(inj.matches).toBeLessThanOrEqual(6);
      });
    }
  });
});
