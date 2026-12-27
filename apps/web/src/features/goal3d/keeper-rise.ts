import { ACTION_LEAD, type ActionKind, type ClipAction } from "./clip";
import type { KeeperPlan } from "./keeper-plan";

/**
 * Uçan kalecinin yere inişi ve ayağa kalkışı (Burak isteği, 2026-12-26). Eskiden bütün düşüş ve
 * kalkış yarım maç saniyesinde bitiyordu; yayında ışınlanma gibi duruyordu. Artık kaleci düştüğü
 * yerde kalır, dirseğinden, sonra dizinden doğrulur, yüzü hep sahaya dönüktür; kayıttaki yerine
 * ayağa kalktıktan sonra yürür. Süreler maç saniyesidir (yayında saat üç kat hızlı akar).
 */
/** Yana tam uzanılan, yere inişle biten kurtarış ya da boşa uçuş. */
export function fullDive(
  kind: ActionKind,
  offset: number,
  plan: KeeperPlan | undefined,
  followUp = false,
): boolean {
  if (kind === "concede") return offset >= 0.82;
  if (plan)
    return ["palm", "tip", "collapse"].includes(plan.style) || (followUp && plan.span > 0.8);
  return (kind === "dive" && offset >= 0.65) || (followUp && offset > 0.8);
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Uçuşun fiziği: itişte kalça hızı, yere iniş anı (hareketin başından, sn) ve yana kat edilen yol. */
export function diveArc(
  kind: ActionKind,
  offset: number,
  height: number,
  floor: boolean,
  miss?: ClipAction["missMove"],
): { v0: number; hit: number; impact: number; push: number; landed: number } {
  const lead = ACTION_LEAD[kind];
  const failed = kind === "concede";
  const high = clamp((height - 0.4) / 1.7, 0, 1);
  const travel = lead - TAKEOFF;
  const hip =
    miss === "reach"
      ? 1.38
      : miss === "stretch"
        ? 0.83 + 0.38 * high
        : miss === "low"
          ? 0.53
          : floor
            ? 0.365
            : failed
              ? 0.64 + 0.5 * high
              : 0.69 + 0.48 * high;
  const v0 = (hip - 0.87) / travel + 4.905 * travel;
  const impact = Math.sqrt(v0 * v0 + 2 * 9.81 * (0.87 - 0.285));
  const hit = TAKEOFF + (v0 + impact) / 9.81;
  const push = miss
    ? clamp(offset * 0.76, 0.35, miss === "reach" ? 1.52 : 2.12)
    : clamp(offset - 1.01, 0.08, 2.05);
  return { v0, hit, impact, push, landed: push * (1 + 0.94 * (hit - lead + 0.092)) };
}
export const TAKEOFF = 0.19;

/** Kalecinin düştüğü yer: duruşundan yana ve öne (kendi yönünde, m). */
export function landing(a: ClipAction): { side: number; x: number; z: number } {
  const plan = a.keeperPlan;
  const side = plan?.side ?? (a.reach?.side || 1);
  const offset = plan?.span ?? a.reach?.lateral ?? 1.5;
  const height = (a.reach?.interceptHeight ?? a.reach?.height ?? 1) + (plan ? 0.11 : 0);
  const arc = diveArc(a.kind, offset, height, plan?.style === "collapse", a.missMove);
  return { side, x: side * arc.landed, z: 0.3 };
}

/** Bundan kısa sürede doğrulunamaz: kaleci hemen ikinci topa gidiyordur (eski kısa kalkış). */
const SHORTEST = 1;
const LONGEST = { save: 3.6, goal: 5 } as const;

/** Temastan ayağa kalkana dek geçen süre; `free`: kalecinin yeniden gerektiği an (temastan sonra). */
export function riseTime(a: ClipAction, free: number): number | undefined {
  const by = Math.min(a.kind === "concede" ? LONGEST.goal : LONGEST.save, free);
  return by < SHORTEST ? undefined : by;
}

/** Doğrulmanın ilerleyişi 0–1; `age` temastan sonra. */
export function riseProgress(age: number, by: number): number {
  const span = Math.min(2.3, 0.68 * by);
  return Math.max(0, Math.min(1, (age - (by - span)) / span));
}

/** Uçuş ve düşüş yayında seçilsin diye temastan sonra biraz yavaş akar; sonra yerde bekler. */
export function diveClock(elapsed: number, lead: number): number {
  return elapsed <= lead ? elapsed : lead + Math.min(0.95, (elapsed - lead) * 0.68);
}

/** Kayıttaki yere dönüş süresi: `distance` m yürünür. */
export const walkBack = (distance: number) => Math.max(0.9, distance / 2.4);

/** Kalecinin yerde olduğu (ya da yerine yürüdüğü) son uçuş. */
export function lastDive(actions: readonly ClipAction[], side: string, t: number) {
  let found: ClipAction | undefined;
  for (const a of actions) {
    if (a.riseBy === undefined || a.side !== side || a.slot !== 0) continue;
    const age = t - a.t - ACTION_LEAD[a.kind];
    if (age >= 0 && age < a.riseBy + 4 && (!found || a.t > found.t)) found = a;
  }
  return found;
}
