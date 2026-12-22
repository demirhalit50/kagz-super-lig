import { tipToCorner } from "./placement";
import { planCover } from "./cover";
import { expect, it } from "vitest";
import type { MatchEvent, MatchLineups, PositionFrame, Side } from "@kagz/shared";
import { mirrorFrame } from "../match/replay";
import { playingCarrier, signals } from "./intent";
import { groundPlay, planDuels } from "./duels";
import { dribbleStep } from "./gait";

const team = (side: Side) =>
  [0, 1, 2, 3].map((slot) => ({
    slot,
    playerId: side + slot,
    position: slot ? "CM" : "GK",
    name: side + slot,
    shirtNumber: slot + 1,
  }));
const lineups: MatchLineups = { home: team("home"), away: team("away") };
const model: PositionFrame = {
  t: 0,
  home: [40, 340, 500, 340, 590, 480, 310, 400],
  away: [1000, 340, 560, 260, 790, 230, 660, 190],
  ball: [502, 340],
};
const frames = Array.from({ length: 21 }, (_, i) => ({ ...model, t: i / 2 }));
const event = (type: MatchEvent["type"], t = 0) =>
  ({
    seq: 0,
    type,
    t,
    minute: 0,
    playerId: "home1",
    targetPlayerId: null,
    side: "home",
    xg: null,
    snapshot: model,
    zone: null,
  }) as MatchEvent;
const move = { frames, interval: 0.5, lineups, events: [event("dribble")] };
const player = { side: "home" as const, slot: 1 };

it("görüntüde yalnız açık alıcı pas ister, uzaklaştırılan oyuncu işaret vermez", () => {
  const first = signals(move, 0.73, player);
  expect(first?.get(2)?.kind).toBe("offer");
  expect(first?.has(1)).toBe(false);
  expect(signals({ ...move, sentOff: new Set(["home2"]) }, 0.73, player)?.has(2)).toBeFalsy();
  expect(signals(move, 0.73, player)).toEqual(first);
  expect(signals(move, 1.34, player)?.get(12)?.kind).toBe("point");
});
it("aut ve faul tepkileri olay saatinden önce başlamaz, duran top eski taşıyıcıya bağlanmaz", () => {
  const miss = { ...move, events: [event("shot"), event("miss", 1)] };
  expect(signals(miss, 0.99, player)).toBeUndefined();
  expect(signals(miss, 1.85, null)?.get(1)?.kind).toBe("miss");
  expect(signals(miss, 4, null)?.get(1)?.weight).toBeCloseTo(1);
  expect(signals(miss, 8, null)).toBeUndefined();
  // Oyun yeniden başlarken eller iner.
  const back = { ...miss, events: [...miss.events, event("goalKick", 4.1)] };
  expect(signals(back, 4, null)?.get(1)?.weight ?? 0).toBeLessThan(0.2);
  const foul = { ...move, events: [event("dribble"), event("foul", 2), event("yellowCard", 2)] };
  expect(playingCarrier(foul, 1.2)).toEqual(player);
  expect(playingCarrier(foul, 2.2, player)).toBeNull();
  expect(signals(foul, 3.6)?.get(1)?.kind).toBe("appeal");
});
it("iki rakip ceza sahasında topsuz omuz teması kurar, top ve kayıt değişmez", () => {
  const f = { ...model, away: [1000, 340, 598, 480, 790, 230, 660, 190] };
  const motion = { ...move, frames: frames.map((v) => ({ ...f, t: v.t })) };
  const copy = structuredClone(motion);
  const first = groundPlay(f, [], 0, 0, false, motion, player);
  const other = groundPlay(mirrorFrame(f), [], 0, 0, true, motion, player);
  const p = first.cues.home[2]?.pressure;
  expect(p?.load).toBeGreaterThan(0.5);
  expect(first.cues.away[1]?.pressure?.x).toBeCloseTo(-p!.x);
  expect(other.cues.home[2]?.pressure?.x).toBeCloseTo(-p!.x);
  expect(first.frame.ball).toEqual(f.ball);
  expect(motion).toEqual(copy);
});
it("müdahaleden sonra kaybeden oyuncu yan adımla çıkar, saha dönünce aynı ayrılma aynalanır", () => {
  const f = { ...model, away: [1000, 340, 508, 340, 790, 230, 660, 190] };
  const fs = frames.map((v) => ({ ...f, t: v.t }));
  const data = { ...move, frames: fs };
  const tackle = { ...event("tackle", 2), targetPlayerId: "away1" };
  const contacts = planDuels([tackle], lineups, fs, 0.5, 0, 6);
  const at = contacts[0]!.at;
  const pick = (t: number, flip = false) =>
    groundPlay(flip ? mirrorFrame(f) : f, contacts, t, 0, flip, data).frame;
  const before = pick(at),
    after = pick(at + 0.25);
  expect(after.away[2]! - before.away[2]!).toBeGreaterThan(2.9);
  expect(pick(at + 0.25, true).away[2]).toBeCloseTo(mirrorFrame(after).away[2]!);
  expect(pick(at + 1)).toEqual(f);
});
it.each([
  [4, "chest"],
  [9, "thigh"],
] as const)("düşen uzun pasta alıcının erişebildiği yükseklik seçilir (%i)", (s, kind) => {
  const fs: PositionFrame[] = frames.map((f) => ({
    ...f,
    ball: [500 + Math.max(0, 2 - f.t) * s * 10, 340],
    ballHeight: Math.max(0, 2 - f.t) * 60,
  }));
  const pass = { ...event("longBall"), playerId: "home2", targetPlayerId: "home1" };
  const plan = planDuels([pass, event("pass", 4)], lineups, fs, 0.5, 0, 6);
  const high = plan[0]?.high;
  expect(high?.kind).toBe(kind);
  const result = groundPlay(model, plan, high!.time, 1.1);
  expect(result.cues.home[1]?.high).toBe(kind);
  expect(planDuels([pass, event("shot", 4)], lineups, fs, 0.5, 0, 6)[0]?.high).toBeUndefined();
});
it("sprintte uzun ve kısa dokunuşlar ayrılır, baskı ve fren topu yakında tutar", () => {
  const run = (load: number, brake: number) =>
    Array.from({ length: 100 }, (_, i) => dribbleStep(i / 100, 7, 1, load, brake, 0).reach);
  const free = run(0, 0);
  expect(Math.max(...free)).toBeGreaterThan(1.39);
  expect(Math.max(...run(1, 1))).toBeLessThan(0.65);
  expect(Math.max(...free) - Math.min(...free)).toBeGreaterThan(0.71);
});

