import type { MatchEvent } from "@kagz/shared";
import { eventCountAt } from "../match/replay";
import type { RefereePose } from "./referee";

// Yayın canlandırması. Yalnızca kayıtta süresi kesinleşmiş oyun duraklamaları.
export function reviewAt(events: MatchEvent[], t: number) {
  const next = eventCountAt(events, t);
  const e = events[next - 1],
    resume = events[next];
  if (!e || !resume) return;
  const goal = e.type === "goal";
  const start = e.t + (goal ? 29 : 8);
  const age = t - start;
  if (age < 0 || age >= 39 || resume.t < start + 43) return;
  let label: string;
  if (e.type === "redCard" && (resume.type === "freeKick" || resume.type === "penalty"))
    label = "KIRMIZI KART";
  else if ((e.type === "foul" || e.type === "yellowCard") && resume.type === "penalty")
    label = "PENALTI";
  else if (goal && resume.type === "kickoff" && e.side) {
    // Şut anında en az bir saha oyuncusu 1,5 metre içindeyse.
    const shot = events[next - 2];
    if (shot?.type !== "shot" || !shot.snapshot || shot.side !== e.side) return;
    const s = shot.snapshot,
      def = s[e.side === "home" ? "away" : "home"];
    let pressure = false;
    for (let i = 2; i + 1 < def.length; i += 2)
      if (Math.hypot(def[i]! - s.ball[0], def[i + 1]! - s.ball[1]) <= 15) pressure = true;
    if (!pressure) return;
    label = "GOL GEÇERLİ";
  } else return;
  return { age, at: e.t, label, show: age >= 10 && age < 27, decision: age >= 21 };
}
export type Review = NonNullable<ReturnType<typeof reviewAt>>;
const smooth = (v: number) => {
  const u = Math.max(0, Math.min(1, v));
  return u * u * (3 - 2 * u);
};
export function visitMonitor(p: RefereePose, r: Review, swapped: boolean) {
  const m = swapped ? -1 : 1;
  const w = smooth(r.age / 14) * smooth((39 - r.age) / 15);
  const turn = smooth(r.age / 2) * smooth((20 - r.age) / 2);
  p.x += (525 - 45 * m - p.x) * w;
  p.y += (340 - 358 * m - p.y) * w;
  p.lookX += (525 - 52 * m - p.lookX) * turn;
  p.lookY += (340 - 370 * m - p.lookY) * turn;
  p.point *= 1 - w;
  p.raise *= 1 - w;
  if (r.age >= 20 && r.age < 23) p.reviewSign = (r.age - 20) / 3;
  if (r.age >= 23 && r.age < 27) {
    p.point = smooth(r.age - 23) * smooth(27 - r.age);
    p.aimX = m * 0.12;
    p.aimY = m;
  }
}
