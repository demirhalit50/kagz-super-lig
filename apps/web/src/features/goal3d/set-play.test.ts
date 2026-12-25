import { PITCH_LENGTH, PITCH_WIDTH } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import * as mock from "@/mocks/data";
import { mirrorFrame } from "../match/replay";
import { cornerFlight } from "./corner-scene";
import { describePlay, playFrame, trackOf } from "./play-track";
import { setActs, setBall, spotOf } from "./set-play";

const fixture = mock.fixturesWithScores().find((f) => f.id === "fx-1")!;
const { events, lineups } = mock.matchDetail(fixture);
const { frames } = mock.matchReplay(fixture);
describePlay(frames, events, lineups, true);
const track = trackOf(frames, 0.5);
const at = (t: number) => playFrame(frames, t, 0.5)!;
/** Topun çizildiği yer (m) ve sahne payı. */
const ballAt = (t: number, swapped = false) => {
  const f = swapped ? mirrorFrame(at(t)) : at(t);
  const b = setBall(track, f, t, swapped);
  const x = (f.ball[0] - PITCH_LENGTH / 2) / 10;
  const z = (f.ball[1] - PITCH_WIDTH / 2) / 10;
  return b
    ? { x: x + (b.x - x) * b.weight, z: z + (b.z - z) * b.weight, height: b.height }
    : { x, z, height: 0 };
};

describe("taç", () => {
  it("kayıttaki taçları kurar; atan atışta çizginin gerisinde ve yerinde durur", () => {
    const count = events.filter(
      (e, i) => e.type === "throwIn" && /pass|longThrow/.test(events[i + 1]!.type),
    );
    expect(track.throws.length).toBeGreaterThan(count.length * 0.9);
    for (const s of track.throws) {
      const spots = [-0.15, 0, 0.3].map((d) => spotOf(at(s.release + d), s.side, s.slot));
      for (const [x, y] of spots) {
        // Bilek çizgiden en az 40 cm geride: krampon burnu da sahaya girmez.
        expect(Math.min(Math.abs(y), Math.abs(y - PITCH_WIDTH))).toBeGreaterThanOrEqual(4);
        expect(y < 0 || y > PITCH_WIDTH).toBe(true);
        // Ayaklar kaymaz.
        expect(Math.hypot(x - spots[1]![0], y - spots[1]![1])).toBeLessThan(s.long ? 3 : 0.5);
      }
    }
  });

  it("top atış anına kadar atanın ellerinde, başının arkasından geçip önünden çıkar", () => {
    for (const s of track.throws) {
      const side = (t: number) => {
        const [px, py] = spotOf(at(t), s.side, s.slot);
        const b = ballAt(t);
        const dx = b.x - (px - PITCH_LENGTH / 2) / 10;
        const dz = b.z - (py - PITCH_WIDTH / 2) / 10;
        return { ahead: dx * s.dx + dz * s.dy, gap: Math.hypot(dx, dz), height: b.height };
      };
      for (let t = s.picked; t < s.release; t += 0.1) expect(side(t).gap).toBeLessThan(0.5);
      const back = side(s.release - 0.5 * s.pace);
      expect(back.ahead).toBeLessThan(-0.3);
      expect(back.height).toBeGreaterThan(1.4);
      const out = side(s.release - 0.001);
      expect(out.ahead).toBeGreaterThan(0.3);
      expect(out.height).toBeGreaterThan(1.8);
      // Elden çıkışta sıçrama yok.
      const a = ballAt(s.release - 0.01);
      const b = ballAt(s.release + 0.01);
      expect(Math.hypot(a.x - b.x, a.z - b.z, a.height - b.height)).toBeLessThan(0.9);
    }
  });
});

