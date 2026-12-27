import type { MatchEvent, MatchLineups, PositionFrame, Side } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { mirrorFrame } from "../match/replay";
import { planCover, supportRuns } from "./cover";
import { runningYaw } from "./players";

const team = (side: Side) =>
  ["GK", "LB", "CB", "CB", "RB", "DM", "CM", "CM", "LW", "ST", "RW"].map((position, slot) => ({
    slot,
    playerId: side + slot,
    name: position,
    shirtNumber: slot + 1,
    position,
  }));
const initial: MatchLineups = { home: team("home"), away: team("away") };
// Konuk ekip sol kaleye yöneliyor. Bek pres yapıyor, ters bek çizgiye yakın.
const frame: PositionFrame = {
  t: 3,
  ball: [260, 112],
  home: [
    35, 340, 265, 117, 226, 254, 175, 417, 193, 590, 318, 346, 455, 292, 440, 410, 522, 85, 585,
    345, 557, 495,
  ],
  away: [
    998, 310, 570, 608, 587, 505, 548, 167, 568, 96, 425, 340, 385, 216, 487, 459, 432, 550, 156,
    371, 265, 114,
  ],
};
const live = {
  type: "dribble",
  side: "away",
  t: 0,
  playerId: "away10",
  targetPlayerId: null,
} as MatchEvent;
const series = (f: PositionFrame) => Array.from({ length: 15 }, (_, i) => ({ ...f, t: i * 0.5 }));
const render = (f: PositionFrame, events = [live]) =>
  planCover(events, initial, series(f), 0.5, 3)(f, 3, false);
describe("Topsuz savunma ve geçişler", () => {
  it("ilk baskı bozulmadan iç koridor ve uzak direk kapanır, diğer stoper koşucuyu tutar", () => {
    const original = structuredClone(frame);
    const v = render(frame);
    expect(v.home.slice(0, 4)).toEqual(frame.home.slice(0, 4));
    expect(v.home[4]).toBeLessThan(220);
    expect(v.home[5]).toBeLessThan(221);
    expect(v.home[6]).toBeLessThan(156);
    expect(v.home[7]).toBeLessThan(405);
    expect(v.home[9]).toBeLessThan(555);
    expect(v.away[5]).toBeLessThan(frame.away[5]!);
    expect(v.away[7]).toBeGreaterThan(frame.away[7]!);
    expect(v.ball).toEqual(frame.ball);
    expect(v.away.slice(-2)).toEqual(frame.away.slice(-2));
    expect(frame).toEqual(original);
  });
  it("presçi geçildiğinde bek karşılar, son stoper de topa çıkmaz", () => {
    const f = structuredClone(frame);
    f.home.splice(2, 2, 132, 105);
    f.home.splice(12, 2, 324, 115);
    const v = render(f);
    expect(v.home[2]).toBeGreaterThan(f.home[2]! + 35);
    expect(v.home[4]).toBeLessThan(f.home[4]!);
    expect(v.home[6]).toBeLessThan(f.home[6]!);
  });
  it("kaleci, yaklaşan top teması ve yüksek hızdaki oyuncu korunur", () => {
    const frames = series(frame).map((f) => structuredClone(f));
    frames[7]!.ball = [226, 254];
    frames[5]!.home[9] = 550;
    const v = planCover([live], initial, frames, 0.5, 3)(frame, 3, false);
    expect(v.home.slice(4, 6)).toEqual(frame.home.slice(4, 6));
    expect(v.home.slice(8, 10)).toEqual(frame.home.slice(8, 10));
    expect(v.home.slice(0, 2)).toEqual(frame.home.slice(0, 2));
  });
  it("devre arasında ve taraflar değişince yerleşim simetriktir", () => {
    const f = mirrorFrame(frame);
    const view = planCover([live], initial, series(frame), 0.5, 3)(f, 3, true);
    const expected = mirrorFrame(render(frame));
    for (const side of ["home", "away"] as const)
      for (const [i, x] of expected[side].entries()) expect(view[side][i]).toBeCloseTo(x, 8);
    const swapped = { ...f, home: f.away, away: f.home };
    const other = render(swapped, [{ ...live, side: "home" }]);
    for (const [i, x] of view.home.entries()) expect(other.away[i]).toBeCloseTo(x, 8);
  });
  it("duran toplarda, kırmızı kartta ve eksik kadroda yer tutucular kaymaz", () => {
    for (const type of [
      "goal",
      "penalty",
      "corner",
      "freeKick",
      "foul",
      "kickoff",
      "offside",
    ] as const)
      expect(render(frame, [{ ...live, type }])).toEqual(frame);
    const card = { ...live, type: "redCard" as const, playerId: "home2", side: "home" as const };
    const v = render(frame, [card, { ...live, t: 0.5 }]);
    expect(v.home.slice(4, 6)).toEqual(frame.home.slice(4, 6));
    expect(planCover([live], null, series(frame), 0.5, 3)(frame, 3, false)).toBe(frame);
  });
  it("saniye sınırında ve geri sarınca aynı konuma gelir", () => {
    const frames = series(frame);
    const events = [live, { ...live, side: "home" as const, t: 3.5 }];
    const run = (s: number) => planCover(events, initial, frames, 0.5, s)(frame, 3, false);
    expect(run(2)).toEqual(run(3));
    const later = planCover(events, initial, frames, 0.5, 5);
    later(frames[10]!, 5, false);
    expect(run(3)).toEqual(run(2));
  });
  it("koşucu ±π sınırında kısa yönden döner ve sprintte aniden ters dönmez", () => {
    expect(runningYaw(3.13, -3.13, 6, 0.1)).toBeGreaterThan(3.13);
    expect(runningYaw(0, Math.PI, 7, 0.1)).toBeCloseTo(0.34);
    expect(runningYaw(2, -2, 5, 0)).toBe(2);
  });
});

