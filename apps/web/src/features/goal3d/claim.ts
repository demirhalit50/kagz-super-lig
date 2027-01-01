import {
  PITCH_LENGTH,
  PITCH_WIDTH,
  type MatchEvent,
  type PositionFrame,
  type Side,
} from "@kagz/shared";
import type { Leg } from "./play-track";
import { shotSeed } from "./shot-kinds";
import {
  actKey,
  arc,
  clamp,
  mix,
  smooth,
  spotOf,
  world,
  type SetAct,
  type SetBall,
} from "./set-play";

/**
 * Ortaya çıkan kaleci (Burak, 2027-01-01: "ortalara çıkıp topu yumruklama"). Kayıtta savunmacının
 * kestiği ortalarda kaleci çizgisinde bekliyordu. Burada kalesinin önüne düşen ortaya çıkar, topu
 * rakibin üstünden yumruklar; top kayıtta onu kesen savunmacının önüne düşer. Topu kimin aldığı ve
 * sonraki olay aynıdır. Ölçüler desimetre, saatler maç saniyesi.
 */
type Point = readonly [number, number];
interface Who {
  side: Side;
  slot: number;
}
export interface Claim {
  seq: number;
  keeper: Who;
  /** Kalecinin önünde topa yükselen rakip. */
  rival?: Who;
  /** Ortanın çıktığı, yumruklandığı ve savunmacıya vardığı an. */
  kick: number;
  hit: number;
  met: number;
  from: Point;
  /** Topun yumruklandığı ve savunmacının aldığı yer. */
  punch: Point;
  meet: Point;
}

/** Yumruğun topa değdiği yükseklik (m). */
const FIST = 2.5;
const RUN = 1.5;
const BACK = 2.6;
const SPRINT = 82;
const MID = PITCH_WIDTH / 2;

export function planClaims(
  events: readonly MatchEvent[],
  legs: readonly Leg[],
  at: (t: number) => PositionFrame,
  last: number,
  busy: (who: Who, from: number, to: number) => boolean,
): Claim[] {
  const out: Claim[] = [];
  events.forEach((cross, i) => {
    const next = events[i + 1];
    if (cross.type !== "cross" || !cross.side || next?.type !== "interception") return;
    if (next.side === cross.side || events[i - 1]?.type === "corner") return;
    const side = next.side!;
    const k = legs.findIndex(
      (l) =>
        !l.fetch &&
        !!l.loft &&
        Math.abs(l.a.t - cross.t) < 1.3 &&
        l.b.who?.side === side &&
        !!l.b.who.slot,
    );
    const leg = legs[k];
    const after = legs[k + 1];
    if (!leg || !after) return;
    const right = side === "away";
    /** Kalesine uzaklık. */
    const depth = (x: number) => (right ? PITCH_LENGTH - x : x);
    const { a, b } = leg;
    if (depth(b.x) < 42 || depth(b.x) > 150 || Math.abs(b.y - MID) > 150) return;
    const met = Math.min(after.a.t - 0.12, b.t + 0.7, last - 0.5);
    const hit = met - clamp(0.45 + Math.hypot(b.x - a.x, b.y - a.y) / 1500, 0.55, 0.8);
    if (hit - a.t < 0.9) return;
    const keeper = { side, slot: 0 };
    if (busy(keeper, hit - RUN, hit + BACK)) return;
    const meet = at(met).ball;
    const [kx, ky] = spotOf(at(hit), side, 0);
    // Savunmacının önünde, ortanın geldiği yana yakın bir yerde buluşur.
    const px = clamp(depth(meet[0]) - 34, 20, 68);
    const py = MID + clamp(0.55 * (meet[1] - MID) + 0.12 * (a.y - MID), -46, 46);
    const punch: Point = [right ? PITCH_LENGTH - px : px, py];
    const far = Math.hypot(punch[0] - kx, punch[1] - ky);
    if (far > 75 || Math.hypot(meet[0] - punch[0], meet[1] - punch[1]) < 26) return;
    // Her ortaya çıkılmaz; yakına düşene daha çok çıkılır.
    if (shotSeed(meet[0], meet[1], a.t) > 0.9 - 0.005 * far) return;
    const scene: Claim = {
      seq: cross.seq,
      keeper,
      kick: a.t,
      hit,
      met,
      from: [a.x, a.y],
      punch,
      meet,
    };
    if (pace(scene, keeper, at) > SPRINT) return;
    let best = 110;
    for (let slot = 1; slot < 11; slot++) {
      const who = { side: cross.side!, slot };
      const [x, y] = spotOf(at(hit), who.side, slot);
      const gap = Math.hypot(x - punch[0], y - punch[1]);
      if (gap >= best || busy(who, hit - RUN, hit + BACK) || pace(scene, who, at) > SPRINT)
        continue;
      best = gap;
      scene.rival = who;
    }
    out.push(scene);
  });
  return out;
}

