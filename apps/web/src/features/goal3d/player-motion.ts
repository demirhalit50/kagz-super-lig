import type { PlayerPublic } from "@kagz/shared";
import { runningStyle } from "./gait";

export type MotionTraits = ReturnType<typeof traits>;
export type MotionRoster = ReadonlyMap<string, MotionTraits>;
type Public = Pick<PlayerPublic, "id" | "attributes">;
export function motionRoster(home?: readonly Public[], away?: readonly Public[]): MotionRoster {
  const result = new Map<string, MotionTraits>();
  for (const squad of [home, away])
    for (const p of squad ?? []) result.set(p.id, traits(p.attributes));
  return result;
}

// Yalnızca görünür özellikler. Maç kaydındaki mesafeye ve süreye dokunulmaz.
export function traits({ physical, technical, mental }: Public["attributes"]) {
  const scale = (v: number) => Math.min(1, Math.max(0, (v - 5) / 13));
  return {
    pace: scale(physical.pace),
    strength: scale(physical.strength),
    agility: scale(physical.agility),
    touch: scale(technical.firstTouch),
    dribbling: technical.dribbling,
    marking: (scale(technical.tackling) + scale(mental.positioning)) / 2,
  };
}

const wide = new Set(["LM", "RM", "LW", "RW"]);
const midfield = new Set(["DM", "CM", "AM"]);
export function playingStyle(id: string, position?: string, profile?: MotionTraits) {
  const base = runningStyle(id);
  if (!position || position === "GK") return { ...base, power: 0, control: 0, brace: 0, burst: 0 };
  const wing = wide.has(position),
    defender = ["CB", "LB", "RB", "DM"].includes(position);
  const power = (profile?.strength ?? 0.5) - 0.5;
  const pace = (profile?.pace ?? 0.5) - 0.5;
  const nimble = (profile?.agility ?? 0.5) - 0.5;
  const brace = defender ? 0.35 + 0.65 * (profile?.marking ?? 0.5) : 0;
  const burst = pace * 0.8 + (wing ? 0.22 : 0);
  return {
    ...base,
    power,
    brace,
    burst,
    control: (profile?.touch ?? 0.5) - 0.5,
    cadence: base.cadence * (1 + 0.13 * nimble - 0.11 * power + 0.045 * Number(wing)),
    arm: base.arm + 0.23 * burst,
    lean: base.lean + 0.155 * burst,
    width: base.width + 0.105 * brace + 0.09 * power,
    shoulder: base.shoulder + 0.38 * power,
    knee: base.knee + 0.12 * nimble,
  };
}

export type Flair = "elastic" | "chop" | "double";
export function flairFor(
  id: string,
  position: string,
  seq: number,
  at: number,
  dribbling: number,
): Flair | undefined {
  if (dribbling < 14 || !(wide.has(position) || midfield.has(position))) return;
  // Maç olayı başına tek seçim. İleri/geri sarma, kare hızı ve saha yönü sonucu değiştirmez.
  let h = 2166136261;
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ seq, 0x45d9f3b);
  h = Math.imul(h ^ Math.round(at * 100), 0x45d9f3b);
  const roll = (h ^ (h >>> 16)) >>> 0;
  if (roll / 4294967296 >= (dribbling >= 17 ? 0.03 : 0.02)) return;
  return (["elastic", "chop", "double"] as const)[roll % 3];
}

export function flairPath(kind: Flair, t: number) {
  const ramp = (a: number, b: number) => {
    const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
    return u * u * (3 - 2 * u);
  };
  // Ayağın dışıyla gösterip içiyle çek, destek ayağının arkasından kes veya iki kez yön göster.
  const side =
    kind === "elastic"
      ? -3.65 + 8.4 * ramp(-0.28, -0.09) - 9.2 * ramp(-0.09, 0.055) + 10.1 * ramp(0.055, 0.215)
      : kind === "chop"
        ? -3.65 - 1.45 * ramp(-0.24, -0.07) + 10.75 * ramp(-0.07, 0.17)
        : -3.65 + 6.6 * ramp(-0.31, -0.18) - 6.6 * ramp(-0.18, -0.04) + 9.3 * ramp(-0.04, 0.215);
  const back = kind === "chop" ? 3.7 * ramp(-0.21, 0) * (1 - ramp(0, 0.21)) : 0;
  return { side, back };
}
