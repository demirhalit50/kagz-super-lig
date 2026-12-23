import { describe, expect, it } from "vitest";
import * as mock from "@/mocks/data";
import { interpolateFrame } from "../match/replay";
import { assistantAt } from "./assistants";
import { signals } from "./intent";
import { describePlay, playFrame, trackOf } from "./play-track";
import { boardAt, extrasAt, shownPlayer } from "./swaps";

// Mock maçlar gerçek motordan gelir (staging.test.ts ile aynı desen).
const matches = mock
  .fixturesWithScores()
  .filter((f) => f.score)
  .slice(0, 4)
  .map((f) => {
    const { events, lineups } = mock.matchDetail(f);
    const { frames } = mock.matchReplay(f);
    describePlay(frames, events, lineups, true);
    return { events, lineups, frames, track: trackOf(frames, 0.5) };
  });

describe("oyuncu değişikliği", () => {
  const swaps = matches.flatMap((m) => m.track.swaps.map((s) => ({ ...m, s })));
  // Sakatlanan oyuncu zaten kenardadır, ayrı sahnedir (care.ts).
  const walked = swaps.filter(
    (v) =>
      v.s.walk &&
      !v.track.cares.some(
        (c) => c.side === v.s.side && c.slot === v.s.slot && c.resume === v.s.asked,
      ),
  );

  it("çoğu oyun durunca yapılır; o ana kadar sahada eski oyuncu görünür", () => {
    expect(swaps.length).toBeGreaterThan(15);
    expect(walked.length / swaps.length).toBeGreaterThan(0.7);
    for (const { track, frames, s } of walked) {
      expect(s.t - s.asked).toBeLessThanOrEqual(100);
      if (s.t > s.asked)
        expect(shownPlayer(track.swaps, s.t - 0.01, s.side, s.slot)?.playerId).toBe(
          s.before.playerId,
        );
      expect(shownPlayer(track.swaps, s.t, s.side, s.slot)).toBeUndefined();
      const [a, b] = [frames[Math.ceil(s.t * 2)]!.ball, frames[Math.floor((s.t + 8) * 2)]!.ball];
      expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(17);
    }
  });

  it("çıkan bıraktığı yerden yürür, giren kenardan gelip yerine oturur", () => {
    for (const { track, frames, s } of walked) {
      const w = s.walk!;
      const j = 2 * s.slot;
      const left = extrasAt(track.swaps, s.t).find((e) => e.player.playerId === s.before.playerId)!;
      const raw = interpolateFrame(frames, s.t, 0.5)![s.side];
      expect(Math.hypot(left.x - raw[j]!, left.y - raw[j + 1]!)).toBeLessThan(3);
      const start = playFrame(frames, s.t + 0.5, 0.5)![s.side];
      expect(Math.hypot(start[j]! - w.x, start[j + 1]! - w.line)).toBeLessThan(3);
      const end = playFrame(frames, w.settled + 0.5, 0.5)![s.side];
      const target = interpolateFrame(frames, w.settled + 0.5, 0.5)![s.side];
      // Korner beklenirken giren oyuncu ceza sahasındaki yerine geçer (corner-scene.ts).
      const corner = track.corners.some((c) => w.settled > c.from - 3 && w.settled < c.land + 2);
      if (!corner)
        expect(Math.hypot(end[j]! - target[j]!, end[j + 1]! - target[j + 1]!)).toBeLessThan(20);
      const board = boardAt(track.swaps, s.t)!;
      expect(board.raise).toBeGreaterThan(0.5);
    }
  });
});

describe("yan hakemler", () => {
  it("kendi yarılarının çizgisinde insan hızıyla koşar", () => {
    const { frames, track } = matches[0]!;
    for (const who of [0, 1] as const) {
      let last: number | undefined;
      for (let t = 60; t < 1800; t += 0.5) {
        const p = assistantAt(frames, 0.5, track.flags, [525, 340], t, who);
        if (who === 0) expect(p.x).toBeGreaterThan(515);
        else expect(p.x).toBeLessThan(535);
        if (last !== undefined) expect(Math.abs(p.x - last)).toBeLessThan(39);
        last = p.x;
      }
    }
  });

  it("ofsaytta hücum yönündeki yan hakem bayrağı havaya kaldırır", () => {
    let n = 0;
    for (const { events, frames, track } of matches)
      for (const e of events) {
        if (e.type !== "offside") continue;
        n++;
        const who = e.side === "home" ? 0 : 1;
        const at = (w: 0 | 1, t: number) =>
          assistantAt(frames, 0.5, track.flags, e.snapshot!.ball, t, w);
        expect(at(who, e.t + 2).raise).toBeCloseTo(1);
        expect(at(who, e.t + 2).aim).toEqual([0, 0, 1]);
        expect(at(who, e.t - 0.1).aim[2] === 1 && at(who, e.t - 0.1).raise > 0).toBe(false);
      }
    expect(n).toBeGreaterThan(4);
  });
});

describe("tepkiler", () => {
  it("golü yiyen kaleci çöker, savunma başını eğer, santrada biter", () => {
    const { events, lineups, frames, track } = matches[0]!;
    const goal = events.find((e) => e.t === track.parties[0]!.t)!;
    const keeper = goal.side === "home" ? 11 : 0;
    const at = (t: number) => signals({ events, lineups, frames, interval: 0.5 } as never, t, null);
    expect(at(goal.t + 6)?.get(keeper)?.kind).toBe("slam");
    expect(at(goal.t + 6)?.get(keeper + 3)?.kind).toBe("regret");
    const next = events.find((e) => e.t > goal.t)!;
    expect(at(next.t - 0.05)?.get(keeper)?.weight ?? 0).toBeLessThan(0.1);
  });
});
