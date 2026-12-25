import { expect, it } from "vitest";
import type { PositionFrame } from "@kagz/shared";
import { mirrorFrame } from "../match/replay";
import { carryCycle, dribbleStep, locomotionPhase } from "./gait";
import { groundPlay, laneFreedom } from "./duels";

const player = { side: "home", slot: 1 } as const;
const frame: PositionFrame = {
  home: [0, 0, 500, 340],
  away: [1050, 340, 580, 340],
  ball: [505, 340],
  t: 2,
};

it("uzun dokunuş yolu, rakip ve çizgiyle kapanır ve yarı değişiminde korunur", () => {
  expect(laneFreedom(frame, player, 10, 0)).toBe(1);
  expect(laneFreedom(mirrorFrame(frame), player, -10, 0)).toBe(1);
  expect(laneFreedom({ ...frame, away: [1050, 340, 530, 349] }, player, 10, 0)).toBe(0);
  expect(laneFreedom({ ...frame, home: [0, 0, 1010, 340] }, player, 10, 0)).toBe(0);
  expect(laneFreedom(frame, player, 0, 0)).toBe(0);
  expect(laneFreedom(frame, player, 80, 0)).toBe(0);
});

it.each([-1, 1])("açık alanda tek uzun dokunuş, baskıda iki kısa dokunuş (%i)", (foot) => {
  const hits = (free: number) =>
    Array.from({ length: 100 }, (_, i) => carryCycle(i / 100, 7, foot, 0, 0, 0, free).touch);
  const count = (v: number[]) => v.filter((x, i) => x >= 0.5 && v[(i + 99) % 100]! < 0.5).length;
  expect(count(hits(1))).toBe(1);
  expect(count(hits(0))).toBe(2);
  for (const [pressure, brake, cut] of [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, -1],
  ] as const)
    expect(carryCycle(0.4, 7, foot, pressure, brake, cut, 1)).toEqual(
      dribbleStep(0.4, 7, foot, pressure, brake, cut),
    );
  for (const key of ["reach", "side", "touch"] as const)
    expect(carryCycle(0, 7, foot, 0, 0, 0, 1)[key]).toBeCloseTo(
      carryCycle(1, 7, foot, 0, 0, 0, 1)[key],
      6,
    );
});

it("klip sürelerinden bağımsız, yön değişiminde tek adım saati kullanır", () => {
  for (const name of [
    "walk",
    "jogF",
    "jogFL",
    "jogL",
    "jogBL",
    "jogB",
    "jogBR",
    "jogR",
    "jogFR",
    "sprint",
  ]) {
    const a = locomotionPhase(name, 0.96),
      b = locomotionPhase(name, 0.04);
    expect((b - a + 1) % 1).toBeCloseTo(0.08);
  }
});

it("yan yana koşan ikili ortak yükü paylaşır, kayıt değişmez", () => {
  const at = (t: number) => ({
    ...frame,
    t,
    home: [0, 0, 500, 340 + 50 * (t - 2)],
    away: [1050, 340, 508, 340 + 50 * (t - 2)],
    ball: [500, 345 + 50 * (t - 2)] as [number, number],
  });
  const frames = Array.from({ length: 9 }, (_, i) => at(i / 2)),
    before = structuredClone(frames);
  const { cues } = groundPlay(
    frames[4]!,
    [],
    2,
    0,
    false,
    { frames, interval: 0.5, lineups: null },
    player,
  );
  const a = cues.home[1]!.pressure!,
    b = cues.away[1]!.pressure!;
  expect(a.chase).toBeGreaterThan(0.8);
  expect(a.chase).toBe(b.chase);
  expect(a.squeeze).toBe(b.squeeze);
  expect(a.x).toBeCloseTo(-b.x);
  expect(frames).toEqual(before);
});
