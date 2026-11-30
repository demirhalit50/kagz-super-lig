import type { MatchEvent, MatchLineups, PositionFrame } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { describeEvent } from "./commentary";
import {
  BASE_PLAYBACK_RATE,
  SPEEDS,
  ballCarrier,
  computeLiveStats,
  eventCountAt,
  goalTimes,
  interpolateFrame,
} from "./replay";
import { firstGoalCrossed } from "./useReplayClock";

const frame = (t: number, x: number): PositionFrame => ({
  t,
  ball: [x, 100],
  home: Array.from({ length: 22 }, () => x),
  away: Array.from({ length: 22 }, () => x * 2),
});

const snap = frame(0, 0);
const ev = (p: Partial<MatchEvent>): MatchEvent => ({
  seq: 0,
  t: 0,
  minute: 1,
  type: "pass",
  side: "home",
  playerId: null,
  targetPlayerId: null,
  zone: 4,
  xg: null,
  snapshot: snap,
  ...p,
});

describe("oynatma hızı", () => {
  it("1x'te 90 dakikalık maç 30 dakikada biter, hızlar 1x ve 2x", () => {
    expect((90 * 60) / BASE_PLAYBACK_RATE / 60).toBe(30);
    expect([...SPEEDS]).toEqual([1, 2]);
  });
});

describe("interpolateFrame", () => {
  const frames = [frame(0, 0), frame(0.5, 100), frame(1, 200), frame(1.5, 300)];

  it("örnek noktalarından tam olarak geçer", () => {
    expect(interpolateFrame(frames, 0.5)!.ball[0]).toBe(100);
    expect(interpolateFrame(frames, 1)!.home[0]).toBe(200);
  });

  it("düz çizgide giden noktada aradaki değer komşuların arasında ve yumuşak", () => {
    const f = interpolateFrame(frames, 0.75)!;
    expect(f.ball[0]).toBeCloseTo(150);
    expect(f.away[0]).toBeCloseTo(300);
  });

  it("sınırların dışında son/ilk örneğe sabitlenir", () => {
    expect(interpolateFrame(frames, 99)!.ball[0]).toBe(300);
    expect(interpolateFrame(frames, -5)!.ball[0]).toBe(0);
    expect(interpolateFrame([], 1)).toBeNull();
  });
});

describe("gol yardımcıları", () => {
  const events = [
    ev({ seq: 0, t: 0, type: "kickoff" }),
    ev({ seq: 1, t: 40, type: "goal", side: "away" }),
    ev({ seq: 2, t: 90, type: "goal", side: "home" }),
  ];

  it("eventCountAt t anına kadarki olayları sayar", () => {
    expect(eventCountAt(events, -1)).toBe(0);
    expect(eventCountAt(events, 40)).toBe(2);
    expect(eventCountAt(events, 1000)).toBe(3);
  });

  it("goalTimes golleri ve takımlarını verir", () => {
    expect(goalTimes(events)).toEqual([
      { t: 40, side: "away" },
      { t: 90, side: "home" },
    ]);
  });

  it("firstGoalCrossed yalnızca ilerlerken geçilen ilk golü bulur", () => {
    expect(firstGoalCrossed([40, 90], 30, 50)).toBe(40);
    expect(firstGoalCrossed([40, 90], 40, 80)).toBeNull(); // golün tam üstünden başlıyoruz
    expect(firstGoalCrossed([40, 90], 30, 100)).toBe(40);
  });
});

describe("ballCarrier", () => {
  const entry = (slot: number, id: string) => ({
    slot,
    playerId: id,
    shirtNumber: slot + 1,
    name: id,
    position: "MO",
  });
  const lineups: MatchLineups = {
    home: Array.from({ length: 11 }, (_, i) => entry(i, `h${i}`)),
    away: Array.from({ length: 11 }, (_, i) => entry(i, `a${i}`)),
  };
  const events = [
    ev({ seq: 0, type: "pass", side: "home", playerId: "h4", targetPlayerId: "h9" }),
    ev({ seq: 1, type: "foul", side: "away", playerId: "a3" }),
    ev({ seq: 2, type: "dribble", side: "away", playerId: "a7" }),
  ];

  it("pasta top alıcıdadır, faul gibi olaylar atlanır", () => {
    expect(ballCarrier(events, 2, lineups)).toEqual({ side: "home", slot: 9 });
    expect(ballCarrier(events, 3, lineups)).toEqual({ side: "away", slot: 7 });
    expect(ballCarrier(events, 0, lineups)).toBeNull();
    expect(ballCarrier(events, 3, null)).toBeNull();
  });
});

describe("computeLiveStats", () => {
  const events = [
    ev({ seq: 0, t: 0, type: "kickoff", side: "home" }),
    ev({ seq: 1, t: 30, type: "interception", side: "away" }),
    ev({ seq: 2, t: 40, type: "shot", side: "away", xg: 0.3 }),
    ev({ seq: 3, t: 41, type: "goal", side: "away", xg: 0.3 }),
    ev({ seq: 4, t: 80, type: "shot", side: "home", xg: 0.1 }),
  ];

  it("t anına kadarki skoru ve xG'yi hesaplar", () => {
    const s = computeLiveStats(events, 50);
    expect(s.score).toEqual({ home: 0, away: 1 });
    expect(s.xg).toEqual({ home: 0, away: 0.3 });
    expect(s.shots).toEqual({ home: 0, away: 1 });
  });

  it("topa sahip olma toplamı 100", () => {
    const s = computeLiveStats(events, 60);
    expect(s.possession.home + s.possession.away).toBe(100);
    expect(s.possession.home).toBe(50); // 30 sn ev, 30 sn deplasman
  });
});

describe("describeEvent", () => {
  const name = (id: string | null) => (id === "p9" ? "Ali Kaya" : "?");
  const team = (s: MatchEvent["side"]) => (s === "home" ? "Ev" : "Dep");

  it("golü anlatır, rutin pası atlar", () => {
    expect(describeEvent(ev({ type: "goal", playerId: "p9" }), name, team)).toContain("Ali Kaya");
    expect(describeEvent(ev({ type: "pass" }), name, team)).toBeNull();
  });
});
