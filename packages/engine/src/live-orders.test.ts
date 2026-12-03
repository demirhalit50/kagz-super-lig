import type { LiveTacticOrder, MatchVerification } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import type { EngineTeam, MatchResult } from "./types";
import { replayVerification } from "./verify";

/**
 * Canlı taktik değişikliği (GAME_DESIGN › Canlı taktik değişikliği): emir dakika sınırında devreye
 * girer; emirden önceki her şey (olaylar ve görsel hareketin ileriye bakışından önceki konumlar)
 * emirsiz maçla birebir aynıdır.
 */

const [A, B] = makeBalancedTeams("live-orders", 2) as [EngineTeam, EngineTeam];
const ON = { substitutions: true } as const;
/** Görsel hareketin ileriye baktığı süre (maç saniyesi): emirden bu kadar önceki konumlar aynı. */
const MOVEMENT_LOOKAHEAD = 30;

const starter = (team: EngineTeam, slot: number) =>
  team.tactic.lineup.find((s) => s.slot === slot)!.playerId;

/** Emirsiz maçta o dakikada sahadaki oyuncular (yuvaya göre; kırmızı kart görenin yeri boş). */
const onPitch = (minute: number, base?: MatchResult) => {
  const lineup = A.tactic.lineup.map((s) => ({ ...s, playerId: s.playerId as string | null }));
  for (const e of base?.events ?? []) {
    if (e.side !== "home" || e.t >= minute * 60) continue;
    const at = lineup.find(
      (s) => s.playerId === (e.type === "substitution" ? e.targetPlayerId : e.playerId),
    );
    if (!at) continue;
    if (e.type === "substitution") at.playerId = e.playerId;
    else if (e.type === "redCard") at.playerId = null;
  }
  return lineup;
};

/**
 * Oyuncu değişikliği, formasyon, talimatlar ve oyuncu talimatı birlikte. Çıkan ve giren, emirsiz
 * maçta o dakikaya kadar oyundan çıkmamış / oyuna girmemiş oyunculardan seçilir.
 */
const fullOrder = (minute: number, base?: MatchResult): LiveTacticOrder => {
  const gone = new Set(
    (base?.events ?? [])
      .filter((e) => e.side === "home" && e.t < minute * 60 + 60)
      .filter((e) => ["substitution", "redCard", "injury"].includes(e.type))
      .flatMap((e) => [e.playerId, e.targetPlayerId]),
  );
  const out = [9, 10, 8, 7, 6].map((slot) => starter(A, slot)).find((id) => !gone.has(id))!;
  const incoming = A.tactic.bench.find((id) => !gone.has(id))!;
  return {
    side: "home",
    minute,
    unfamiliarity: 0.1,
    change: {
      substitutions: [{ outPlayerId: out, inPlayerId: incoming }],
      shape: {
        formation: "3-5-2",
        lineup: onPitch(minute, base).flatMap((s) =>
          s.playerId === null
            ? []
            : [{ ...s, playerId: s.playerId === out ? incoming : s.playerId }],
        ),
      },
      instructions: { ...A.tactic.instructions, mentality: 5, pressing: 5, tempo: 5 },
      playerInstructions: [{ playerId: incoming, positioning: "getForward", freeRole: true }],
    },
  };
};