describe("Geçiş, boş alan ve takım içi mesafe", () => {
  it("birbirine giren iki takım arkadaşı ayrılır, topun yanındaki oyuncu yerini korur", () => {
    const f = structuredClone(frame);
    f.home.splice(12, 4, 651, 323, 652, 324);
    const v = render(f);
    expect(Math.hypot(v.home[12]! - v.home[14]!, v.home[13]! - v.home[15]!)).toBeGreaterThanOrEqual(
      19.9,
    );
    expect(v.home.slice(2, 4)).toEqual(f.home.slice(2, 4));
  });
  it("top kaybından sonra orta saha kendi kalesine döner, duran top geçiş başlatmaz", () => {
    const f = structuredClone(frame);
    f.ball = [756, 300];
    f.home.splice(12, 2, 825, 135);
    const lost = render(f, [
      { ...live, side: "home" },
      { ...live, t: 1, type: "interception" },
      { ...live, t: 1, type: "pass" },
    ]);
    const normal = render(f, [
      { ...live, side: "home", type: "throwIn" },
      { ...live, t: 1, type: "pass" },
    ]);
    expect(lost.home[12]).toBeLessThan(normal.home[12]! - 26);
    expect(lost.home[13]).toBeGreaterThan(normal.home[13]!);
    expect(normal.home[12]).toEqual(f.home[12]);
  });
  it("hat gerisindeki koşuyu gözetir, önde kalmış bek stoperlerle hizalanır", () => {
    const f = structuredClone(frame);
    f.ball = [825, 308];
    f.home.splice(2, 8, 440, 95, 350, 234, 355, 420, 348, 520);
    const v = render(f);
    expect(v.home[2]).toBeLessThan(420);
    expect(v.home[4]).toBeCloseTo(350);
  });
  it("markaj altındaki kanat, boş tarafa açılır", () => {
    const f = structuredClone(frame);
    f.ball = [550, 145];
    f.away.splice(16, 2, 475, 208);
    f.home.splice(12, 2, 452, 210);
    const v = render(f);
    expect(Math.abs(v.away[17]! - 208)).toBeGreaterThan(18);
    expect(v.away[16]).toBeLessThanOrEqual(475);
  });
});

