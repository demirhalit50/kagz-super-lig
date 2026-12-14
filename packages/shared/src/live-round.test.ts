import { describe, expect, it } from "vitest";
import { GOAL_PAUSE_MS, BASE_PLAYBACK_RATE } from "./live";
import { LiveRoundSchema, liveRoundState, liveStandingRows } from "./live-round";
import type { StandingRow } from "./standings";

const START = 1_000_000;
/** 1x'te maç saniyesi `s`'ye varılan gerçek an (gol duraklamaları hariç). */
const realAt = (s: number) => START + (s / BASE_PLAYBACK_RATE) * 1000;

const events = [
  { type: "goal" as const, t: 600, side: "home" as const },
  { type: "addedTime" as const, t: 2700, side: null, added: 2 },
  { type: "halfTime" as const, t: 2820, side: null },
  { type: "goal" as const, t: 3000, side: "away" as const },
  { type: "fullTime" as const, t: 5500, side: null },
];
const base = { startedAtMs: START, speedChanges: [], endMatchSeconds: 5500, events };

describe("canlı maçın evresi, dakikası ve skoru (diğer maçlar)", () => {
  it("başlamadan bekliyor, 0-0, dakika yok", () => {
    expect(liveRoundState({ ...base, nowMs: START - 1 })).toEqual({
      phase: "waiting",
      score: { home: 0, away: 0 },
    });
  });

  it("gol yalnızca saat ona varınca sayılır; ilerisi hiç görünmez", () => {
    expect(liveRoundState({ ...base, nowMs: realAt(599) })).toMatchObject({
      phase: "live",
      clock: { minute: 10 },
      score: { home: 0, away: 0 },
    });
    expect(liveRoundState({ ...base, nowMs: realAt(600) + 1 }).score).toEqual({
      home: 1,
      away: 0,
    });
  });

  it("eklenen sürede 45+N, ikinci yarı 45'ten devam eder", () => {
    // Gol duraklaması (bir gol) gerçek zamanı kaydırır.
    const at = (s: number) => realAt(s) + GOAL_PAUSE_MS;
    expect(liveRoundState({ ...base, nowMs: at(2750) }).clock).toEqual({ minute: 45, added: 1 });
    expect(liveRoundState({ ...base, nowMs: at(2900) }).clock).toEqual({ minute: 47 });
  });

  it("saat sona varınca bitti, son skor; dakika yok", () => {
    const s = liveRoundState({ ...base, nowMs: realAt(5500) + 3 * GOAL_PAUSE_MS });
    expect(s).toEqual({ phase: "finished", score: { home: 1, away: 1 } });
  });

  it("hız değişikliği saati hızlandırır", () => {
    const fast = liveRoundState({
      ...base,
      speedChanges: [{ realMs: 0, speed: 60 }],
      nowMs: START + 120_000,
    });
    expect(fast.phase).toBe("finished");
  });
});

describe("canlı tablo süsü", () => {
  const row = (clubId: string, position: number): StandingRow => ({
    position,
    clubId,
    played: 0,
    won: 0,
    drawn: 0,
    lost: 0,
    goalsFor: 0,
    goalsAgainst: 0,
    goalDifference: 0,
    points: 0,
    form: [],
  });

  it("önceki sıra ve canlı işareti eklenir; şema geçer", () => {
    const rows = liveStandingRows(
      [row("a", 1), row("b", 2), row("c", 3)],
      [row("b", 1), row("a", 2), row("c", 3)],
      new Set(["a", "b"]),
    );
    expect(rows.map((r) => [r.clubId, r.previousPosition, r.live])).toEqual([
      ["b", 2, true],
      ["a", 1, true],
      ["c", 3, false],
    ]);
    expect(() =>
      LiveRoundSchema.parse({
        fixtureId: "f1",
        competition: "league",
        matches: [
          {
            fixtureId: "f1",
            homeClubId: "a",
            awayClubId: "b",
            phase: "live",
            clock: { minute: 12 },
            score: { home: 1, away: 0 },
          },
        ],
        standings: { rows },
      }),
    ).not.toThrow();
  });
});
