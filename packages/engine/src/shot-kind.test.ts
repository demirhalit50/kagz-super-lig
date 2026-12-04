import type { AttributeKey, Attributes } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { goalDifficulty } from "./difficulty";
import { MODEL } from "./model";
import { aerialShotKind, baseXg } from "./modifiers";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import { DEFAULT_ENGINE_CONFIG } from "./types";

/** Bütün saha özellikleri 10; istenenler değişir. */
function attrs(over: Partial<Record<AttributeKey, number>> = {}): Attributes {
  const a: Attributes = {
    technical: {
      passing: 10,
      shooting: 10,
      dribbling: 10,
      crossing: 10,
      firstTouch: 10,
      heading: 10,
      tackling: 10,
    },
    mental: { vision: 10, positioning: 10, decisions: 10, composure: 10, workRate: 10 },
    physical: { pace: 10, stamina: 10, strength: 10, agility: 10 },
    goalkeeping: { reflexes: 13, gkPositioning: 13, handling: 13, rushingOut: 13 },
  };
  for (const [key, v] of Object.entries(over) as [AttributeKey, number][]) {
    for (const group of Object.values(a) as Record<string, number>[]) {
      if (key in group) group[key] = v;
    }
  }
  return a;
}

const RATES = DEFAULT_ENGINE_CONFIG.aerialShots;
/** Eşit aralıklı `n` sayıyla vuruş tiplerinin payı (rastgelelik yok). */
function shares(a: Attributes, n = 10_000) {
  const count = { bicycle: 0, volley: 0, header: 0 };
  for (let i = 0; i < n; i++) {
    const kind = aerialShotKind((i + 0.5) / n, a, RATES, "header");
    if (kind === "bicycle" || kind === "volley" || kind === "header") count[kind]++;
  }
  return { bicycle: count.bicycle / n, volley: count.volley / n, header: count.header / n };
}

describe("vuruş tipi: havadan gelen top (GAME_DESIGN › Vuruş tipi)", () => {
  it("ortalama oyuncu ayardaki oranlarla vole ve rövaşata dener, gerisi kafa", () => {
    const s = shares(attrs());
    expect(s.bicycle).toBeCloseTo(RATES.bicycle, 3);
    expect(s.volley).toBeCloseTo(RATES.volley, 3);
    expect(s.header).toBeCloseTo(1 - RATES.volley - RATES.bicycle, 3);
    expect(aerialShotKind(0.999, attrs(), RATES, "cornerHeader")).toBe("cornerHeader");
  });

  it("tekniği ve çevikliği yüksek oyuncu daha sık dener, düşük olan daha az", () => {
    const avg = shares(attrs());
    const acrobat = shares(attrs({ firstTouch: 17, dribbling: 17, agility: 18 }));
    const clumsy = shares(attrs({ firstTouch: 4, dribbling: 4, agility: 4 }));
    expect(acrobat.volley).toBeGreaterThan(avg.volley * 1.3);
    expect(acrobat.bicycle).toBeGreaterThan(avg.bicycle * 1.3);
    expect(clumsy.volley).toBeLessThan(avg.volley * 0.8);
    expect(clumsy.bicycle).toBeLessThan(avg.bicycle * 0.8);
    // Kafa vuruşu yeteneği tercihi değiştirmez.
    expect(shares(attrs({ heading: 20 }))).toEqual(avg);
  });

  it("oranlar 0 ise hep kafa", () => {
    for (const u of [0, 0.001, 0.5, 0.999]) {
      expect(aerialShotKind(u, attrs({ agility: 20 }), { volley: 0, bicycle: 0 }, "header")).toBe(
        "header",
      );
    }
  });

  it("vole kafadan biraz, rövaşata çok daha düşük xG ile; rövaşata en zor gol", () => {
    const box = { band: 4 as const, lane: 1 as const };
    expect(baseXg("volley", box, 0)).toBeLessThan(baseXg("header", box, 0));
    expect(baseXg("bicycle", box, 0)).toBeLessThan(baseXg("volley", box, 0) / 2);
    const shot = { x: 0.92, y: 0.5, xg: 0.05, dribbles: 0 };
    const d = (kind: Parameters<typeof goalDifficulty>[0]["kind"]) =>
      goalDifficulty({ ...shot, kind });
    expect(d("bicycle")).toBeGreaterThan(d("freeKick"));
    expect(d("volley")).toBeGreaterThan(d("header"));
    expect(MODEL.difficulty.kind.bicycle).toBe(Math.max(...Object.values(MODEL.difficulty.kind)));
  });

  it("maçta her şut olayında vuruş tipi var; havadan gelen topa vole ve rövaşata görülür", () => {
    const teams = makeBalancedTeams("shot-kind", 4);
    const count: Record<string, number> = {};
    for (let m = 0; m < 120; m++) {
      const r = simulateMatch(teams[m % 4]!, teams[(m + 1) % 4]!, `sk:${m}`, {
        recordFrames: false,
      });
      for (const [k, e] of r.events.entries()) {
        if (e.type !== "shot") {
          expect(e.shotKind).toBeUndefined();
          continue;
        }
        expect(e.shotKind).toBeDefined();
        count[e.shotKind!] = (count[e.shotKind!] ?? 0) + 1;
        // Penaltı olayından sonraki şut penaltıdır.
        if (r.events.slice(Math.max(0, k - 3), k).some((x) => x.type === "penalty")) {
          expect(e.shotKind).toBe("penalty");
        }
      }
    }
    expect(Object.keys(count).sort()).toEqual(
      ["bicycle", "foot", "freeKick", "header", "penalty", "volley"].filter((k) => count[k]),
    );
    expect(count).not.toHaveProperty("cornerHeader");
    const aerial = count.header! + count.volley! + (count.bicycle ?? 0);
    expect(count.volley! / aerial).toBeGreaterThan(0.1);
    expect(count.volley! / aerial).toBeLessThan(0.2);
    expect((count.bicycle ?? 0) / aerial).toBeLessThan(0.03);
  });

  it("oranlar 0 iken maçta vole ve rövaşata yok", () => {
    const teams = makeBalancedTeams("shot-kind-off", 2);
    for (let m = 0; m < 20; m++) {
      const r = simulateMatch(teams[0]!, teams[1]!, `off:${m}`, {
        recordFrames: false,
        aerialShots: { volley: 0, bicycle: 0 },
      });
      for (const e of r.events) {
        if (e.type === "shot") expect(["volley", "bicycle"]).not.toContain(e.shotKind);
      }
    }
  });
});
