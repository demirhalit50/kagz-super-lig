import { expect, it } from "vitest";
import type { MatchEvent, MatchLineups, PositionFrame } from "@kagz/shared";
import { alignActions, ballHeight, clipActions, shotPosition, shotFlights } from "./clip";
import { driveHeight, drivePath, drivePosition, driveProgress } from "./strike";
import { motionWindow } from "./motion";

it("sert şut yatay hızla çıkar, mesafe aldıkça yavaşlar ve hedefe zamanında ulaşır", () => {
  const shot = drivePath(2, 3.5, 0, 1, 24, 0, 1.18, 1, 0.02);
  expect((shot.angle * 180) / Math.PI).toBeLessThan(8);
  expect(driveHeight(shot, 2)).toBe(0);
  expect(driveHeight(shot, 2.05)).toBeLessThan(0.17);
  expect(driveProgress(shot, 2.1)).toBeGreaterThan(1 - driveProgress(shot, 3.4));
  expect(drivePosition(shot, 2, 1)).toEqual([0, 1]);
  expect(drivePosition(shot, 3.5, 1)[0]).toBeCloseTo(24);
  expect(drivePosition(shot, 3.5, 1)[1]).toBeCloseTo(1);
  expect(driveHeight(shot, 3.5)).toBeCloseTo(1.18);
  const soft = drivePath(2, 3.5, 0, 1, 24, 0, 1.18, 0.55, 0.02);
  expect(soft.angle).toBeGreaterThan(shot.angle);
  for (let i = 1; i <= 150; i++) {
    const t = 2 + i / 100;
    expect(driveHeight(shot, t)).toBeLessThan(1.4);
    expect(drivePosition(shot, t, -1)).toEqual(drivePosition(shot, t, 1).map((v) => -v));
  }
});

it("yakından vuruşta bekleme ilk dokunuşu yavaşlatmaz, top geriye gitmez", () => {
  const p = drivePath(0, 1, 0, 0, 3, 0, 0.68, 0.74, 0);
  expect(driveProgress(p, 0.1)).toBeGreaterThan(0.2);
  for (let i = 1; i <= 100; i++)
    expect(driveProgress(p, i / 100)).toBeGreaterThan(driveProgress(p, (i - 1) / 100));
  expect(driveProgress(p, 1)).toBeCloseTo(1);
});

const initial = { home: [{ slot: 1, playerId: "h" }], away: [] } as unknown as MatchLineups;
const frames: PositionFrame[] = Array.from({ length: 11 }, (_, i) => ({
  t: i * 0.5,
  home: [0, 0, 500, 340],
  away: [0, 0, 100, 340],
  ball: [505 + Math.min(3, Math.max(0, i - 4)) * 80, 340],
}));
const events = [
  { type: "shot", shotKind: "foot", side: "home", seq: 1, t: 2, playerId: "h" },
  { type: "miss", side: "home", seq: 2, t: 3.5 },
] as MatchEvent[];
it("canlı akış ve tekrar aynı vuruşu kullanır, devre değişince sadece saha döner", () => {
  const raw = clipActions(events, initial, { start: 0, end: 5 });
  const before = structuredClone(raw);
  const actions = alignActions(raw, frames, 0.5);
  expect(raw).toEqual(before);
  const path = actions[0]!.drive!;
  expect(path).toBeDefined();
  const t = path.release + 0.33;
  const m = motionWindow(events, initial, frames, 0.5, 2, true);
  const stance = m.actions[0]!.stance!;
  expect(stance.x).toBeCloseTo(-path.x);
  expect(stance.yaw).toBeCloseTo(actions[0]!.stance!.yaw + Math.PI);
  expect(shotPosition(m.actions, t, 0, 0, true)).toEqual(drivePosition(path, t, -1));
  expect(m.height(t, frames[5]!)).toBeCloseTo(driveHeight(path, t));
  expect(ballHeight(events, t, 0, shotFlights(events, actions))).toBeCloseTo(
    m.height(t, frames[5]!),
  );
});
it("direk, kafa ve volede kayıtlı uçuşu değiştirmez", () => {
  for (const pair of [
    [events[0]!, { ...events[1]!, woodwork: "bar" }],
    [{ ...events[0]!, shotKind: "header" }, events[1]!],
    [{ ...events[0]!, shotKind: "volley" }, events[1]!],
  ]) {
    const a = alignActions(
      clipActions(pair as MatchEvent[], initial, { start: 0, end: 5 }),
      frames,
    );
    expect(a[0]?.target).toBeUndefined();
    expect(a[0]?.drive).toBeUndefined();
  }
});
