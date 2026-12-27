import { attacking, defending, type MatchContext } from "./context";
import { corridor, sight, type Point } from "./pitch-reading";
import { staysBack } from "./pass-options";
import { personalAt } from "./team";
import { beyond } from "./tactical-lab";
import { zoneKey, zoneNearest, type Zone } from "./zones";

const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// Alıcı topu kontrol edince pası üçüncü bir oyuncuya aktarabilecek mi?
// Aynı hat üzerinde gölgelenen iki oyuncuyu üçgen sayma.
export function hasExit(ball: Point, target: Point, support: Point[], rivals: Point[]) {
  const dx = target[0] - ball[0],
    dy = target[1] - ball[1],
    length = Math.hypot(dx, dy);
  for (const p of support) {
    const gap = dist(target, p);
    if (gap < 5 || gap > 17 || p[0] < target[0] - 7) continue;
    if (Math.abs(dx * (p[1] - target[1]) - dy * (p[0] - target[0])) < 0.55 * length * gap) continue;
    const clear = corridor(target, p, rivals);
    if (clear.lane >= 1.8 && clear.room >= 2.8) return true;
  }
  return false;
}

// Sadece açık oyunda, başarılı pasın seçilmiş bölgesinde son bakış.
// İlave kura yok. Duran top, kontra, ceza sahası ve ofsayt kararı korunur.
export function readWindow(
  c: MatchContext,
  to: Zone,
  planned: number,
  previous: number,
  seconds: number,
) {
  const frame = c.lab?.frame;
  if (
    !frame ||
    c.keyframes.at(-1)?.place ||
    c.onCounter ||
    c.inTransition ||
    c.zone.band < 2 ||
    to.band < 2 ||
    to.band > 3 ||
    to.band < c.zone.band ||
    planned <= 0 ||
    seconds <= 0
  )
    return planned;
  const scan = sight(c);
  if (!scan || scan.pressure > 0.75) return planned;
  const { ball, teammate, rivals, read } = scan;
  const a = attacking(c),
    d = defending(c);
  const meet = (i: number): Point => {
    const p = teammate(i),
      [u, v] = zoneNearest(to, p[0] / 105, p[1] / 68);
    return [105 * u, 68 * v];
  };
  const original = meet(planned);
  const route = corridor(ball, original, rivals);
  const back = original[0] < ball[0] - 6;
  const blocked = route.lane < 1.1 || route.room < 1.7;
  if (!blocked && (!back || a.ins.transition === "hold" || scan.pressure > 0.32)) return planned;
  const absent: number[] = [];
  for (let j = 0; j <= 10; j++) if (d.sentOffAt[j]! <= c.t) absent.push(j);
  // Erken koşuyu mevcut zamanlama ve ofsayt denetimine bırak.
  if (beyond(frame, c.pos, planned, absent)) return planned;
  const support = new Map<number, Point>();
  for (let j = 1; j <= 10; j++)
    if (j !== c.holder && a.sentOffAt[j]! > c.t && !beyond(frame, c.pos, j, absent))
      support.set(j, teammate(j));
  const weights = a.attackWeights[zoneKey(to)]!;
  let best = planned,
    threshold = 0;
  for (let i = 1; i <= 10; i++) {
    if (
      !weights[i] ||
      i === planned ||
      i === c.holder ||
      i === previous ||
      i === a.markedSlot ||
      i === a.doubleMarkedSlot ||
      a.sentOffAt[i]! <= c.t ||
      beyond(frame, c.pos, i, absent)
    )
      continue;
    const p = teammate(i),
      target = meet(i);
    const progress = target[0] - ball[0],
      length = dist(ball, target);
    if (
      progress < 2 ||
      length < 6 ||
      length > 16 + 9 * read ||
      Math.abs(target[1] - ball[1]) < 3 ||
      target[0] < original[0] - 4
    )
      continue;
    const run = dist(p, target);
    if (
      run > Math.min(6, seconds * (3.8 + 0.16 * a.attrs[i]!.physical.pace)) ||
      staysBack(a.ins, personalAt(a, i), a.slots[i]!)
    )
      continue;
    const { lane, room } = corridor(ball, target, rivals);
    if (lane < 2.8 || room < 4 || corridor(ball, p, rivals).lane < 2.2) continue;
    const exit = hasExit(
      ball,
      target,
      Array.from(support)
        .filter(([slot]) => slot !== i)
        .map(([, spot]) => spot),
      rivals,
    );
    if (!exit && (!blocked || read < 0.6)) continue;
    const score =
      Math.min(lane, 5) +
      Math.min(room, 6) +
      Math.min(progress, 10) * 0.3 -
      run * 0.6 +
      (exit ? 3 : 0);
    if (score > threshold) {
      best = i;
      threshold = score;
    }
  }
  return best;
}
