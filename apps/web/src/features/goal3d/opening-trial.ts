import type { PositionFrame, Side } from "@kagz/shared";
import { entranceStep, entranceRank } from "./entrance-motion";

export const OPENING = 12;
export const LINEUP_AT = 7;
export function openingPose(side: Side, i: number, time: number) {
  const rank = entranceRank(i);
  if (time < LINEUP_AT) {
    const p = entranceStep(side, rank, time + 1);
    return { x: p.x, z: p.z - 34.4 };
  }
  return { x: (side === "home" ? -1 : 1) * (2.4 + 1.23 * rank), z: -4.5 };
}
export function openingFrame(time: number): PositionFrame {
  const row = (side: Side) =>
    Array.from({ length: 11 }, (_, i) => {
      const { x, z } = openingPose(side, i, time);
      return [525 + x * 10, 340 + z * 10];
    }).flat();
  return {
    t: time,
    home: row("home"),
    away: row("away"),
    ball: [525, time < LINEUP_AT ? 35 : 295],
  };
}