it("topsuz koşuda önündeki rakibin açık omzuna kavis alır, ileri mesafeyi uzatmaz", () => {
  const run = (offset: number) => {
    const frames = series(frame).map((f, i) => {
      const home = f.home.slice(),
        away = f.away.slice();
      home[2] = 477 - (i - 6) * 15;
      home[3] = 300 + offset;
      away[16] = 500 - (i - 6) * 15;
      away[17] = 300;
      return { ...f, home, away };
    });
    const snapshot = structuredClone(frames);
    const view = planCover([live], initial, frames, 0.5, 3)(frames[6]!, 3, false);
    expect(frames).toEqual(snapshot);
    expect(view.ball).toEqual(frame.ball);
    return view.away;
  };
  const left = run(6),
    right = run(-6);
  expect(left[17]!).toBeLessThan(right[17]! - 5);
  expect(left[16]).toEqual(right[16]);
});

it("ceza sahasında pasın alıcısını kale tarafından karşılar, vuruşta kayda döner", () => {
  const f = structuredClone(frame);
  f.away.splice(18, 2, 70, 320);
  f.home.splice(4, 2, 35, 370);
  f.ball = [72, 320];
  const pass = { ...live, type: "pass", targetPlayerId: "away9", t: 1 } as MatchEvent;
  const shot = { ...live, type: "shot", playerId: "away9", shotKind: "foot", t: 5 } as MatchEvent;
  const events = [pass, shot];
  const frames = series(f);
  const cover = planCover(events, initial, frames, 0.5, 3);
  const v = cover(f, 3, false);
  expect(v.home[4]).toBeLessThan(70);
  expect(Math.hypot(v.home[4]! - 70, v.home[5]! - 320)).toBeLessThan(18);
  expect(v.ball).toEqual(f.ball);
  expect(v.home.slice(0, 2)).toEqual(f.home.slice(0, 2));
  expect(cover(mirrorFrame(f), 3, true).home[4]).toBeCloseTo(1050 - v.home[4]!);
  expect(planCover(events, initial, frames, 0.5, 5)(f, 5, false).home).toEqual(f.home);
  expect(f.home[4]).toBe(35);
});
it("yüksek hatta ikinci koşuyu destekler, hedefe ve öne çıkan stopere dokunmaz", () => {
  const f = { ...frame, away: [...frame.away], home: [...frame.home] };
  f.home[6] = 270;
  f.home[8] = 280;
  const prior = { ...f, t: 2.5, away: [...f.away], home: [...f.home] };
  prior.away[16]! += 22;
  prior.home[4]! -= 10;
  const event = {
    ...live,
    type: "longBall",
    t: 1,
    playerId: "away5",
    targetPlayerId: "away9",
  } as MatchEvent;
  const shape = {
    home: new Float64Array(22),
    away: new Float64Array(22),
    active: { home: 0x3fffff, away: 0x3fffff },
  };
  supportRuns(f, prior, initial, event, undefined, shape);
  expect(shape.away[16]).toBeLessThan(0);
  expect(shape.away[18]).toBe(0);
  expect(shape.home[4]).toBe(0);
  shape.away.fill(0);
  supportRuns(f, prior, initial, { ...event, targetPlayerId: "away8" }, undefined, shape);
  expect(shape.away[16]).toBe(0);
  f.home[4] = 130;
  supportRuns(f, prior, initial, event, undefined, shape);
  expect(shape.away[16]).toBe(0);
});
it("ikinci kısa pasta gerideki desteği açar, kopuk zincirde genişletmez", () => {
  const f = { ...frame, away: [...frame.away] };
  f.away[12] = 340;
  f.away[13] = 125;
  const prior = { ...f, t: 2.5 };
  const event = {
    ...live,
    type: "pass",
    t: 1,
    playerId: "away10",
    targetPlayerId: "away9",
  } as MatchEvent;
  const shape = {
    home: new Float64Array(22),
    away: new Float64Array(22),
    active: { home: 0x3fffff, away: 0x3fffff },
  };
  supportRuns(f, prior, initial, event, { ...event, targetPlayerId: "away7" }, shape);
  expect(shape.away[13]).toBe(0);
  supportRuns(f, prior, initial, event, { ...event, targetPlayerId: "away10" }, shape);
  expect(shape.away[13]).toBeGreaterThan(0);
  expect(shape.away[12]).toBe(0);
  expect(shape.away[21]).toBe(0);
});
