import type { Side } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import * as mock from "@/mocks/data";
import { coachAt, warmups } from "./bench";
import { LYING, medicsAt } from "./care";
import { FINALE_SECONDS, moodAt } from "./finale";
import { motionWindow } from "./motion";
import { describePlay, playFrame, trackOf } from "./play-track";

// Mock maçlar gerçek motordan gelir (staging.test.ts ile aynı desen).
const matches = mock
  .fixturesWithScores()
  .filter((f) => f.score)
  .slice(0, 12)
  .map((f) => {
    const { events, lineups } = mock.matchDetail(f);
    const { frames } = mock.matchReplay(f);
    describePlay(frames, events, lineups, true);
    return { score: f.score!, events, lineups, frames, track: trackOf(frames, 0.5) };
  });
const spot = (frames: Parameters<typeof playFrame>[0], t: number, side: Side, slot: number) => {
  const f = playFrame(frames, t, 0.5)!;
  return [f[side][2 * slot]!, f[side][2 * slot + 1]!] as const;
};

describe("maç sonu", () => {
  it("kazanan skordan bulunur; beraberlikte yalnızca tokalaşılır", () => {
    for (const { score, track } of matches) {
      const f = track.finale!;
      expect(f.winner).toBe(
        score.home === score.away ? null : score.home > score.away ? "home" : "away",
      );
      expect(f.moods.some((m) => m.kind === "shake")).toBe(true);
      if (!f.winner) {
        expect(f.fans).toBeUndefined();
        expect(f.moods.every((m) => m.kind === "shake")).toBe(true);
      }
    }
  });

  it("tokalaşanlar karşı karşıya, kol boyu uzaklıktadır", () => {
    for (const { frames, track } of matches) {
      const shakes = track.finale!.moods.filter((m) => m.kind === "shake");
      for (let i = 0; i < shakes.length; i += 2) {
        const [a, b] = [shakes[i]!, shakes[i + 1]!];
        const t = a.until - 2;
        const [ax, ay] = spot(frames, t, a.side, a.slot);
        const [bx, by] = spot(frames, t, b.side, b.slot);
        expect(Math.hypot(ax - bx, ay - by)).toBeGreaterThan(9);
        expect(Math.hypot(ax - bx, ay - by)).toBeLessThan(13);
        expect(moodAt(track.finale, t, a.side, a.slot)?.weight).toBeGreaterThan(0.9);
      }
    }
  });

  it("kazanan takım kendi taraftarının önünde toplanır, kimse ışınlanmaz, top durur", () => {
    let n = 0;
    for (const { events, lineups, frames, track } of matches) {
      const { fans, t } = track.finale!;
      const ball = playFrame(frames, t, 0.5)!.ball;
      expect(playFrame(frames, t + 30, 0.5)!.ball).toEqual(ball);
      if (!fans) continue;
      n++;
      // Maç ikinci yarıda biter, saha çevrilidir: ev sahibinin tribünü kayıtta sağdadır.
      expect(fans.x > 525).toBe(fans.side === "home");
      for (const s of fans.slots) {
        const [x] = spot(frames, t + FINALE_SECONDS - 2, fans.side, s.slot);
        expect(Math.abs(x - fans.x)).toBeLessThan(12);
      }
      for (const side of ["home", "away"] as const)
        for (let slot = 0; slot < 11; slot++)
          for (let u = 0; u < FINALE_SECONDS; u += 0.5) {
            const a = spot(frames, t + u, side, slot);
            const b = spot(frames, t + u + 0.5, side, slot);
            expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(65);
          }
      const { actions } = motionWindow(events, lineups, frames, 0.5, Math.floor(t + 45), true);
      expect(actions.filter((a) => a.kind === "celebrate").length).toBeGreaterThanOrEqual(10);
    }
    expect(n).toBeGreaterThan(3);
  });
});

describe("sakatlık", () => {
  const cares = matches.flatMap((m) => m.track.cares.map((c) => ({ ...m, c })));

  it("sağlık ekibi yerdeki oyuncunun başına gelir, oyuncu kenara çıkar", () => {
    expect(cares.length).toBeGreaterThan(2);
    for (const { frames, events, lineups, c } of cares) {
      const at = (t: number) => medicsAt([c], t, () => [...spot(frames, t, c.side, c.slot)]);
      const busy = at(c.there + 5)!;
      const [x, y] = spot(frames, c.there + 5, c.side, c.slot);
      expect(Math.hypot(x - c.x, y - c.y)).toBeLessThan(14);
      for (const m of busy) {
        expect(Math.hypot(m.x - x, m.y - y)).toBeLessThan(14);
        expect(m.gesture?.kind).toBe("tend");
      }
      const [lx, ly] = spot(frames, c.arrive + 0.3, c.side, c.slot);
      expect(Math.hypot(lx - c.lineX, ly - c.lineY)).toBeLessThan(5);
      expect(at(c.t + 1)).toBeNull();
      const { actions } = motionWindow(events, lineups, frames, 0.5, Math.floor(c.t + 20), false);
      const own = actions.filter((a) => a.side === c.side && a.slot === c.slot);
      expect(own.some((a) => a.kind === "injured")).toBe(true);
      expect(c.arrive).toBeGreaterThan(c.t + LYING);
      expect(c.arrive).toBeLessThan(c.resume);
    }
  });
});

describe("kulübe", () => {
  it("teknik direktör kendi golüne sevinir, yediği gole üzülür", () => {
    const { events } = matches[0]!;
    const i = events.findIndex((e) => e.type === "goal");
    const goal = events[i]!;
    const other: Side = goal.side === "home" ? "away" : "home";
    expect(coachAt(events, i + 1, goal.side!, goal.t + 5, 0, 0).gesture?.kind).toBe("raise");
    expect(coachAt(events, i + 1, other, goal.t + 5, 0, 0).gesture?.kind).toBe("regret");
  });

  it("oyuna giren yedek artık ısınmaz", () => {
    const { lineups } = matches[0]!;
    const [first] = warmups(lineups, new Set(), "home");
    expect(first).toBeDefined();
    const rest = warmups(lineups, new Set([first!.playerId]), "home");
    expect(rest.some((p) => p.playerId === first!.playerId)).toBe(false);
  });
});