describe("canlı taktik emirleri", () => {
  it("emir yoksa sonuç eskisiyle aynı", () => {
    const a = simulateMatch(A, B, "live:none", ON);
    const b = simulateMatch(A, B, "live:none", ON, []);
    expect(b).toEqual(a);
  });

  it("emirden önceki olaylar ve konumlar birebir aynı; sonrası emirle oynanır", () => {
    let changedAfter = 0;
    for (let i = 0; i < 6; i++) {
      const seed = `live:same:${i}`;
      const minute = 30 + i * 8;
      const base = simulateMatch(A, B, seed, ON);
      const order = fullOrder(minute, base);
      const live = simulateMatch(A, B, seed, ON, [order]);
      const at = minute * 60;
      // Olaylar (konum kaydı hariç) emrin anına kadar, konumlar ileriye bakış süresi öncesine kadar aynı.
      const cut = at - MOVEMENT_LOOKAHEAD;
      const before = (r: typeof base) =>
        r.events
          .filter((e) => e.t < at)
          .map(({ snapshot, ...e }) => ({ ...e, snapshot: e.t < cut ? snapshot : null }));
      expect(before(live)).toEqual(before(base));
      expect(live.frames.filter((f) => f.t < cut)).toEqual(base.frames.filter((f) => f.t < cut));
      expect(live.condition.filter((s) => s.minute < minute)).toEqual(
        base.condition.filter((s) => s.minute < minute),
      );

      const sub = live.events.find(
        (e) =>
          e.type === "substitution" && e.playerId === order.change.substitutions![0]!.inPlayerId,
      );
      expect(sub).toBeDefined();
      // Emir dakika sınırından sonraki ilk dakika kontrolünde uygulanır (aksiyon bitince).
      expect(sub!.t).toBeGreaterThanOrEqual(at);
      expect(sub!.t).toBeLessThan(at + 60);
      expect(sub!.targetPlayerId).toBe(order.change.substitutions![0]!.outPlayerId);
      expect(
        live.events.some((e) => e.type === "tacticChange" && e.side === "home" && e.t === sub!.t),
      ).toBe(true);
      if (JSON.stringify(live.events) !== JSON.stringify(base.events)) changedAfter++;
    }
    expect(changedAfter).toBe(6);
  });

  it("devre arası emri (45. dakika) ikinci yarı başlamadan uygulanır", () => {
    const r = simulateMatch(A, B, "live:half", ON, [fullOrder(45)]);
    const halfTime = r.events.findIndex((e) => e.type === "halfTime");
    const sub = r.events.findIndex((e) => e.type === "substitution" && e.side === "home");
    expect(sub).toBeGreaterThan(-1);
    expect(sub).toBeLessThan(halfTime);
    expect(r.events[sub]!.t).toBeGreaterThanOrEqual(45 * 60);
  });

  it("canlı değişiklikten sonra o takımın senaryoları kapanır", () => {
    const withScenarios: EngineTeam = {
      ...A,
      tactic: {
        ...A.tactic,
        scenarios: {
          losing: { mentality: 5 },
          winning: { mentality: 1 },
          drawingLate: { tempo: 5 },
        },
      },
    };
    let scenarioChanges = 0;
    for (let i = 0; i < 20; i++) {
      const order: LiveTacticOrder = {
        side: "home",
        minute: 1,
        change: { instructions: { ...A.tactic.instructions, width: 5 } },
      };
      const live = simulateMatch(withScenarios, B, `live:scen:${i}`, ON, [order]);
      expect(live.events.some((e) => e.type === "tacticChange" && e.side === "home")).toBe(false);
      const base = simulateMatch(withScenarios, B, `live:scen:${i}`, ON);
      scenarioChanges += base.events.filter(
        (e) => e.type === "tacticChange" && e.side === "home",
      ).length;
    }
    // Emirsiz maçlarda senaryolar devreye giriyordu: test boşa geçmiyor.
    expect(scenarioChanges).toBeGreaterThan(0);
  });

  it("geçersiz parçalar yok sayılır: olmayan oyuncu, kullanılmış yedek, bozuk diziliş", () => {
    const bad: LiveTacticOrder = {
      side: "away",
      minute: 20,
      change: {
        substitutions: [
          { outPlayerId: "yok", inPlayerId: B.tactic.bench[0]! },
          { outPlayerId: starter(B, 5), inPlayerId: starter(A, 5) },
        ],
        shape: {
          formation: "4-3-3",
          lineup: [{ playerId: starter(B, 1), slot: 0, role: "goalkeeper" }],
        },
      },
    };
    const base = simulateMatch(A, B, "live:bad", { ...ON, substitutions: false });
    const r = simulateMatch(A, B, "live:bad", { ...ON, substitutions: false }, [bad]);
    expect(r.events.some((e) => e.type === "substitution")).toBe(false);
    expect(r.events.some((e) => e.type === "tacticChange" && e.side === "away")).toBe(false);
    expect(r.score).toEqual(base.score);
  });

  it("doğrulama emirlerle yeniden oynatır", () => {
    const orders = [fullOrder(60)];
    const config = { ...ON, recordFrames: false };
    const r = simulateMatch(A, B, "live:verify", config, orders);
    const v: Pick<
      MatchVerification,
      "seed" | "input" | "score" | "stats" | "engineVersion" | "liveOrders"
    > = {
      seed: "live:verify",
      input: { config, home: A, away: B },
      score: r.score,
      stats: r.stats,
      engineVersion: r.meta.engineVersion,
      liveOrders: orders,
    };
    expect(replayVerification(v).ok).toBe(true);
    expect(replayVerification({ ...v, liveOrders: [] }).ok).toBe(false);
  });
});
