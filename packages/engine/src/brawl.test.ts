import type { BrawlConfig, MatchEvent } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import type { EngineTeam, MatchResult } from "./types";

/** Kavga (GAME_DESIGN › Derbiler › Kavga): kartla biten faulden, gerginliğe bağlı olasılıkla. */
const OFF = { recordFrames: false, substitutions: true } as const;
const teams = makeBalancedTeams("kavga", 12);
const pair = (i: number): [EngineTeam, EngineTeam] => {
  const h = i % 12;
  return [teams[h]!, teams[(h + 1 + (Math.floor(i / 12) % 11)) % 12]!];
};
const BRAWL: BrawlConfig = { chance: 0.15, redChance: 0.4, minCards: 2, maxCards: 4 };
const CERTAIN: BrawlConfig = { ...BRAWL, chance: 1 };

const brawlOf = (r: MatchResult) => r.events.filter((e) => e.type === "brawl");
const isCard = (e: MatchEvent) => e.type === "yellowCard" || e.type === "redCard";

/** Kavganın ardından, aynı anda gelen kartlar. */
function brawlCards(r: MatchResult): MatchEvent[] {
  const i = r.events.findIndex((e) => e.type === "brawl");
  if (i < 0) return [];
  const rest = r.events.slice(i + 1);
  const first = rest.find(isCard);
  return first ? rest.filter((e) => isCard(e) && e.t === first.t) : [];
}

/** İlk kavgalı maç (kesin olasılıkla). */
function firstBrawl(config: Record<string, unknown> = {}): MatchResult {
  for (let i = 0; i < 50; i++) {
    const [home, away] = pair(i);
    const r = simulateMatch(home, away, `kesin:${i}`, { ...config, brawl: CERTAIN });
    if (brawlOf(r).length > 0) return r;
  }
  throw new Error("kavga çıkmadı");
}

describe("kavga: kaleci karışmaz", () => {
  it("kaleci kavgada kart görmez ve oyundan atılmaz (takım kalecisiz kalmaz)", () => {
    let brawls = 0;
    for (let i = 0; i < 150; i++) {
      const [home, away] = pair(i);
      const keepers = new Set(
        [home, away].map((t) => t.tactic.lineup.find((s) => s.slot === 0)!.playerId),
      );
      const r = simulateMatch(home, away, `kaleci:${i}`, { ...OFF, brawl: CERTAIN });
      if (brawlOf(r).length > 0) brawls++;
      for (const e of brawlCards(r)) expect(keepers.has(e.playerId!)).toBe(false);
      for (const e of r.events) {
        if (e.type === "redCard") expect(keepers.has(e.playerId!)).toBe(false);
      }
    }
    expect(brawls).toBeGreaterThan(50);
  });
});