it("üçlü takipte ilk presçi konumunu korur, iki arkadaşı farklı koridorları kapatır", () => {
  const series = frames.map((f) => {
    const x = 360 + 54 * f.t;
    return {
      ...f,
      ball: [x, 340] as [number, number],
      home: [20, 340, x - 6, 340, 100, 120, 160, 150],
      away: [990, 340, x - 12, 335, x - 33, 345, x - 34, 350],
    };
  });
  const original = structuredClone(series);
  const follow = planCover(move.events, lineups, series, 0.5, 4);
  const f = series[8]!;
  const result = follow(f, 4, false);
  expect(result.away.slice(0, 4)).toEqual(f.away.slice(0, 4));
  expect(result.away[7]! - result.away[5]!).toBeGreaterThan(31);
  expect(result.ball).toEqual(f.ball);
  expect(follow(mirrorFrame(f), 4, true)).toEqual(mirrorFrame(result));
  expect(follow(series[10]!, 5, false)).toEqual(
    planCover(move.events, lineups, series, 0.5, 5)(series[10]!, 5, false),
  );
  expect(series).toEqual(original);
});
it.each([-1, 1])("çelinen top önce direği dışarıdan geçer ve çimde seker (%i)", (s) => {
  const sample = (age: number) => tipToCorner(49 * s, 2.8 * s, 1.18, age, 5, 52 * s, 33 * s)!;
  expect(sample(0)).toEqual({ x: 49 * s, z: 2.8 * s, height: 1.18, blend: 1 });
  let previous = 0,
    ascending = false;
  for (let i = 0; i < 300; i++) {
    const p = sample(i / 60);
    if (s * p.x >= 52.5) expect(s * p.z).toBeGreaterThan(3.9);
    if (i > 53 && p.height > previous) ascending = true;
    expect(p.height).toBeGreaterThanOrEqual(0);
    previous = p.height;
  }
  expect(ascending).toBe(true);
  expect(sample(4.999).blend).toBeLessThan(0.001);
  expect(sample(5)).toBeUndefined();
  expect(tipToCorner(s * 49, s * 2.8, 1.18, 0.2, 5, s * 52, -s * 33)).toBeUndefined();
});
