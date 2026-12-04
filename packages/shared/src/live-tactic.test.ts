import { describe, expect, it } from "vitest";
import { FORMATION_LAYOUTS } from "./formation";
import {
  LiveTacticChangeSchema,
  liveOrderMinute,
  liveTacticLeadSeconds,
  liveTacticProblem,
  liveTacticStatus,
  liveTeamAt,
  type LiveTacticOrder,
} from "./live-tactic";
import type { MatchEvent } from "./match";
import { DEFAULT_INSTRUCTIONS, type Tactic } from "./tactic";

const tactic: Tactic = {
  formation: "4-4-2",
  lineup: FORMATION_LAYOUTS["4-4-2"].map((s, slot) => ({
    slot,
    playerId: `p${slot}`,
    role: s.role,
  })),
  bench: ["b0", "b1", "b2"],
  instructions: DEFAULT_INSTRUCTIONS,
};

const event = (
  t: number,
  type: MatchEvent["type"],
  playerId: string,
  target: string | null = null,
) =>
  ({
    seq: 0,
    t,
    minute: Math.floor(t / 60) + 1,
    type,
    side: "home",
    playerId,
    targetPlayerId: target,
    zone: null,
    xg: null,
    snapshot: { t, ball: [0, 0], home: [], away: [] },
  }) as unknown as MatchEvent;

const base = {
  fixtureId: "00000000-0000-4000-8000-000000000001",
  side: "home" as const,
  tactic,
  live: true,
  endMatchSeconds: 5400,
  windows: 3,
  leadSeconds: 90,
};

describe("canlı taktik", () => {
  it("devreye girme dakikası: en az `lead` saniye sonraki dakika başı", () => {
    expect(liveOrderMinute(600, 90)).toBe(12);
    expect(liveOrderMinute(630, 90)).toBe(12);
    expect(liveOrderMinute(631, 90)).toBe(13);
  });

  it("boş değişiklik geçersiz", () => {
    expect(LiveTacticChangeSchema.safeParse({}).success).toBe(false);
    expect(LiveTacticChangeSchema.safeParse({ instructions: DEFAULT_INSTRUCTIONS }).success).toBe(
      true,
    );
  });

  it("sahadakiler olaylardan ve emirlerden; atılan çıkar, giren yedekten düşer", () => {
    const order: LiveTacticOrder = {
      side: "home",
      minute: 30,
      change: { instructions: { ...DEFAULT_INSTRUCTIONS, mentality: 5 } },
    };
    const events = [event(600, "substitution", "b0", "p9"), event(1200, "redCard", "p3")];
    const team = liveTeamAt(tactic, "home", [order], events, 2000);
    expect(team.lineup.map((s) => s.playerId)).not.toContain("p9");
    expect(team.lineup.find((s) => s.slot === 9)!.playerId).toBe("b0");
    expect(team.lineup).toHaveLength(10);
    expect(team.sentOff).toEqual(["p3"]);
    expect(team.bench).toEqual(["b1", "b2"]);
    expect(team.subsUsed).toBe(1);
    expect(team.instructions.mentality).toBe(5);
    expect(liveTeamAt(tactic, "home", [order], events, 1799).instructions.mentality).toBe(3);
  });

  it("değişiklik denetimi", () => {
    const team = liveTeamAt(tactic, "home", [], [], 0);
    const sub = { outPlayerId: "p9", inPlayerId: "b0" };
    expect(liveTacticProblem(team, { substitutions: [sub] })).toBeNull();
    expect(liveTacticProblem(team, { substitutions: [{ ...sub, outPlayerId: "b1" }] })).toMatch(
      /sahada değil/,
    );
    expect(liveTacticProblem(team, { substitutions: [{ ...sub, inPlayerId: "p1" }] })).toMatch(
      /yedeklerde/,
    );
    // Diziliş değişiklikten sonraki 11'i içermeli; kaleci kalede kalır.
    const lineup = tactic.lineup.map((s) => (s.playerId === "p9" ? { ...s, playerId: "b0" } : s));
    expect(
      liveTacticProblem(team, { substitutions: [sub], shape: { formation: "4-4-2", lineup } }),
    ).toBeNull();
    expect(liveTacticProblem(team, { shape: { formation: "4-4-2", lineup } })).toMatch(/hepsi/);
    const swapped = tactic.lineup.map((s) =>
      s.slot === 0 ? { ...s, playerId: "p1" } : s.slot === 1 ? { ...s, playerId: "p0" } : s,
    );
    expect(liveTacticProblem(team, { shape: { formation: "4-4-2", lineup: swapped } })).toMatch(
      /Kaleci|Rol/,
    );
    expect(
      liveTacticProblem(team, {
        playerInstructions: [
          { playerId: "p5", freeRole: true },
          { playerId: "p6", freeRole: true },
        ],
      }),
    ).toMatch(/Serbest/);
    expect(
      liveTacticProblem(team, { playerInstructions: [{ playerId: "p0", focus: "passMore" }] }),
    ).toMatch(/kaleci/);
  });

  it("durum: bekleyen emir, pencereler, devre arası ve geç kalma", () => {
    const order = (minute: number): LiveTacticOrder => ({
      side: "home",
      minute,
      change: { instructions: DEFAULT_INSTRUCTIONS },
    });
    const open = liveTacticStatus({ ...base, orders: [], events: [], now: 600 });
    expect(open).toMatchObject({ open: true, nextMinute: 12, windows: { used: 0, total: 3 } });
    expect(liveTacticStatus({ ...base, orders: [order(12)], events: [], now: 650 })).toMatchObject({
      open: false,
      closedReason: "pending",
    });
    const used = [order(10), order(20), order(30)];
    expect(liveTacticStatus({ ...base, orders: used, events: [], now: 2000 })).toMatchObject({
      closedReason: "noWindows",
      windows: { used: 3 },
    });
    // Devre arası pencere saymaz: haklar bitse de devre arasına düşen değişiklik yapılabilir.
    const half = liveTacticStatus({ ...base, orders: used, events: [], now: 2600 });
    expect(half).toMatchObject({ open: true, nextMinute: 45 });
    expect(
      liveTacticStatus({ ...base, orders: [...used, order(45)], events: [], now: 2800 }),
    ).toMatchObject({ halfTimeUsed: true, closedReason: "noWindows" });
    expect(liveTacticStatus({ ...base, orders: [], events: [], now: 5340 }).closedReason).toBe(
      "tooLate",
    );
    expect(
      liveTacticStatus({ ...base, live: false, orders: [], events: [], now: 0 }).closedReason,
    ).toBe("notLive");
  });
});

describe("hızlı yayında devreye girme süresi", () => {
  it("1x–5x'te ayar aynen; hızlandıkça önden gönderilen kısım + işlem payı kadar uzar", () => {
    for (const speed of [1, 2, 3, 5] as const)
      expect(liveTacticLeadSeconds(90, 30, speed)).toBe(90);
    expect(liveTacticLeadSeconds(60, 30, 1)).toBe(60);
    expect(liveTacticLeadSeconds(90, 90, 15)).toBe(210);
    expect(liveTacticLeadSeconds(90, 180, 30)).toBe(390);
    expect(liveTacticLeadSeconds(90, 360, 60)).toBe(750);
    // 60x'ten 1x'e dönüldü: önceden gönderilen 300 saniyelik kısım bitene kadar süre uzun kalır.
    expect(liveTacticLeadSeconds(90, 300, 1)).toBe(360);
    // Maç sonuna yakın önden gönderilecek kısım kısalır; süre ayarın altına düşmez.
    expect(liveTacticLeadSeconds(90, 10, 1)).toBe(90);
  });
});
