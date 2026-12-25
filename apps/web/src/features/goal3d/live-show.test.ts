import type { Side } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import * as mock from "@/mocks/data";
import { interpolateFrame } from "../match/replay";
import { attackZoom, shotAt, shotView } from "./director";
import { motionWindow } from "./motion";
import { describePlay, playFrame, trackOf } from "./play-track";
import { wallSize } from "./wall";

// Mock maçlar gerçek motordan gelir (staging.test.ts ile aynı desen).
const load = (from: number, to: number) =>
  mock
    .fixturesWithScores()
    .filter((f) => f.score)
    .slice(from, to)
    .map((f) => {
      const { events, lineups } = mock.matchDetail(f);
      const { frames } = mock.matchReplay(f);
      describePlay(frames, events, lineups, true);
      return { events, lineups, frames, track: trackOf(frames, 0.5) };
    });
const matches = load(0, 4);
const spot = (f: ReturnType<typeof playFrame>, side: Side, slot: number) =>
  [f![side][2 * slot]!, f![side][2 * slot + 1]!] as const;

describe("canlı maçta gol sevinci", () => {
  const parties = matches.flatMap((m) => m.track.parties.map((p) => ({ ...m, p })));

  it("takım golcünün çevresinde toplanır, santrada herkes kayıttaki yerindedir", () => {
    expect(parties.length).toBeGreaterThan(5);
    for (const { frames, events, p } of parties) {
      const f = playFrame(frames, p.until - 2, 0.5);
      const [x, y] = spot(f, p.side, p.slot);
      expect(Math.hypot(x - p.x, y - p.y)).toBeLessThan(3);
      const near = p.members.filter((m) => {
        const [mx, my] = spot(f, p.side, m.slot);
        return Math.hypot(mx - x, my - y) < 30;
      });
      const next = events.find(
        (e) => e.t > p.t && (e.type === "kickoff" || e.type === "halfTime"),
      )!;
      // Devre bitmek üzereyken yalnızca yakındakiler yetişir.
      if (next.t - p.t > 70) expect(near.length).toBeGreaterThanOrEqual(5);
      for (const slot of [p.slot, ...p.members.map((m) => m.slot)]) {
        const a = spot(playFrame(frames, next.t, 0.5), p.side, slot);
        const b = spot(interpolateFrame(frames, next.t, 0.5), p.side, slot);
        expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(20);
      }
    }
  });

  it("oyuncular koşarak gelir ve döner, ışınlanmaz", () => {
    for (const { frames, p } of parties)
      for (const slot of [p.slot, ...p.members.map((m) => m.slot)])
        for (let t = p.t + 1; t < p.until + 25; t += 0.5) {
          const a = spot(playFrame(frames, t, 0.5), p.side, slot);
          const b = spot(playFrame(frames, t + 0.5, 0.5), p.side, slot);
          const c = spot(interpolateFrame(frames, t, 0.5), p.side, slot);
          const d = spot(interpolateFrame(frames, t + 0.5, 0.5), p.side, slot);
          // Kayıttaki sıçrama (devre arası dizilişi, kadro değişikliği) sayılmaz.
          if (Math.hypot(c[0] - d[0], c[1] - d[1]) > 50) continue;
          // 0,5 sn'de 6 m: 12 m/sn.
          expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(60);
        }
  });

  it("golcü koşarken değil, varınca sevinir; gol tekrarında bu sahne kurulmaz", () => {
    const { events, lineups, frames, p } = parties[0]!;
    const at = (t: number) =>
      motionWindow(events, lineups, frames, 0.5, Math.floor(t), false).actions.filter(
        (a) =>
          a.kind === "celebrate" &&
          a.side === p.side &&
          a.slot === p.slot &&
          t >= a.t &&
          t < a.t + (a.duration ?? 4.6),
      );
    expect(at(p.t + 1.5)).toHaveLength(0);
    expect(at(p.gathered + 3).length).toBeGreaterThan(0);
    describePlay(frames, events, lineups);
    expect(trackOf(frames, 0.5).parties).toHaveLength(0);
    describePlay(frames, events, lineups, true);
  });
});