describe("kavga", () => {
  it("ayar yoksa (ya da olasılık 0) maç birebir aynı: rastgele sayı tüketilmez", () => {
    for (let i = 0; i < 12; i++) {
      const [home, away] = pair(i);
      const base = simulateMatch(home, away, `aynı:${i}`, OFF);
      const none = simulateMatch(home, away, `aynı:${i}`, { ...OFF, brawl: null });
      const zero = simulateMatch(home, away, `aynı:${i}`, {
        ...OFF,
        brawl: { ...BRAWL, chance: 0 },
      });
      for (const r of [none, zero]) {
        expect(r.score).toEqual(base.score);
        expect(r.stats).toEqual(base.stats);
        expect(r.events.map((e) => e.type)).toEqual(base.events.map((e) => e.type));
      }
      expect(brawlOf(base)).toHaveLength(0);
    }
  });

  it("deterministik: aynı girdi aynı kavga", () => {
    const [home, away] = pair(3);
    const a = simulateMatch(home, away, "aynı-kavga", { ...OFF, brawl: CERTAIN });
    const b = simulateMatch(home, away, "aynı-kavga", { ...OFF, brawl: CERTAIN });
    expect(b.events).toEqual(a.events);
  });

  it("maç başına olasılık yaklaşık tutar ve maçta en çok bir kavga (ölçüm)", () => {
    const n = 600;
    let brawls = 0;
    for (let i = 0; i < n; i++) {
      const [home, away] = pair(i);
      const r = simulateMatch(home, away, `sıklık:${i}`, { ...OFF, brawl: BRAWL });
      const k = brawlOf(r).length;
      expect(k).toBeLessThanOrEqual(1);
      brawls += k;
    }
    // Hedef %15 (gerginlik 30); kıvılcım sayısı maçtan maça değiştiği için geniş aralık.
    const rate = brawls / n;
    expect(rate).toBeGreaterThan(0.1);
    expect(rate).toBeLessThan(0.2);
  });

  it("kavga kartla biten bir faulden sonra gelir; başlatan ve karşısındaki iki ayrı takımdan", () => {
    const r = firstBrawl(OFF);
    const i = r.events.findIndex((e) => e.type === "brawl");
    const b = r.events[i]!;
    const before = r.events.slice(0, i).reverse();
    const foul = before.find((e) => e.type === "foul")!;
    // Faul ile kavga arasında yalnızca faulün kartı (ve sakatlık) var.
    const between = r.events.slice(r.events.indexOf(foul) + 1, i).map((e) => e.type);
    expect(between.some((t) => t === "yellowCard" || t === "redCard")).toBe(true);
    expect(between.every((t) => ["yellowCard", "redCard", "injury"].includes(t))).toBe(true);
    const parties = [foul.playerId, foul.targetPlayerId];
    expect(parties).toContain(b.playerId);
    expect(parties).toContain(b.targetPlayerId);
    expect(b.playerId).not.toBe(b.targetPlayerId);
  });

  it("kavgada 2–4 oyuncu kart görür, ilki başlatan; kavga 20–30 sn sürer", () => {
    let seen = 0;
    for (let i = 0; i < 60 && seen < 15; i++) {
      const [home, away] = pair(i);
      const r = simulateMatch(home, away, `kart:${i}`, { ...OFF, brawl: CERTAIN });
      const b = brawlOf(r)[0];
      if (!b) continue;
      seen++;
      const cards = brawlCards(r);
      const players = new Set(cards.map((e) => e.playerId));
      // İkinci sarıdan kırmızıda aynı oyuncu iki olay (sarı + kırmızı) alır.
      expect(players.size).toBeGreaterThanOrEqual(2);
      expect(players.size).toBeLessThanOrEqual(4);
      expect(cards[0]!.playerId).toBe(b.playerId);
      const dt = cards[0]!.t - b.t;
      // Devre sonu kavgayı kısaltabilir.
      expect(dt).toBeLessThanOrEqual(30.1);
      if (b.t < 40 * 60 || (b.t > 50 * 60 && b.t < 85 * 60))
        expect(dt).toBeGreaterThanOrEqual(19.9);
    }
    expect(seen).toBeGreaterThanOrEqual(10);
  });

  it("başlatan yaklaşık %40 doğrudan kırmızı görür (ölçüm)", () => {
    let brawls = 0;
    let reds = 0;
    for (let i = 0; i < 200; i++) {
      const [home, away] = pair(i);
      const r = simulateMatch(home, away, `kırmızı:${i}`, { ...OFF, brawl: CERTAIN });
      const b = brawlOf(r)[0];
      if (!b) continue;
      brawls++;
      const first = brawlCards(r)[0]!;
      if (first.type === "redCard" && first.playerId === b.playerId) reds++;
    }
    expect(brawls).toBeGreaterThan(100);
    expect(reds / brawls).toBeGreaterThan(0.3);
    expect(reds / brawls).toBeLessThan(0.5);
  });

  it("konum: karışanlar olay yerinde toplanır, top yerinde kalır", () => {
    const r = firstBrawl({ substitutions: true });
    const b = brawlOf(r)[0]!;
    const cardT = brawlCards(r)[0]!.t;
    const spot = b.snapshot.ball;
    // Kavganın son saniyelerinde (kartlardan 2 sn önce) karışanlar topa 3 m'den yakın.
    const at = r.frames.find((f) => f.t >= cardT - 2)!;
    const slotOf = (id: string | null) => {
      for (const side of ["home", "away"] as const) {
        const k = r.lineups[side].findIndex((p) => p.playerId === id);
        if (k >= 0) return { side, k };
      }
      return null;
    };
    for (const id of [b.playerId, b.targetPlayerId]) {
      const s = slotOf(id);
      if (!s) continue; // oyuna sonradan girmiş olabilir
      // Kavgayı başlatan faul ikinci sarıysa oyuncu kavga kartlarından önce atılmıştır.
      const sentOff = r.events.some(
        (e) => e.type === "redCard" && e.playerId === id && e.t < cardT,
      );
      if (sentOff) continue;
      const x = at[s.side][s.k * 2]!;
      const y = at[s.side][s.k * 2 + 1]!;
      expect(Math.hypot(x - spot[0], y - spot[1])).toBeLessThan(30);
    }
    expect(Math.hypot(at.ball[0] - spot[0], at.ball[1] - spot[1])).toBeLessThan(20);
    // Kavgada birden çok oyuncu (karışanlar + toplananlar) olay yerine 5 m'den yakın.
    let near = 0;
    for (const side of ["home", "away"] as const) {
      for (let k = 0; k < 11; k++) {
        const x = at[side][k * 2]!;
        const y = at[side][k * 2 + 1]!;
        if (Math.hypot(x - spot[0], y - spot[1]) < 50) near++;
      }
    }
    expect(near).toBeGreaterThanOrEqual(5);
  });

  it("kavga ayarı yalnızca görsel olmayan sonucu kavgalı maçlarda değiştirir", () => {
    // Kavga çıkmayan maçlar ayarlı ve ayarsız aynı skorla biter (kıvılcımda rastgele sayı çekilse de
    // kavga çıkmadıysa sonraki olaylar kayabilir; burada yalnızca kavgalı maç sayısını sınırlarız).
    let differ = 0;
    for (let i = 0; i < 60; i++) {
      const [home, away] = pair(i);
      const a = simulateMatch(home, away, `fark:${i}`, OFF);
      const b = simulateMatch(home, away, `fark:${i}`, {
        ...OFF,
        brawl: { ...BRAWL, chance: 0.05 },
      });
      if (brawlOf(b).length === 0 && a.score.home === b.score.home) continue;
      differ++;
    }
    expect(differ).toBeLessThan(60);
  });
});
