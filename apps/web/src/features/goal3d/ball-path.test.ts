import { describe, expect, it } from "vitest";
import * as mock from "@/mocks/data";
import { legImpacts, recentImpacts, squashAt } from "./ball-impacts";
import { shotPosition } from "./clip";
import { legProgress, setWetTurf } from "./cross-kinds";
import { groundPlay } from "./duels";
import { passSteps } from "./ground-pass";
import { motionWindow } from "./motion";
import { describePlay, legSpot, playFrame, trackOf } from "./play-track";

const fixture = mock.fixturesWithScores().find((f) => f.score)!;
const { frames } = mock.matchReplay(fixture);
const { events, lineups } = mock.matchDetail(fixture);
describePlay(frames, events, lineups, true);
const legs = trackOf(frames, 0.5).legs;
const bouncing = legs.filter((l) => l.loft?.keep && l.loft.land < l.b.t - 0.3);

describe("topun yolu", () => {
  it("sekmede yer sürekli kalır, hız çimde düşer", () => {
    expect(bouncing.length).toBeGreaterThan(20);
    for (const leg of bouncing) {
      const down = (leg.loft!.land - leg.a.t) / leg.travel;
      expect(legProgress(leg, 0)).toBeCloseTo(0);
      expect(legProgress(leg, 1)).toBeCloseTo(1);
      const e = 1e-4;
      const before = legProgress(leg, down) - legProgress(leg, down - e);
      const after = legProgress(leg, down + e) - legProgress(leg, down);
      expect(after).toBeGreaterThan(0);
      expect(after).toBeLessThan(before * 0.75);
      let last = 0;
      for (let u = 0.02; u <= 1; u += 0.02) {
        const s = legProgress(leg, u);
        expect(s).toBeGreaterThanOrEqual(last);
        last = s;
      }
    }
  });

  it("ıslak çimde top hızını daha çok korur ve daha kısa seker", () => {
    setWetTurf(true);
    const copy = frames.map((f) => ({ ...f }));
    describePlay(copy, events, lineups, true);
    const wet = trackOf(copy, 0.5).legs;
    setWetTurf(false);
    for (const leg of bouncing) {
      const twin = wet.find((l) => l.a.t === leg.a.t && l.loft?.keep);
      if (!twin) continue;
      expect(twin.loft!.keep!).toBeGreaterThan(leg.loft!.keep!);
      expect(twin.loft!.hops[0]!).toBeLessThanOrEqual(leg.loft!.hops[0]! + 1e-9);
    }
  });

  // Denetim (2026-12-24): 45 dakikada onlarca kez top ayak değmeden öne atlıyordu.
  it("oyunda atlamaz ve kimse yakında değilken hızlanmaz", () => {
    const step = 0.04;
    let jumps = 0;
    let pushes = 0;
    let pushed = -1;
    let win = motionWindow(events, lineups, frames, 0.5, 0, false);
    const path: { x: number; z: number; near: number; open: boolean }[] = [];
    for (let t = 20; t < 620; t += step) {
      if (Math.floor(t) !== Math.floor(t - step))
        win = motionWindow(events, lineups, frames, 0.5, Math.floor(t), false);
      const now = events.filter((e) => e.t <= t).at(-1);
      const raw = playFrame(frames, t, 0.5)!;
      const { frame } = groundPlay(
        passSteps(win.actions, raw, t, false),
        win.contacts,
        t,
        win.height(t, raw),
        false,
        { frames, interval: 0.5, lineups, sentOff: new Set() },
      );
      const [x, z] = shotPosition(
        win.actions,
        t,
        (frame.ball[0] - 525) / 10,
        (frame.ball[1] - 340) / 10,
      );
      let near = Infinity;
      for (const team of [frame.home, frame.away])
        for (let j = 0; j < team.length; j += 2)
          near = Math.min(
            near,
            Math.hypot((team[j]! - 525) / 10 - x, (team[j + 1]! - 340) / 10 - z),
          );
      const open =
        !raw.hidden && ["pass", "dribble", "tackle", "interception"].includes(now?.type ?? "");
      path.push({ x, z, near, open });
      if (path.length < 7) continue;
      const seen = path.slice(-7);
      if (!seen.every((p) => p.open)) continue;
      const v = seen.slice(1).map((p, i) => Math.hypot(p.x - seen[i]!.x, p.z - seen[i]!.z) / step);
      if (v[3]! > 1.7 * Math.max(v[2]!, v[4]!) + 15) jumps++;
      const gain = (v[4]! + v[5]! - v[0]! - v[1]!) / 2;
      if (gain > 6 && Math.min(...seen.map((p) => p.near)) > 1.5) {
        // Aynı an birkaç örnekte birden görünür.
        if (t - pushed > 0.35) pushes++;
        pushed = t;
      }
    }
    expect(jumps).toBeLessThanOrEqual(1);
    // Dördüncüsü sınırda: 297,5. sn'deki pasta vuran oyuncu topa 1,6 m kala (ölçüt 1,5 m).
    expect(pushes).toBeLessThanOrEqual(4);
  }, 60_000);
});

describe("çimle temas", () => {
  it("uçuşun yolundadır ve aynı an hep aynı izi verir", () => {
    for (const leg of bouncing) {
      const hits = legImpacts(leg).filter((h) => !h.kick);
      for (const h of hits) {
        const [x, y] = legSpot(leg, h.t);
        expect(h.x).toBeCloseTo((x - 525) / 10);
        expect(h.z).toBeCloseTo((y - 340) / 10);
        expect(Math.hypot(h.dx, h.dz)).toBeCloseTo(1, 1);
        expect(recentImpacts(legs, h.t + 0.1)).toContainEqual(h);
      }
    }
  });

  it("top temasta kısa süre ezilir ve eski biçimine döner", () => {
    expect(squashAt(-0.01, 1, true)).toBe(0);
    expect(squashAt(0, 1, true)).toBeGreaterThan(0.2);
    expect(squashAt(0.2, 1, true)).toBe(0);
  });
});
