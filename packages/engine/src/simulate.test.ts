import {
  FRAME_INTERVAL_SECONDS,
  MatchEventSchema,
  MatchStatsSchema,
  PITCH_LENGTH,
  PITCH_WIDTH,
  PositionFrameSchema,
} from "@kagz/shared";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PITCH_L, PITCH_W, simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import { DEFAULT_ENGINE_CONFIG, ENGINE_VERSION } from "./types";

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
    // Hızlı yolda oyuncular hedef konumlarında (adım adım hareket yok): yalnızca konumlar farklı.
    const withoutSnapshots = (r: typeof result) => r.events.map((e) => ({ ...e, snapshot: null }));
    expect(noFrames.score).toEqual(result.score);
    expect(noFrames.stats).toEqual(result.stats);
    expect(noFrames.ratings).toEqual(result.ratings);
    expect(withoutSnapshots(noFrames)).toEqual(withoutSnapshots(result));
    expect(noFrames.frames).toHaveLength(0);
    for (const e of noFrames.events) PositionFrameSchema.parse(e.snapshot);
  });

  it("saniyede 2 konum örneği üretir", () => {
    // Maç, eklenen süreyle birlikte son olayın (maç sonu) anına kadar sürer.
    const end = result.events.at(-1)!.t;
    expect(end).toBeGreaterThan(DEFAULT_ENGINE_CONFIG.matchLengthSeconds);
    expect(result.frames).toHaveLength(end / FRAME_INTERVAL_SECONDS + 1);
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
      for (const x of e.snapshot.home.filter((_, i) => i % 2 === 0)) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(PITCH_L);
      }
      // Top çizgiden çıkabilir (auta giden şut kalenin arkasında durur), en çok 2 m.
      expect(e.snapshot.ball[0]).toBeGreaterThanOrEqual(-20);
      expect(e.snapshot.ball[0]).toBeLessThanOrEqual(PITCH_L + 20);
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

  it("devre arası 45 dakika + eklenen sürenin sonunda; saat hiçbir maçta geri gitmez", () => {
    const regulation = DEFAULT_ENGINE_CONFIG.matchLengthSeconds / 2;
    for (let i = 0; i < 40; i++) {
      const r = simulateMatch(home, away, `order:${i}`, { recordFrames: false });
      for (let k = 1; k < r.events.length; k++) {
        expect(r.events[k]!.t).toBeGreaterThanOrEqual(r.events[k - 1]!.t);
      }
      const ht = r.events.findIndex((e) => e.type === "halfTime");
      const added = r.events.find((e) => e.type === "addedTime")!.added!;
      const half = regulation + added * 60;
      expect(r.events[ht]).toMatchObject({ t: half, minute: 45, added });
      expect(r.events.slice(0, ht).every((e) => e.t <= half)).toBe(true);
      expect(r.events[ht + 1]).toMatchObject({ type: "kickoff", t: half, minute: 46 });
    }
  });

  it("ara puanlı (0,2 adımlı) özelliklerle de deterministiktir ve ara puan maçı değiştirir", () => {
    // GAME_DESIGN › Ara puanlar: sunucu özellikleri tam puan + beşte birlik adımla gönderir.
    const stepped = {
      ...home,
      players: home.players.map((p, i) => ({
        ...p,
        attributes: Object.fromEntries(
          Object.entries(p.attributes).map(([group, values]) => [
            group,
            Object.fromEntries(
              Object.entries(values).map(([k, v], j) => [k, v >= 20 ? 20 : v + ((i + j) % 5) / 5]),
            ),
          ]),
        ) as typeof p.attributes,
      })),
    };
    const a = simulateMatch(stepped, away, "seed-1", { recordFrames: false });
    const b = simulateMatch(stepped, away, "seed-1", { recordFrames: false });
    expect(b).toEqual(a);
    expect(() => MatchStatsSchema.parse(a.stats)).not.toThrow();
    for (const e of a.events) MatchEventSchema.parse(e);
    // Ara puan atılmaz: aynı kadronun tam puanlı hâli aynı tohumla başka bir maç oynar.
    const whole = simulateMatch(home, away, "seed-1", { recordFrames: false });
    expect(JSON.stringify(a.events)).not.toBe(JSON.stringify(whole.events));
  });

  it("motor sürümü çıktıda ve package.json ile aynı", () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
      version: string;
    };
    expect(result.meta.engineVersion).toBe(ENGINE_VERSION);
    expect(pkg.version).toBe(ENGINE_VERSION);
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