const weightOf = (c: Claim, t: number) =>
  smooth(c.hit - RUN, c.hit - 0.05, t) * (1 - smooth(c.hit + 0.5, c.hit + BACK, t));

/** Kaleci topun altında, rakip onun saha tarafındadır. */
function goal(c: Claim, who: Who): Point {
  const out = c.keeper.side === "home" ? 1 : -1;
  return who.slot ? [c.punch[0] + out * 5.5, c.punch[1] + 4] : [c.punch[0] - out * 4, c.punch[1]];
}

function pace(c: Claim, who: Who, at: (t: number) => PositionFrame) {
  const [gx, gy] = goal(c, who);
  let top = 0;
  let before: Point | undefined;
  for (let t = c.hit - RUN; t <= c.hit + BACK; t += 0.12) {
    const [x, y] = spotOf(at(t), who.side, who.slot);
    const w = weightOf(c, t);
    const now: Point = [mix(x, gx, w), mix(y, gy, w)];
    if (before) top = Math.max(top, Math.hypot(now[0] - before[0], now[1] - before[1]) / 0.12);
    before = now;
  }
  return top;
}

const current = (list: readonly Claim[], t: number) =>
  list.find((c) => t > Math.min(c.kick, c.hit - RUN) && t < c.hit + BACK);

export function applyClaims(list: readonly Claim[], f: PositionFrame, t: number) {
  const c = current(list, t);
  if (!c) return;
  const w = weightOf(c, t);
  if (w)
    for (const who of c.rival ? [c.keeper, c.rival] : [c.keeper]) {
      const team = f[who.side];
      const j = 2 * who.slot;
      const [gx, gy] = goal(c, who);
      team[j] = mix(team[j]!, gx, w);
      team[j + 1] = mix(team[j + 1]!, gy, w);
    }
  if (t <= c.kick || t >= c.met) return;
  const [from, to, u] =
    t < c.hit
      ? [c.from, c.punch, (t - c.kick) / (c.hit - c.kick)]
      : [c.punch, c.meet, (t - c.hit) / (c.met - c.hit)];
  f.ball = [mix(from[0], to[0], u), mix(from[1], to[1], u)];
}

export function claimBall(
  list: readonly Claim[],
  f: PositionFrame,
  t: number,
  swapped: boolean,
): SetBall | undefined {
  const c = current(list, t);
  if (!c || t <= c.kick || t >= c.met) return;
  const [x, z] = world(f.ball[0], f.ball[1], swapped);
  const height =
    t < c.hit
      ? arc(0, FIST - 0.11, c.hit - c.kick, (t - c.kick) / (c.hit - c.kick))
      : arc(FIST - 0.11, 0, c.met - c.hit, (t - c.hit) / (c.met - c.hit));
  return { x, z, height, weight: 1, lift: 1 };
}

export function claimActs(
  list: readonly Claim[],
  f: PositionFrame,
  t: number,
  swapped: boolean,
): Map<number, SetAct> | undefined {
  const c = current(list, t);
  const phase = c ? t - c.hit : -9;
  if (!c || phase < -0.75 || phase > 0.9) return;
  const acts = new Map<number, SetAct>();
  const [px, pz] = world(c.punch[0], c.punch[1], swapped);
  const [mx, mz] = world(c.meet[0], c.meet[1], swapped);
  const length = Math.hypot(mx - px, mz - pz) || 1;
  // Yumruk topun gittiği yöne savrulur, sonra kollar iner.
  const through = 0.5 * smooth(0, 0.16, phase);
  const [kx, kz] = world(...spotOf(f, c.keeper.side, 0), swapped);
  acts.set(actKey(c.keeper.side, 0), {
    kind: "punch",
    weight: smooth(-0.5, -0.12, phase) * (1 - smooth(0.25, 0.7, phase)),
    yaw: Math.atan2(mx - kx, mz - kz),
    turn: smooth(-0.6, -0.15, phase) * (1 - smooth(0.5, 0.9, phase)),
    x: px + (through * (mx - px)) / length,
    y: FIST + 0.12 * smooth(0, 0.16, phase) - 0.9 * smooth(0.2, 0.6, phase),
    z: pz + (through * (mz - pz)) / length,
    phase,
    // Yakın direğe gelen ortada tek, ötekilerde iki yumruk.
    side: c.seq % 3 ? 0 : 1,
    stoop: 0,
  });
  if (c.rival) {
    const age = phase - 0.04;
    const weight = smooth(-0.53, -0.29, age) * (1 - smooth(0.36, 0.7, age));
    if (weight > 0) {
      const [rx, rz] = world(...spotOf(f, c.rival.side, c.rival.slot), swapped);
      acts.set(actKey(c.rival.side, c.rival.slot), {
        kind: "leap",
        weight,
        yaw: Math.atan2(px - rx, pz - rz),
        turn: weight,
        x: px,
        y: 2.2,
        z: pz,
        phase: age,
        side: 1,
        stoop: 0,
      });
    }
  }
  return acts;
}