describe("korner", () => {
  it("top köşe yayının içinde bekler, vuruşta kavisli ve sürekli gider", () => {
    expect(track.corners.length).toBeGreaterThan(3);
    for (const c of track.corners) {
      const b = ballAt(c.kick - 0.3);
      const dx = PITCH_LENGTH / 20 - Math.abs(b.x);
      const dz = PITCH_WIDTH / 20 - Math.abs(b.z);
      expect(dx).toBeGreaterThan(0);
      expect(dz).toBeGreaterThan(0);
      expect(Math.hypot(dx, dz)).toBeLessThan(1);
      // Düz çizgiden sapma: orta kavislidir.
      const mid = cornerFlight(c, (c.kick + c.land) / 2);
      const off = (mid.x - c.x) * -c.dy + (mid.y - c.y) * c.dx;
      expect(Math.abs(off)).toBeGreaterThan(c.short ? -1 : 12);
      const end = cornerFlight(c, c.land);
      expect(Math.hypot(end.x - c.target.x, end.y - c.target.y)).toBeLessThan(0.01);
      let last = ballAt(c.kick - 0.02);
      for (let t = c.kick; t <= c.land; t += 0.02) {
        const now = ballAt(t);
        expect(Math.hypot(now.x - last.x, now.z - last.z)).toBeLessThan(1.1);
        last = now;
      }
    }
  });

  it("atan bayrak direğine girmez, markajcı adamının yanındadır", () => {
    for (const c of track.corners) {
      const flag = [c.x > 500 ? PITCH_LENGTH : 0, c.y > 300 ? PITCH_WIDTH : 0] as const;
      for (let t = c.set + 0.5; t < c.kick; t += 0.1) {
        const [x, y] = spotOf(at(t), c.who.side, c.who.slot);
        expect(Math.hypot(x - flag[0], y - flag[1])).toBeGreaterThan(3.5);
      }
      if (c.kick - c.from < 5) continue;
      const pairs = c.runners.filter((r) => r.marks && r.rival);
      expect(pairs.length).toBeGreaterThan(1);
    }
  });

  it("devre değişiminde sahne sahayla birlikte döner", () => {
    const c = track.corners[0]!;
    const t = c.set + 0.6;
    const key = (c.who.side === "home" ? 0 : 11) + c.who.slot;
    const plain = setActs(track, at(t), t, false)!.get(key)!;
    const turned = setActs(track, mirrorFrame(at(t)), t, true)!.get(key)!;
    expect(plain.kind).toBe("place");
    expect(turned.kind).toBe("place");
    expect(turned.x).toBeCloseTo(-plain.x);
    expect(turned.z).toBeCloseTo(-plain.z);
    expect(Math.cos(turned.yaw - plain.yaw)).toBeCloseTo(-1);
  });
});

describe("duran topta ışınlanma yok", () => {
  it("beklerken, koşarken ve vuruşta kimse bir karede sıçramaz", () => {
    for (const id of ["fx-1", "fx-2"]) {
      const fx = mock.fixturesWithScores().find((f) => f.id === id)!;
      const detail = mock.matchDetail(fx);
      const record = mock.matchReplay(fx).frames;
      describePlay(record, detail.events, detail.lineups, true);
      const subs = detail.events.filter((e) => e.type === "substitution").map((e) => e.t);
      for (const p of trackOf(record, 0.5).setPieces) {
        let before = playFrame(record, p.from - 0.5, 0.5)!;
        for (let t = p.from - 0.45; t < p.kick + 1; t += 0.05) {
          const now = playFrame(record, t, 0.5)!;
          // Oyuncu değişikliğinde yuva kenardaki yeni oyuncuya geçer.
          const swap = subs.some((s) => Math.abs(s - t) < 5);
          for (const side of swap ? [] : (["home", "away"] as const))
            for (let slot = 1; slot < 11; slot++) {
              const [x, y] = spotOf(now, side, slot);
              if (y > PITCH_WIDTH || y < 0) continue;
              const [px, py] = spotOf(before, side, slot);
              if (py > PITCH_WIDTH || py < 0) continue;
              expect(Math.hypot(x - px, y - py)).toBeLessThan(16);
            }
          before = now;
        }
      }
    }
  });
});