describe("serbest vuruş barajı", () => {
  const walls = matches.flatMap((m) => m.track.walls.map((w) => ({ ...m, w })));

  it("uzaklığa göre 3–5 kişi, uzak vuruşta baraj yok", () => {
    expect([180, 240, 300, 400].map((d) => wallSize(d, true))).toEqual([5, 4, 3, 0]);
    expect(wallSize(300, false)).toBe(2);
  });

  it("vuruşta 9,15 m'de yan yana dururlar", () => {
    expect(walls.filter((v) => v.w.direct).length).toBeGreaterThan(2);
    for (const { frames, w } of walls) {
      const f = playFrame(frames, w.kick, 0.5);
      const places = w.slots.map((slot) => spot(f, w.side, slot));
      for (const [x, y] of places) {
        expect(Math.hypot(x - w.ballX, y - w.ballY)).toBeGreaterThan(90);
        expect(Math.hypot(x - w.ballX, y - w.ballY)).toBeLessThan(105);
      }
      for (let i = 1; i < places.length; i++) {
        const [a, b] = [places[i - 1]!, places[i]!];
        expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(10);
      }
    }
  });

  // Maç başına ~1 direkt vuruş var, çoğu baraja çarpar: aşan top için dört maç yetmeyebilir.
  it("kaleye giden top barajın üstünden aşar, yanından geçer ya da barajda kalır", () => {
    const more = load(4, 8).flatMap((m) => m.track.walls.map((w) => ({ ...m, w })));
    const direct = [...walls, ...more].filter((v) => v.w.direct);
    const over = direct.filter((v) => v.w.over);
    expect(over.length).toBeGreaterThan(0);
    for (const { events, track, w } of direct) {
      if (w.over) continue;
      const shot = events.findIndex((e) => e.type === "shot" && Math.abs(e.t - w.kick) < 4);
      if (events[shot + 1]?.type === "block") continue;
      // Aşmayan ve çarpmayan top barajın yanından geçmiştir, içinden değil.
      const leg = track.legs.find((l) => !l.fetch && Math.abs(l.a.t - w.kick) < 0.05)!;
      const [ux, uy] = [(w.x - w.ballX) / 91.5, (w.y - w.ballY) / 91.5];
      const [dx, dy] = [leg.b.x - leg.a.x, leg.b.y - leg.a.y];
      const beside = Math.abs(((dy * ux - dx * uy) * 91.5) / (dx * ux + dy * uy));
      expect(beside).toBeGreaterThan((w.slots.length / 2) * 7.4 + 8);
    }
    for (const { events, lineups, frames, w } of over) {
      const t = w.over!.t;
      const motion = motionWindow(events, lineups, frames, 0.5, Math.floor(t), false);
      expect(motion.height(t, playFrame(frames, t, 0.5)!)).toBeGreaterThan(2.3);
      expect(motion.actions.filter((a) => a.kind === "wallJump")).toHaveLength(w.slots.length);
    }
  });
});

describe("yayın yönetmeni", () => {
  it("planlar çakışmaz ve maçın çoğu geniş açıda kalır", () => {
    for (const { events, track } of matches) {
      const shots = track.shots;
      expect(shots.length).toBeGreaterThan(10);
      for (let i = 1; i < shots.length; i++)
        expect(shots[i]!.from).toBeGreaterThanOrEqual(shots[i - 1]!.until);
      const total = shots.reduce((n, s) => n + s.until - s.from, 0);
      expect(total / events.at(-1)!.t).toBeLessThan(0.15);
      const s = shots[3]!;
      expect(shotAt(shots, (s.from + s.until) / 2)).toBe(s);
      expect(shotAt(shots, s.from - 0.01)).not.toBe(s);
    }
  });

  it("kamera tribünün önünde kalır, odağa yakındır", () => {
    for (const { track } of matches)
      for (const shot of track.shots) {
        const [x, z] = "x" in shot ? [(shot.x - 525) / 10, (shot.y - 340) / 10] : [40, 33];
        // İkinci yarıda saha çevrilir: değişiklik hep karşı kenardadır.
        const m = shot.kind === "sub" && z > 0 ? -1 : 1;
        const { pos } = shotView(shot, shot.from + 1, m * x, m * z, m);
        expect(Math.abs(pos[0])).toBeLessThan(62);
        expect(Math.abs(pos[2])).toBeLessThan(43);
        if (shot.kind === "foul" || shot.kind === "party")
          expect(Math.hypot(pos[0] - x, pos[2] - z)).toBeLessThan(20);
      }
  });

  it("ceza sahasına yaklaştıkça kamera da yaklaşır", () => {
    expect(attackZoom(0)).toBeGreaterThan(attackZoom(-30));
    expect(attackZoom(30)).toBeGreaterThan(attackZoom(45));
  });
});
