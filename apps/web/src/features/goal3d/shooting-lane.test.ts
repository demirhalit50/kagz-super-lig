import { expect, it } from "vitest";
import type { MatchEvent, MatchLineups, PositionFrame, Side } from "@kagz/shared";
import { planLanes, applyLane } from "./shooting-lane";
const team = (side: Side) =>
  Array.from({ length: 11 }, (_, slot) => ({
    slot,
    playerId: side + slot,
    name: side,
    position: slot === 0 ? "GK" : "ST",
    shirtNumber: slot + 1,
  }));
const initial: MatchLineups = { home: team("home"), away: team("away") };
function scene(side: Side) {
  const id = side + 9;
  const events = [
    { side, type: "dribble", playerId: id, t: 0 },
    { side, type: "shot", playerId: id, t: 3.2, shotKind: "foot" },
  ] as MatchEvent[];
  const x = side === "home" ? 1010 : 40;
  const frames: PositionFrame[] = Array.from({ length: 10 }, (_, i) => {
    const f: PositionFrame = {
      t: i / 2,
      ball: [x, 340],
      home: Array(22).fill(130),
      away: Array(22).fill(230),
    };
    f[side][18] = x + (side === "home" ? -6 : 6);
    f[side][19] = 340;
    return f;
  });
  return { events, frames };
}
it.each(["home", "away"] as const)("kontrollü şutta ayak ve top beraber frenler (%s)", (side) => {
  const { events, frames } = scene(side);
  const copy = structuredClone({ events, frames });
  const l = planLanes(events, initial, frames, 0.5)[0]!;
  expect({ events, frames }).toEqual(copy);
  const f = structuredClone(frames[6]!);
  applyLane(l, f, l.hit, frames[6]!);
  expect(Math.abs(f.ball[0] - (side === "home" ? 1050 : 0))).toBeGreaterThan(60);
  expect(Math.abs(f.ball[0] - f[side][18]!)).toBe(6);
  for (const t of [l.start, l.hit + 1.7]) {
    const v = structuredClone(frames[6]!);
    applyLane(l, v, t, frames[6]!);
    expect(v).toEqual(frames[6]);
  }
});
it("ortayı, penaltıyı, havadaki ve henüz alınmamış topu sürüşe dönüştürmez", () => {
  const { events, frames } = scene("away");
  for (const type of ["cross", "corner", "freeKick"] as const)
    expect(planLanes([{ ...events[0]!, type }, events[1]!], initial, frames, 0.5)).toHaveLength(0);
  expect(
    planLanes([events[0]!, { ...events[1]!, shotKind: "penalty" }], initial, frames, 0.5),
  ).toHaveLength(0);
  expect(
    planLanes(
      events,
      initial,
      frames.map((f) => ({ ...f, ballHeight: 5 })),
      0.5,
    ),
  ).toHaveLength(0);
  expect(
    planLanes(
      events,
      initial,
      frames.map((f) => ({ ...f, ball: [200, 200] })),
      0.5,
    ),
  ).toHaveLength(0);
});
it("orta saha baskı altında yayı kullanır", () => {
  const { events, frames } = scene("home");
  for (const f of frames) {
    f.ball[0] = 905;
    f.home[18] = 899;
    f.away[2] = 929;
    f.away[3] = 340;
  }
  const lane = planLanes(events, initial, frames, 0.5)[0]!;
  expect(frames[6]!.ball[0] + lane.dx).toBeLessThan(885);
});
