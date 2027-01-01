import type { PositionFrame, Side } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { fixturesWithScores, matchDetail, matchReplay } from "@/mocks/data";
import { describePlay, playFrame, trackOf } from "./play-track";

const games = fixturesWithScores()
  .filter((f) => f.status === "played")
  .slice(0, 2)
  .map((fixture) => {
    const { events, lineups } = matchDetail(fixture);
    const { frames } = matchReplay(fixture);
    describePlay(frames, events, lineups, true);
    return { events, lineups, frames };
  });
const spot = (f: PositionFrame, side: Side, slot: number) =>
  [f[side][2 * slot]!, f[side][2 * slot + 1]!] as const;

describe("top temassız hareket etmez", () => {
  it("topun ayaktan çıktığı anların neredeyse hepsinde başında bir oyuncu vardır", () => {
    for (const { frames } of games) {
      const track = trackOf(frames, 0.5);
      let total = 0;
      const lonely: number[] = [];
      for (const leg of track.legs) {
        const { a, b } = leg;
        if (leg.fetch || Math.hypot(b.x - a.x, b.y - a.y) < 40) continue;
        // Taçta top eldedir.
        if (track.throws.some((s) => a.t > s.dead && a.t < s.end)) continue;
        const f = playFrame(frames, a.t)!;
        if (f.hidden) continue;
        total++;
        let near = Infinity;
        for (const side of ["home", "away"] as const)
          for (let slot = 0; slot < 11; slot++) {
            const [x, y] = spot(f, side, slot);
            near = Math.min(near, Math.hypot(x - f.ball[0], y - f.ball[1]));
          }
        if (near > 12.5) lonely.push(a.t);
      }
      expect(total).toBeGreaterThan(600);
      expect(lonely.length / total).toBeLessThan(0.008);
    }
  });

  it("topa yetişen oyuncu koşar, ışınlanmaz", () => {
    for (const { frames } of games)
      for (const r of trackOf(frames, 0.5).reaches) {
        let before: readonly [number, number] | undefined;
        for (let t = Math.max(0, r.t - r.rise); t < r.t + r.fall; t += 0.1) {
          const now = spot(playFrame(frames, t)!, r.who.side, r.who.slot);
          if (before) expect(Math.hypot(now[0] - before[0], now[1] - before[1])).toBeLessThan(13);
          before = now;
        }
      }
  });
});

describe("sürerken hamle ve omuz mücadelesi", () => {
  it("koşular çeşitlenir; aynı kayıt hep aynı hamleleri verir", () => {
    for (const { frames, events, lineups } of games) {
      const { moves, shoves } = trackOf(frames, 0.5).weaves!;
      expect(moves.length).toBeGreaterThan(30);
      expect(new Set(moves.map((m) => m.skill)).size).toBe(4);
      expect(shoves.length).toBeGreaterThan(0);
      const copy = structuredClone(frames);
      describePlay(copy, events, lineups, true);
      expect(trackOf(copy, 0.5).weaves).toEqual({ moves, shoves });
    }
  });

  it("hamlede top ayağın yanında kalır, oyuncu sahadan çıkmaz", () => {
    for (const { frames } of games)
      for (const m of trackOf(frames, 0.5).weaves!.moves)
        for (let t = m.t - 0.4; t <= m.t + 0.4; t += 0.1) {
          const f = playFrame(frames, t)!;
          const [x, y] = spot(f, m.who.side, m.who.slot);
          expect(Math.hypot(f.ball[0] - x, f.ball[1] - y)).toBeLessThan(16);
          expect(x > 0 && x < 1050 && y > 0 && y < 680).toBe(true);
        }
  });

  it("hamle top ayaktan çıkmadan biter: pas ve şutun yolu eğilmez", () => {
    for (const { frames } of games) {
      const track = trackOf(frames, 0.5);
      for (const m of track.weaves!.moves) {
        const leg = track.legs.find((l) => l.a.t > m.t)!;
        expect(m.end).toBeLessThanOrEqual(leg.a.t + 0.01);
      }
    }
  });

  it("omuz mücadelesinde ikili yan yanadır", () => {
    for (const { frames } of games)
      for (const s of trackOf(frames, 0.5).weaves!.shoves) {
        const f = playFrame(frames, (s.from + s.until) / 2)!;
        const a = spot(f, s.carrier.side, s.carrier.slot);
        const b = spot(f, s.rival.side, s.rival.slot);
        expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(13);
      }
  });
});
