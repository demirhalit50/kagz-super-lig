import {
  HALF_TIME_MINUTE,
  liveFirstHalfEnd,
  liveOrderTime,
  matchPeriods,
  type LiveTacticOrder,
  type MatchVerification,
} from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { HALF_TIME_ORDER_MINUTE } from "./context";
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

/**
 * Emrin devreye girdiği an (geçen süre): ikinci yarıda ilk yarının eklenen süresi kadar ileride
 * (shared `liveOrderTime`; GAME_DESIGN › Uzatma dakikaları).
 */
const orderTime = (minute: number, base?: MatchResult) =>
  liveOrderTime({ minute }, base ? liveFirstHalfEnd(base.events) : undefined);

const starter = (team: EngineTeam, slot: number) =>
  team.tactic.lineup.find((s) => s.slot === slot)!.playerId;

/** Emirsiz maçta o dakikada sahadaki oyuncular (yuvaya göre; kırmızı kart görenin yeri boş). */
const onPitch = (minute: number, base?: MatchResult) => {
  const lineup = A.tactic.lineup.map((s) => ({ ...s, playerId: s.playerId as string | null }));
  for (const e of base?.events ?? []) {
    if (e.side !== "home" || e.t >= orderTime(minute, base)) continue;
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
      .filter((e) => e.side === "home" && e.t < orderTime(minute, base) + 60)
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
      const at = orderTime(minute, base);
      // Olaylar (konum kaydı hariç) emrin anına kadar, konumlar ileriye bakış süresi öncesine kadar aynı.
      const cut = at - MOVEMENT_LOOKAHEAD;
      const before = (r: typeof base) =>
        r.events
          .filter((e) => e.t < at)
          .map(({ snapshot, ...e }) => ({ ...e, snapshot: e.t < cut ? snapshot : null }));
      expect(before(live)).toEqual(before(base));
      expect(live.frames.filter((f) => f.t < cut)).toEqual(base.frames.filter((f) => f.t < cut));
      // Kondisyon örnekleri geçen dakikayladır.
      expect(live.condition.filter((s) => s.minute * 60 < at)).toEqual(
        base.condition.filter((s) => s.minute * 60 < at),
      );

      const sub = live.events.find(
        (e) =>
          e.type === "substitution" && e.playerId === order.change!.substitutions![0]!.inPlayerId,
      );
      expect(sub).toBeDefined();
      // Emir dakika sınırından sonraki ilk dakika kontrolünde uygulanır (aksiyon bitince). Sınırda
      // penaltı ve gol sevinci sürüyorsa santrayı bekler (`live:same:0`: penaltı golü, +97 sn).
      expect(sub!.t).toBeGreaterThanOrEqual(at);
      expect(sub!.t).toBeLessThan(at + 150);
      expect(sub!.targetPlayerId).toBe(order.change!.substitutions![0]!.outPlayerId);
      expect(
        live.events.some((e) => e.type === "tacticChange" && e.side === "home" && e.t === sub!.t),
      ).toBe(true);
      if (JSON.stringify(live.events) !== JSON.stringify(base.events)) changedAfter++;
    }
    expect(changedAfter).toBe(6);
  });

  it("devre arası emri (45. dakika) ikinci yarı başlamadan uygulanır", () => {
    // Emir, emirsiz maçta o ana kadar oyundan çıkmamış oyunculardan kurulur (sakatlık değişikliği).
    const order = fullOrder(45, simulateMatch(A, B, "live:half", ON));
    const r = simulateMatch(A, B, "live:half", ON, [order]);
    const halfTime = r.events.findIndex((e) => e.type === "halfTime");
    const incoming = order.change!.substitutions![0]!.inPlayerId;
    const sub = r.events.findIndex((e) => e.type === "substitution" && e.playerId === incoming);
    expect(sub).toBeGreaterThan(-1);
    expect(sub).toBeLessThan(halfTime);
    // İlk yarının eklenen süresi bitince (devre düdüğüyle aynı anda).
    expect(r.events[sub]!.t).toBe(r.events[halfTime]!.t);
    expect(r.events[sub]!.t).toBeGreaterThan(45 * 60);
  });

  it("devre arası dakikası shared ile aynı; ilk yarının eklenen süresinde 44. dakikanın emri uygulanır", () => {
    expect(HALF_TIME_ORDER_MINUTE).toBe(HALF_TIME_MINUTE);
    // 46. dakikanın emri ikinci yarının ilk dakikası dolunca (46:00), ilk yarının eklenen süresi
    // kadar ileride devreye girer.
    const base = simulateMatch(A, B, "live:second", ON);
    const half = matchPeriods(base.events).firstHalfEnd!;
    expect(half).toBeGreaterThan(45 * 60);
    const order = fullOrder(46, base);
    const r = simulateMatch(A, B, "live:second", ON, [order]);
    const incoming = order.change!.substitutions![0]!.inPlayerId;
    const sub = r.events.find((e) => e.type === "substitution" && e.playerId === incoming)!;
    expect(sub.t).toBeGreaterThanOrEqual(half + 60);
    expect(sub.t).toBeLessThan(half + 120);
    expect(sub.minute).toBe(47);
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
      // Emir ilk adımın sonunda işler: ilk saniyelerde kazanılan penaltı saati o adımda birkaç dakika
      // atlatırsa golün senaryosu emirden önce devreye girebilir. Emirden sonrasına bakılır.
      const after = live.events.filter((e) => e.t > 300);
      expect(after.some((e) => e.type === "tacticChange" && e.side === "home")).toBe(false);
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

describe("menajer izlerken antrenör karışmaz (Halit kararı, 2026-12-06)", () => {
  const watch = (side: "home" | "away", minute: number, on: boolean): LiveTacticOrder => ({
    side,
    minute,
    managerWatching: on,
  });
  const config = { ...ON, recordFrames: false };
  const autoSubs = (r: MatchResult, side: "home" | "away", from = 0, to = Infinity) =>
    r.events.filter((e) => e.type === "substitution" && e.side === side && e.t >= from && e.t < to)
      .length;

  it("izlerken otomatik değişiklik yok; rakibinki sürer; ayrılınca antrenör devralır", () => {
    let base = 0;
    let away = 0;
    let after = 0;
    for (let i = 0; i < 20; i++) {
      const seed = `live:watch:${i}`;
      const plain = simulateMatch(A, B, seed, config);
      base += autoSubs(plain, "home");
      const watched = simulateMatch(A, B, seed, config, [watch("home", 1, true)]);
      expect(autoSubs(watched, "home")).toBe(0);
      away += autoSubs(watched, "away");
      const left = simulateMatch(A, B, seed, config, [
        watch("home", 1, true),
        watch("home", 75, false),
      ]);
      expect(autoSubs(left, "home", 0, 75 * 60)).toBe(0);
      after += autoSubs(left, "home", 75 * 60);
    }
    expect(base).toBeGreaterThan(0);
    expect(away).toBeGreaterThan(0);
    expect(after).toBeGreaterThan(0);
  });

  it("izlerken senaryo geçişi yok", () => {
    const scenario: EngineTeam = {
      ...A,
      tactic: { ...A.tactic, scenarios: { losing: { mentality: 5 }, winning: { mentality: 1 } } },
    };
    let changes = 0;
    for (let i = 0; i < 20; i++) {
      const seed = `live:watch-scenario:${i}`;
      const plain = simulateMatch(scenario, B, seed, config);
      changes += plain.events.filter((e) => e.type === "tacticChange" && e.side === "home").length;
      const watched = simulateMatch(scenario, B, seed, config, [watch("home", 1, true)]);
      // İzleme emri 1. dakikada geçerli olur: ilk dakikadaki golle (sevinçten sonra) açılan senaryo
      // sayılmaz.
      if (watched.events.some((e) => e.type === "goal" && e.t < 60)) continue;
      expect(
        watched.events.some((e) => e.type === "tacticChange" && e.side === "home" && e.t >= 60),
      ).toBe(false);
    }
    expect(changes).toBeGreaterThan(0);
  });

  it("izleme emri değişiklik saymaz ve doğrulamada yeniden oynatılır", () => {
    const orders = [watch("home", 10, true)];
    const r = simulateMatch(A, B, "live:watch-verify", config, orders);
    const v: Pick<
      MatchVerification,
      "seed" | "input" | "score" | "stats" | "engineVersion" | "liveOrders"
    > = {
      seed: "live:watch-verify",
      input: { config, home: A, away: B },
      score: r.score,
      stats: r.stats,
      engineVersion: r.meta.engineVersion,
      liveOrders: orders,
    };
    expect(replayVerification(v).ok).toBe(true);
  });
});
