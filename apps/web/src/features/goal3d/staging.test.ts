import type { Side } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import * as mock from "@/mocks/data";
import { interpolateFrame, lineupsAt } from "../match/replay";
import { describePlay, playFrame, trackOf } from "./play-track";
import { FOUL_LEAD } from "./staging";

// Mock maçlar gerçek motordan gelir: birkaçı birlikte yeterli faul ve şut verir.
const matches = mock
  .fixturesWithScores()
  .filter((f) => f.score)
  .slice(0, 4)
  .map((f) => {
    const { events, lineups } = mock.matchDetail(f);
    const { frames } = mock.matchReplay(f);
    describePlay(frames, events, lineups);
    return { events, lineups, frames, track: trackOf(frames, 0.5) };
  });
const other = (s: Side): Side => (s === "home" ? "away" : "home");

describe("faul sahnesi", () => {
  const fouls = matches.flatMap(({ events, lineups, frames }) =>
    events.flatMap((e, i) => {
      if (e.type !== "foul" || !e.side) return [];
      const now = lineupsAt(lineups, events, i)!;
      const a = now[e.side].find((p) => p.playerId === e.playerId)?.slot;
      const b = now[other(e.side)].find((p) => p.playerId === e.targetPlayerId)?.slot;
      if (a === undefined || b === undefined) return [];
      const spots = (view: typeof interpolateFrame, t: number) => {
        const f = view(frames, t, 0.5)!;
        const team = f[e.side!];
        const rival = f[other(e.side!)];
        return [team[2 * a]!, team[2 * a + 1]!, rival[2 * b]!, rival[2 * b + 1]!] as const;
      };
      return [{ e, spots, next: events.slice(i + 1).find((v) => v.type === "freeKick") }];
    }),
  );

  it("düdükten hemen önce iki oyuncu temas mesafesindedir", () => {
    expect(fouls.length).toBeGreaterThan(20);
    for (const { e, spots } of fouls) {
      const [ax, ay, bx, by] = spots(playFrame, e.t - FOUL_LEAD);
      expect(Math.hypot(ax - bx, ay - by)).toBeLessThan(12);
    }
    const far = fouls.filter(({ e, spots }) => {
      const [ax, ay, bx, by] = spots(interpolateFrame, e.t - FOUL_LEAD);
      return Math.hypot(ax - bx, ay - by) > 12;
    });
    expect(far.length).toBeGreaterThan(fouls.length / 3);
  });

  it("yerdeki oyuncu kaymaz, yetişen oyuncu ışınlanmaz", () => {
    for (const { e, spots, next } of fouls) {
      if (next && next.t - e.t > 12) {
        const [, , x0, y0] = spots(playFrame, e.t + 0.8);
        const [, , x1, y1] = spots(playFrame, e.t + 3.5);
        expect(Math.hypot(x1 - x0, y1 - y0)).toBeLessThan(6);
      }
      for (let t = e.t - 4; t < e.t; t += 0.25) {
        const [x0, y0] = spots(playFrame, t);
        const [x1, y1] = spots(playFrame, t + 0.25);
        const [rx0, ry0] = spots(interpolateFrame, t);
        const [rx1, ry1] = spots(interpolateFrame, t + 0.25);
        // Kayıttaki kadro değişikliği (yeni oyuncu eskisinin yerine geçer) sayılmaz.
        if (Math.hypot(rx1 - rx0, ry1 - ry0) > 25) continue;
        // 0,25 sn'de 3 m: 12 m/sn.
        expect(Math.hypot(x1 - x0, y1 - y0)).toBeLessThan(30);
      }
    }
  });
});

describe("şut sahnesi", () => {
  /** Topun kalecinin hizasından geçerken ona yanal uzaklığı (dm). */
  const passes = (type: "goal" | "save", view: typeof interpolateFrame) =>
    matches.flatMap(({ events, frames, track }) =>
      events.flatMap((e, i) => {
        const shot = events[i - 1];
        if (e.type !== type || shot?.type !== "shot" || !shot.side) return [];
        const hold = track.holds.find(
          (h) =>
            !h.slot && h.side === other(shot.side!) && Math.abs(h.from - e.t) < 3 && h.until > e.t,
        );
        if (!hold) return [];
        const right = shot.side === "home";
        const side = other(shot.side);
        for (let t = hold.from + 0.02; t < hold.until; t += 0.02) {
          const f = view(frames, t, 0.5)!;
          const x = f[side][0]! + (right ? -5 : 5);
          if (right ? f.ball[0] >= x : f.ball[0] <= x)
            return [{ gap: Math.abs(f.ball[1] - f[side][1]!), xg: shot.xg ?? 0.2, y: f.ball[1] }];
        }
        return [];
      }),
    );

  it("gol olan top kalecinin içinden geçmez ve iki direğin arasından girer", () => {
    const goals = passes("goal", playFrame);
    expect(goals.length).toBeGreaterThan(4);
    for (const g of goals) expect(g.gap).toBeGreaterThan(5);
    for (const { events, frames, track } of matches)
      for (const e of events) {
        if (e.type !== "goal") continue;
        const hold = track.holds.find((h) => !h.slot && Math.abs(h.start - e.t) < 3);
        if (!hold) continue;
        const { ball } = playFrame(frames, hold.until - 0.3, 0.5)!;
        expect(Math.abs(ball[1] - 340)).toBeLessThan(37);
      }
  });

  it("kaleci kolay şutu kucaklar, ötekilere uzanır; erişemeyeceği yere gitmez", () => {
    const saves = passes("save", playFrame);
    expect(saves.length).toBeGreaterThan(10);
    for (const s of saves) expect(s.gap).toBeLessThan(24);
    const stretched = saves.filter((s) => s.gap > 7).length;
    expect(stretched).toBeGreaterThan(saves.length * 0.35);
  });

  it("şut havadayken kaleci yerinde yüklenir, kayıp gitmez", () => {
    for (const { frames, track } of matches)
      for (const h of track.holds.filter((v) => !v.slot)) {
        const a = playFrame(frames, h.from + 0.05, 0.5)![h.side];
        const b = playFrame(frames, h.until - 0.05, 0.5)![h.side];
        // Uzun süren şutta uzanmadan önce birkaç yan adım atar, sonra yeri değişmez.
        expect(Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!)).toBeLessThan(h.glide ? 20 : 5);
      }
  });
});
