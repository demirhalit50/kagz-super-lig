import type { PositionFrame } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { fixturesWithScores, matchDetail, matchReplay } from "@/mocks/data";
import { ACTION_LEAD } from "./clip";
import { missDive } from "./miss-dive";
import { motionWindow } from "./motion";
import { describePlay, playFrame, trackOf } from "./play-track";
import { setActs, setBall } from "./set-play";

const games = fixturesWithScores()
  .filter((f) => f.status === "played")
  .slice(0, 3)
  .map((fixture) => {
    const { events, lineups } = matchDetail(fixture);
    const { frames } = matchReplay(fixture);
    describePlay(frames, events, lineups, true);
    return { events, lineups, frames, track: trackOf(frames, 0.5) };
  });
const keeperOf = (f: PositionFrame, side: "home" | "away") => [f[side][0]!, f[side][1]!] as const;

describe("ortaya çıkan kaleci", () => {
  const claims = games.flatMap((g) => g.track.claims!.map((c) => ({ ...g, c })));

  it("topu kalesinin önünde, başının üstünde yumruklar; top savunmacının önüne düşer", () => {
    expect(claims.length).toBeGreaterThan(3);
    for (const { frames, track, events, c } of claims) {
      const f = playFrame(frames, c.hit)!;
      const [kx, ky] = keeperOf(f, c.keeper.side);
      expect(Math.hypot(f.ball[0] - kx, f.ball[1] - ky)).toBeLessThan(9);
      expect(setBall(track, f, c.hit, false)!.height).toBeGreaterThan(2.2);
      expect(setActs(track, f, c.hit, false)!.get(c.keeper.side === "home" ? 0 : 11)!.kind).toBe(
        "punch",
      );
      // Topu kayıtta kesen takım alır.
      const cross = events.findIndex((e) => e.seq === c.seq);
      expect(events[cross + 1]!.side).toBe(c.keeper.side);
    }
  });

  it("top uçuş boyunca sıçramaz, kaleci ışınlanmaz", () => {
    for (const { frames, c } of claims) {
      let before = playFrame(frames, c.hit - 1.6)!;
      for (let t = c.hit - 1.55; t < c.hit + 2.8; t += 0.05) {
        const f = playFrame(frames, t)!;
        const [ax, ay] = keeperOf(before, c.keeper.side);
        const [bx, by] = keeperOf(f, c.keeper.side);
        expect(Math.hypot(bx - ax, by - ay)).toBeLessThan(6);
        if (t > c.kick + 0.1 && t < c.met + 0.1)
          expect(Math.hypot(f.ball[0] - before.ball[0], f.ball[1] - before.ball[1])).toBeLessThan(
            24,
          );
        before = f;
      }
    }
  });
});

describe("auta çıkan şutta atlayış", () => {
  const path = (x: number, z: number, y: number) =>
    missDive("away", {
      release: 10,
      ball: (t) => {
        const u = (t - 10) / 0.6;
        return { x: 52.5 - x + x * u, y: 0.11 + y * u, z: z * u };
      },
      keeper: () => [50.5, 0],
    });

  it("yakından auta giden her topa, topun yönüne göre atlar", () => {
    expect(path(12, 5, 0.2)!.missMove).toBe("low");
    expect(path(12, 7.5, 1.4)!.missMove).toBe("stretch");
    expect(path(12, -5, 3)!.missMove).toBe("reach");
    expect(path(12, 0.2, 3.4)!.missMove).toBe("jump");
    expect(path(12, 6, 1)!.reach!.side).toBe(-path(12, -6, 1)!.reach!.side!);
    expect(path(12, 8, 1)!.reach!.lateral).toBeLessThanOrEqual(2.7);
  });

  it("uzaktan, direğin çok açığından geçen topu izler", () => {
    expect(path(35, 7.5, 1)).toBeUndefined();
    expect(path(35, 4.5, 1)).toBeDefined();
    expect(path(12, 12, 1)).toBeUndefined();
  });

  it("maçta yakından auta giden şutların neredeyse hepsinde kaleci atlar", () => {
    let close = 0;
    let dived = 0;
    for (const { events, lineups, frames } of games)
      events.forEach((e, i) => {
        if (e.type !== "shot" || events[i + 1]?.type !== "miss") return;
        const x = e.snapshot.ball[0];
        if (Math.hypot((e.side === "home" ? 1050 : 0) - x, e.snapshot.ball[1] - 340) > 150) return;
        close++;
        const { actions } = motionWindow(events, lineups, frames, 0.5, Math.floor(e.t) + 1, false);
        if (
          actions.some(
            (a) => a.nearMiss && a.side !== e.side && Math.abs(a.t + ACTION_LEAD.dive - e.t) < 3,
          )
        )
          dived++;
      });
    expect(close).toBeGreaterThan(5);
    expect(dived / close).toBeGreaterThan(0.85);
  });
});
