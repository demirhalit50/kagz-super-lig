import type { MatchEvent, Side } from "@kagz/shared";
import { benchSign, warmupAt, type Person } from "./bench";

export interface Rush {
  side: Side;
  start: number;
  lead: boolean;
}
export function rushFor(events: readonly MatchEvent[], index: number): Rush | undefined {
  const g = events[index];
  if (!g?.side || g.type !== "goal" || g.minute < 85) return;
  let margin = 0;
  for (let i = 0; i < index; i++) {
    const e = events[i]!;
    if (e.type === "goal" && e.side) margin += e.side === g.side ? 1 : -1;
  }
  if (margin === 0 || margin === -1) return { side: g.side, start: g.t, lead: margin === 0 };
}
export function rushAt(events: readonly MatchEvent[], count: number, t: number) {
  for (let i = count - 1; i >= 0; i--) {
    const e = events[i]!;
    if (
      t - e.t >= 29 ||
      e.type === "kickoff" ||
      e.type === "fullTime" ||
      e.type === "halfTime" ||
      e.type === "substitution"
    )
      break;
    if (e.type === "goal") return rushFor(events, i);
  }
}
function ease(x: number) {
  const u = Math.min(1, Math.max(0, x));
  return u * u * (3 - 2 * u);
}
// -1 teknik direktör. Yedekler ayrı şeritlerden gelir ve ısınma rotasına döner.
export function rushPose(r: Rush, t: number, index: number, base: Person, light = false): Person {
  const coach = index === -1,
    sign = benchSign(r.side),
    age = t - r.start;
  const delay = coach ? 0.45 : 1.4 + index * 1.35;
  const arrive = coach ? 6 : 10 + index * 1.8;
  if ((age <= delay && !light) || age >= 29) return base;
  const back = age > 18;
  const u = back ? ease((29 - age) / 11) : ease((age - delay) / (arrive - delay));
  const origin = coach
    ? base
    : light
      ? { x: sign * (14 + index * 2), z: -39.5 }
      : warmupAt(r.side, index, r.start + (back ? 29 : delay));
  const tx = sign * (coach ? 9.7 : 12 + index * 2),
    tz = (r.lead ? -31.6 : -34.6) - (coach ? 0.2 : index * 0.85);
  const x = origin.x + (tx - origin.x) * u,
    z = origin.z + (tz - origin.z) * u;
  const kind = r.lead
    ? coach
      ? "surge"
      : index === 0
        ? "wings"
        : "leap"
    : coach
      ? "rally"
      : "clap";
  const weight = ease((age - delay) / 2) * ease((20 - age) / 2);
  return {
    x,
    z,
    lookX: back ? origin.x : r.lead ? sign * 10 : 0,
    lookZ: back ? origin.z : 0,
    gesture: {
      kind: "raise",
      hand: sign,
      weight,
      cheer: { kind, time: Math.max(0, (age - arrive + 0.5) / 2.6), seed: 0.35 + index * 0.19 },
    },
  };
}
