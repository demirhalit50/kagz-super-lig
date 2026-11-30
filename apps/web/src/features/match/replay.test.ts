import type { MatchEvent, PositionFrame } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { describeEvent } from "./commentary";
import { computeLiveStats, interpolateFrame } from "./replay";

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

describe("interpolateFrame", () => {
  const frames = [frame(0, 0), frame(0.5, 100), frame(1, 200)];

  it("örnekler arasında doğrusal ara değer verir", () => {
    const f = interpolateFrame(frames, 0.25)!;
    expect(f.ball[0]).toBe(50);
    expect(f.home[0]).toBe(50);
    expect(f.away[0]).toBe(100);
  });

  it("sınırların dışında son/ilk örneğe sabitlenir", () => {
    expect(interpolateFrame(frames, 99)!.ball[0]).toBe(200);
    expect(interpolateFrame(frames, -5)!.ball[0]).toBe(0);
    expect(interpolateFrame([], 1)).toBeNull();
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
