import type { MatchEvent } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import * as mock from "@/mocks/data";
import { interpolateFrame } from "../match/replay";
import { describePlay, playFrame, trackOf } from "./play-track";

// Gerçek motorun oynattığı bir maç (mock veri aynı motordan gelir).
const fixture = mock.fixturesWithScores().find((f) => f.id === "fx-1")!;
const { events } = mock.matchDetail(fixture);
const { frames } = mock.matchReplay(fixture);
describePlay(frames, events);
const track = trackOf(frames, 0.5);

const OPEN = new Set(["pass", "dribble", "cross", "longBall", "interception", "tackle"]);
type Sample = { ball: [number, number]; gap: number; low: boolean; hidden?: boolean };
function sample(t: number, view: typeof interpolateFrame): Sample {
  const f = view(frames, t, 0.5)!;
  let gap = Infinity;
  for (const team of [f.home, f.away])
    for (let j = 0; j < 22; j += 2)
      gap = Math.min(gap, Math.hypot(team[j]! - f.ball[0], team[j + 1]! - f.ball[1]));
  // Çizilmeyen (yeni yerine konan) top sayılmaz.
  const hidden = (f as { hidden?: boolean }).hidden;
  return { ball: f.ball, gap, low: !hidden && (f.ballHeight ?? 0) < 18, hidden };
}
/** Yakınında kimse yokken topun hızının birden değiştiği an sayısı (ilk 20 dakika). */
function ghostTouches(view: typeof interpolateFrame) {
  let count = 0;
  let k = 0;
  for (let t = 5; t < 1200; t += 0.1) {
    while (k + 1 < events.length && events[k + 1]!.t <= t) k++;
    if (!OPEN.has(events[k]!.type)) continue;
    const [a, b, c] = [t - 0.1, t, t + 0.1].map((s) => sample(s, view)) as [Sample, Sample, Sample];
    const turn = Math.hypot(
      c.ball[0] - 2 * b.ball[0] + a.ball[0],
      c.ball[1] - 2 * b.ball[1] + a.ball[1],
    );
    if (turn > 4 && b.low && !a.hidden && !c.hidden && Math.min(a.gap, b.gap, c.gap) > 13) count++;
  }
  return count;
}

