import type { MatchEvent, MatchLineups, PositionFrame, Side } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { mirrorFrame } from "../match/replay";
import { planCover } from "./cover";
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