describe("topun gerçek izi", () => {
  it("top kimse dokunmadan yön ya da hız değiştirmez", () => {
    const before = ghostTouches(interpolateFrame);
    expect(before).toBeGreaterThan(40);
    expect(ghostTouches(playFrame)).toBeLessThan(before * 0.12);
  });

  it("yerdeki top düz gider, havadaki kavis çizer, hiç geri dönmez ve hedefine varır", () => {
    for (const leg of track.legs.filter((l) => l.b.t < 1500)) {
      const dx = leg.b.x - leg.a.x;
      const dy = leg.b.y - leg.a.y;
      const length = Math.hypot(dx, dy);
      if (length < 40 || leg.fetch) continue;
      let last = -1;
      for (let n = 0; n <= 10; n++) {
        const [x, y] = playFrame(
          frames,
          leg.a.t + 0.01 + ((leg.b.t - leg.a.t - 0.02) * n) / 10,
          0.5,
        )!.ball;
        const along = ((x - leg.a.x) * dx + (y - leg.a.y) * dy) / length;
        const off = Math.abs((x - leg.a.x) * dy - (y - leg.a.y) * dx) / length;
        if (!leg.loft) expect(off).toBeLessThan(0.5);
        else expect(off).toBeLessThan(50);
        expect(along).toBeGreaterThanOrEqual(last - 0.01);
        last = along;
      }
      expect(last).toBeGreaterThan(length * 0.9);
    }
  });

  it("geri sarınca aynı yere gelir, kaydı değiştirmez", () => {
    const copy = structuredClone(frames.slice(0, 200));
    const first = playFrame(frames, 40.3, 0.5);
    playFrame(frames, 95, 0.5);
    expect(playFrame(frames, 40.3, 0.5)).toEqual(first);
    expect(frames.slice(0, 200)).toEqual(copy);
  });

  it("serbest vuruşta vuran gerilir, topa ulaşınca vurur; rakip 9,15 m'ye açılır", () => {
    expect(track.setPieces.length).toBeGreaterThan(5);
    for (const s of track.setPieces.filter((p) => p.kick - p.from > 5)) {
      const at = (t: number) => {
        const f = playFrame(frames, t, 0.5)!;
        const team = f[s.who.side];
        const rivals = f[s.who.side === "home" ? "away" : "home"];
        const x = team[2 * s.who.slot]!;
        const y = team[2 * s.who.slot + 1]!;
        let wall = Infinity;
        for (let j = 2; j < 22; j += 2)
          wall = Math.min(wall, Math.hypot(rivals[j]! - s.x, rivals[j + 1]! - s.y));
        return {
          taker: Math.hypot(x - s.x, y - s.y),
          ball: Math.hypot(f.ball[0] - s.x, f.ball[1] - s.y),
          wall,
        };
      };
      expect(at(s.kick - 1.6).taker).toBeGreaterThan(20);
      expect(at(s.kick).taker).toBeLessThan(9);
      expect(at(s.kick - 1).ball).toBeLessThan(1);
      expect(at(s.kick - 0.3).wall).toBeGreaterThan(89);
    }
  });

  it("bekleyen oyuncu heykel gibi durmaz", () => {
    const frozen = (view: typeof interpolateFrame) => {
      let count = 0;
      for (let t = 10; t < 900; t += 2)
        for (let k = 1; k < 11; k++) {
          const spots = [0, 0.5, 1, 1.5, 2].map((d) => view(frames, t + d, 0.5)!.home.slice(2 * k));
          const [x, y] = spots[0]!;
          if (spots.every((p) => Math.hypot(p[0]! - x!, p[1]! - y!) < 1.5)) count++;
        }
      return count;
    };
    expect(frozen(playFrame)).toBeLessThan(frozen(interpolateFrame) * 0.2);
  });

  it("olayları tanıtılmamış kayıtta eski ara değer kullanılır", () => {
    const other = frames.slice(0, 50);
    expect(playFrame(other, 7.3, 0.5)).toEqual(interpolateFrame(other, 7.3, 0.5));
    describePlay(other, [] as MatchEvent[]);
    expect(playFrame(other, 7.3, 0.5)).not.toEqual(interpolateFrame(other, 7.3, 0.5));
  });
});

it("tek dokunuşla devam eden taç, alıcıya uğramadan sonraki pasa bağlanmaz", () => {
  const players = Array.from({ length: 11 }, (_, slot) => ({
    slot,
    playerId: "h" + slot,
    name: "h" + slot,
    shirtNumber: slot + 1,
    position: "MF",
  }));
  const lineup = { home: players, away: players.map((p) => ({ ...p, playerId: "a" + p.slot })) };
  const data = [3, 3, 3, 3, 3, 40, 81, 120, 155, 190, 230, 270].map((y, i) => {
    const home = Array(22).fill(450);
    home[2] = 500;
    home[3] = 5;
    home[4] = 500;
    home[5] = 120;
    return { t: i / 2, home, away: Array(22).fill(700), ball: [500, y] as [number, number] };
  });
  const act = (
    type: MatchEvent["type"],
    t: number,
    playerId: string,
    targetPlayerId: string | null,
  ): MatchEvent => ({
    type,
    t,
    playerId,
    targetPlayerId,
    side: "home",
    minute: 1,
    seq: Math.floor(2 * t),
    zone: 4,
    xg: null,
    snapshot: data[Math.floor(t * 2)]!,
  });
  const actions = [
    act("throwIn", 0.5, "h1", null),
    act("pass", 2, "h1", "h2"),
    act("pass", 3.6, "h2", "h3"),
  ];
  describePlay(data, actions, lineup, true);
  const view = trackOf(data, 0.5);
  expect(view.throws[0]?.receiver?.slot).toBe(2);
  expect(view.throws[0]?.land).toBeLessThanOrEqual(3.6);
  const f = playFrame(data, 3.5)!;
  expect(Math.hypot(f.ball[0] - f.home[4]!, f.ball[1] - f.home[5]!)).toBeLessThan(13);
  expect(data[7]?.ball).toEqual([500, 120]);
});
