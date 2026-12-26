import {
  PITCH_LENGTH,
  PITCH_WIDTH,
  type MatchEvent,
  type MatchLineups,
  type PositionFrame,
  type Side,
} from "@kagz/shared";
import { lineupsAt } from "../match/replay";
import type { Leg } from "./play-track";
import type { Hold } from "./staging";
import {
  actKey,
  arc,
  clamp,
  freeOf,
  mix,
  smooth,
  spotOf,
  world,
  type SetAct,
  type SetBall,
} from "./set-play";

/**
 * Taç atışı (Burak, 2026-12-23): kayıtta atan oyuncu çizginin içinde, bazen metrelerce uzakta
 * duruyor ve top yerden kendiliğinden gidiyordu. Burada atan çizginin gerisine koşar, topu yerden
 * alır, iki elle başının arkasından atar (kural: iki ayak yerde ve çizgide ya da gerisinde) ve
 * sahaya döner. Topun çıkış ve varış saati motorundur. Desimetre, maç saniyesi.
 */
export interface ThrowScene {
  side: Side;
  slot: number;
  /** Topun çizgide durduğu, atanın yola çıktığı, topun başına vardığı ve topu eline aldığı an. */
  dead: number;
  start: number;
  at: number;
  picked: number;
  /** Topun elden çıktığı ve alıcıya vardığı an; atanın kayıttaki yoluna döndüğü an. */
  release: number;
  land: number;
  end: number;
  /** Kayıttaki koşusundan ayrıldığı ve ona döndüğü yer. */
  from: readonly [number, number];
  back: readonly [number, number];
  /** Atışta durduğu yer ve atış yönü (birim). */
  x: number;
  y: number;
  dx: number;
  dy: number;
  /** Uzun taçta koşuya başladığı yer. */
  runX: number;
  runY: number;
  long: boolean;
  /** Hazırlık süresi kısaysa hareket bu oranda hızlanır. */
  pace: number;
  target: { x: number; y: number };
  receiver?: { side: Side; slot: number; chest: boolean };
  /** Boşa çıkar gibi yapan arkadaşlar ve markajcılar: topa göre açılma yönü. */
  movers: { side: Side; slot: number; x: number; y: number; lag: number }[];
}

/** Ayak bileğinin çizgiden uzaklığı: krampon burnu da çizginin gerisinde kalır. */
const BEHIND = 4.4;
/** Topun ele alındığı ve elden çıktığı an gövdeden uzaklığı (dm). */
const REST_AHEAD = 4.2;
const RELEASE_AHEAD = 4;
const RELEASE_HEIGHT = 2.02;
/** Atıştan önce topun kaldırıldığı süre: göğüs → baş üstü → ense → atış. */
const RAISE = 1.9;
const OVERHEAD = 1.15;
const BEHIND_HEAD = 0.5;
const LONG_RUN = 30;
/** Topu alıp kaldırmaya yeten süre ve çizgiye koşu hızı (dm/sn). */
const PREPARE = 2;
const JOG = 66;
const CHEST = 1.28;

export function planThrows(
  frames: PositionFrame[],
  interval: number,
  events: readonly MatchEvent[],
  lineups: MatchLineups | null,
  legs: Leg[],
): ThrowScene[] {
  const out: ThrowScene[] = [];
  if (!lineups) return out;
  let index = 0;
  const last = frames.length - 1;
  events.forEach((e, k) => {
    const next = events[k + 1];
    if (e.type !== "throwIn" || !e.side || !next || next.playerId !== e.playerId) return;
    if (next.type !== "pass" && next.type !== "longThrow") return;
    const now = lineupsAt(lineups, events as MatchEvent[], k);
    const slot = now?.[e.side].find((p) => p.playerId === e.playerId)?.slot;
    if (!slot || next.t > last * interval) return;
    // Top kayıtta çizgide beklerken oyuncunun elindedir; son durduğu kayıt atış anıdır.
    let still = Math.min(last, Math.floor(next.t / interval + 1e-6));
    const spot = frames[still]!.ball;
    const y0 = spot[1];
    if (y0 > 25 && y0 < PITCH_WIDTH - 25) return;
    const same = (i: number) =>
      Math.hypot(frames[i]!.ball[0] - spot[0], frames[i]!.ball[1] - spot[1]) < 9;
    while (still < last && still * interval < next.t + 2 && same(still + 1)) still++;
    let first = Math.floor(next.t / interval + 1e-6);
    while (first > 0 && next.t - first * interval < 7 && same(first - 1)) first--;
    while (index < legs.length && legs[index]!.b.t <= still * interval + 0.05) index++;
    const leg = legs[index];
    if (!leg || leg.b.t > still * interval + 4) return;
    const land = leg.b.t;
    const release = Math.min(Math.max(next.t, still * interval), land - 0.55);
    const dead = Math.min(first * interval, release - 1.2);
    const near = y0 > PITCH_WIDTH / 2;
    const x = clamp(spot[0], 14, PITCH_LENGTH - 14);
    const y = near ? PITCH_WIDTH + BEHIND : -BEHIND;
    // Gövde hedefe döner ama çizgiye sırtını veremez.
    const inward = near ? -1 : 1;
    const angle = clamp(Math.atan2(leg.b.x - x, Math.abs(leg.b.y - y)), -0.95, 0.95);
    const dx = Math.sin(angle);
    const dy = Math.cos(angle) * inward;
    const long = next.type === "longThrow" && release - dead > 2.2;
    const runX = long ? x - dx * LONG_RUN * 0.8 : x;
    const runY = long ? (near ? PITCH_WIDTH + 30 : -30) : y;
    // Topun başına atıştan yeterince önce varır. Kayıtta uzaktaysa yola top dışarı çıkmadan koyulur;
    // hızı insanca kalana kadar başlangıç geriye alınır.
    const place = (t: number) =>
      spotOf(frames[clamp(Math.round(t / interval), 0, last)]!, e.side!, slot);
    const away = (t: number) => {
      const [px, py] = place(t);
      return Math.hypot(px - runX, py - runY);
    };
    const latest = release - PREPARE;
    let start = Math.max(0, Math.min(dead - 0.2, latest - 0.5));
    while (start > 0 && latest - start < 14 && away(start) > JOG * (latest - start)) start -= 0.5;
    start = Math.max(0, start);
    // Aynı oyuncu yeniden taç kullanıyorsa ilk atışı bitirmeden ötekine koşamaz.
    const prior = out
      .slice()
      .reverse()
      .find((v) => v.side === e.side && v.slot === slot);
    const linked = prior && prior.end > start;
    if (linked) start = Math.max(start, prior.release + 0.65);
    const from = linked ? ([prior.x, prior.y] as const) : place(start);
    const at = clamp(
      start + Math.hypot(from[0] - runX, from[1] - runY) / JOG,
      start + 0.35,
      latest,
    );
    let end = release + 2.1;
    while (end < release + 9 && end < last * interval && away(end) > JOG * (end - release - 0.6))
      end += 0.5;
    const back = place(end);
    const pick = clamp((release - at) * 0.36, 0.45, 1.3);
    const picked = at + pick;
    const pace = clamp((release - picked) / RAISE, 0.45, 1);
    const who = leg.b.who;
    const span = Math.hypot(leg.b.x - x, leg.b.y - y);
    const [rx, ry] = who
      ? spotOf(frames[Math.min(last, Math.round(land / interval))]!, who.side, who.slot)
      : [leg.b.x, leg.b.y];
    // Topu sırtının arkasında sürecek alıcı göğsüyle almaz: top gövdesinin içinden geçerdi.
    const front = (leg.b.x - rx) * (x - leg.b.x) + (leg.b.y - ry) * (y - leg.b.y) > 0;
    const chest =
      !!who &&
      who.side === e.side &&
      !long &&
      front &&
      span > 65 &&
      (e.seq + who.slot) % 4 !== 0 &&
      (legs[index + 1]?.a.t ?? Infinity) > land + 0.8;
    // Göğse gelen top ayağın önüne değil, gövdenin atana bakan yüzüne değer. Uzakta kalan alıcı
    // topa zaten bir adımla yetişir (play-track.ts › lunge).
    const target = { x: leg.b.x, y: leg.b.y };
    if (chest) {
      const gap = Math.max(6, Math.hypot(rx - leg.b.x, ry - leg.b.y));
      target.x += ((rx - leg.b.x) * 6) / gap + ((x - leg.b.x) / span) * 3;
      target.y += ((ry - leg.b.y) * 6) / gap + ((y - leg.b.y) / span) * 3;
    }
    const receiver = who && who.side === e.side ? { ...who, chest } : undefined;
    const before = frames[Math.max(0, Math.round((release - 1) / interval))]!;
    const movers: ThrowScene["movers"] = [];
    for (const side of [e.side, e.side === "home" ? "away" : "home"] as const) {
      const near = [];
      for (let s = 1; s < 11; s++) {
        if (side === e.side && s === slot) continue;
        const [mx, my] = spotOf(before, side, s);
        const gap = Math.hypot(mx - x, my - y);
        if (gap > 45 && gap < 260) near.push({ s, mx, my, gap });
      }
      near.sort((a, b) => a.gap - b.gap);
      for (const [i, m] of near.slice(0, 3).entries()) {
        // Hücumcu önce uzaklaşıp topa gelir ya da tersi; markajcı bir adım geriden izler.
        const away = (i % 2 ? -1 : 1) * (side === e.side ? 13 : 9);
        movers.push({
          side,
          slot: m.s,
          x: ((m.mx - x) / m.gap) * away,
          y: ((m.my - y) / m.gap) * away,
          lag: side === e.side ? 0 : 0.28,
        });
      }
    }
    // Uçuş artık elden çıkıp aynı anda alıcıya varır.
    leg.a = { ...leg.a, t: release, x: x + dx * RELEASE_AHEAD, y: y + dy * RELEASE_AHEAD };
    leg.travel = land - release;
    leg.drag = 0.05;
    leg.fetch = false;
    out.push({
      side: e.side,
      slot,
      dead,
      start,
      at,
      picked,
      release,
      land,
      end,
      from,
      back,
      x,
      y,
      dx,
      dy,
      runX,
      runY,
      long,
      pace,
      target,
      ...(receiver ? { receiver } : {}),
      movers,
    });
  });
  return out;
}

/** Atanın durduğu yer: uzun taçta koşu çizginin gerisinde biter. */
function stand(s: ThrowScene, t: number): [number, number] {
  if (!s.long) return [s.x, s.y];
  const from = Math.max(s.picked, s.release - 1.75 * s.pace);
  const k = clamp((t - from) / (s.release - 0.22 - from));
  const u = k * k * (2.2 - 1.2 * k);
  return [mix(s.runX, s.x, u), mix(s.runY, s.y, u)];
}

/** Görüntüdeki yerler: atan çizginin gerisine gelir, arkadaşları boşa kaçar. */
export function stageThrow(s: ThrowScene, f: PositionFrame, t: number, holds: readonly Hold[]) {
  const k = freeOf(holds, s.side, s.slot, t);
  if (k > 0) {
    const w = k * smooth(s.start, s.start + 0.6, t) * (1 - smooth(s.end - 0.6, s.end, t));
    let [x, y] = stand(s, t);
    if (t < s.at) {
      const u = clamp((t - s.start) / (s.at - s.start));
      const k = u * (1 + 0.35 * u * (1 - u));
      x = mix(s.from[0], x, k);
      y = mix(s.from[1], y, k);
    } else if (t > s.release + 0.6) {
      const k = clamp((t - s.release - 0.6) / (s.end - s.release - 0.6)) ** 1.25;
      x = mix(x, s.back[0], k);
      y = mix(y, s.back[1], k);
    }
    const team = f[s.side];
    team[2 * s.slot] = mix(team[2 * s.slot]!, x, w);
    team[2 * s.slot + 1] = mix(team[2 * s.slot + 1]!, y, w);
  }
  for (const m of s.movers) {
    const loose = freeOf(holds, m.side, m.slot, t);
    const a = s.release - 2.6 + m.lag;
    const u = clamp((t - a) / (s.land - 0.1 - a));
    // Bir yöne iki adım, sonra ters yöne: marke edenden kurtulma koşusu. Uçlarda sapma sıfırdır.
    const k = loose * Math.sin(u * Math.PI * 2) * Math.sin(u * Math.PI) * 1.3;
    const team = f[m.side];
    // Sahanın dışındaki oyuncu (köşeden yeni vurmuş olabilir) bir anda içeri alınmaz.
    const x = team[2 * m.slot]!;
    const y = team[2 * m.slot + 1]!;
    team[2 * m.slot] = mix(x, clamp(x + m.x, 3, PITCH_LENGTH - 3), k);
    team[2 * m.slot + 1] = mix(y, clamp(y + m.y, 3, PITCH_WIDTH - 3), k);
  }
}

/** Topun atanın gövdesine göre yeri: önünde (m) ve yerden yüksekliği (m). */
export function handBall(s: ThrowScene, t: number): { ahead: number; height: number } {
  const p = s.pace;
  const keys: [number, number, number][] = [
    [s.at + (s.picked - s.at) * 0.45, REST_AHEAD / 10, 0.11],
    [s.picked, 0.33, 1.2],
    [s.release - RAISE * p, 0.33, 1.2],
    [s.release - OVERHEAD * p, 0, 1.98],
    [s.release - BEHIND_HEAD * p, -0.44, 1.64],
    [s.release, RELEASE_AHEAD / 10, RELEASE_HEIGHT],
  ];
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1]![0]) i++;
  const a = keys[i]!;
  const b = keys[i + 1]!;
  const u = clamp((t - a[0]) / Math.max(0.01, b[0] - a[0]));
  // Kamçı hızlanarak biter; öteki geçişler yumuşaktır. Top başın üstünden yay çizerek geçer.
  const whip = i === keys.length - 2;
  const k = whip ? u ** 1.8 : u * u * (3 - 2 * u);
  return {
    ahead: mix(a[1], b[1], k),
    height: mix(a[2], b[2], k) + (whip ? 0.16 * Math.sin(Math.PI * k) : 0),
  };
}

export function throwBall(
  s: ThrowScene,
  f: PositionFrame,
  t: number,
  swapped: boolean,
  met = Infinity,
): SetBall | undefined {
  if (t < s.release) {
    const lifted = s.at + (s.picked - s.at) * 0.45;
    const [px, py] = t < lifted ? stand(s, lifted) : spotOf(f, s.side, s.slot);
    const { ahead, height } = handBall(s, t);
    const [x, z] = world(px + s.dx * ahead * 10, py + s.dy * ahead * 10, swapped);
    const weight = t < s.at ? smooth(s.dead - 0.7, s.dead + 0.1, t) : 1;
    return { x, z, height: Math.max(0, height - 0.11), weight, lift: weight };
  }
  const land = Math.min(s.land, met);
  const u = (t - s.release) / (land - s.release);
  const [x, z] = world(
    mix(s.x + s.dx * RELEASE_AHEAD, s.target.x, u),
    mix(s.y + s.dy * RELEASE_AHEAD, s.target.y, u),
    swapped,
  );
  const chest = s.receiver?.chest;
  if (u >= 1) {
    if (!chest || met < s.land) return;
    // Göğüste yumuşayan top ayağın önüne düşer.
    const age = t - s.land;
    const height = Math.max(0, CHEST + 0.5 * age - 4.905 * age * age);
    return { x, z, height, weight: 1 - smooth(0.1, 0.65, age), lift: 1 - smooth(0.5, 0.65, age) };
  }
  const seconds = land - s.release;
  const height = arc(RELEASE_HEIGHT - 0.11, chest ? CHEST : 0.1, seconds, u);
  const weight = chest && met >= s.land ? 1 : 1 - smooth(0.72, 1, u);
  return { x, z, height, weight, lift: weight };
}

export function throwActs(
  s: ThrowScene,
  f: PositionFrame,
  t: number,
  swapped: boolean,
): Map<number, SetAct> {
  const acts = new Map<number, SetAct>();
  const sign = swapped ? -1 : 1;
  const yaw = Math.atan2(sign * s.dx, sign * s.dy);
  const weight =
    smooth(s.at - 0.25, s.at + 0.12, t) * (1 - smooth(s.release + 0.4, s.release + 0.8, t));
  if (weight > 0) {
    const p = s.pace;
    const [px, py] = spotOf(f, s.side, s.slot);
    const after = clamp((t - s.release) / 0.55);
    const held = handBall(s, t);
    // Top çıktıktan sonra eller atış yönünde öne ve aşağı iner.
    const ahead = held.ahead + 0.26 * Math.sin((after * Math.PI) / 2);
    const [x, z] = world(px + s.dx * ahead * 10, py + s.dy * ahead * 10, swapped);
    const mid = s.at + (s.picked - s.at) * 0.45;
    const arch =
      smooth(s.release - RAISE * p, s.release - BEHIND_HEAD * p, t) *
      (1 - smooth(s.release - 0.42 * p, s.release - 0.05, t));
    acts.set(actKey(s.side, s.slot), {
      kind: "throw",
      weight,
      yaw,
      turn: smooth(s.at - 0.3, s.at + 0.1, t) * (1 - smooth(s.release + 0.45, s.release + 0.9, t)),
      x,
      y: held.height - 0.75 * after * after,
      z,
      phase: smooth(s.release - 0.3 * p, s.release + 0.1, t) - arch,
      side: s.long ? smooth(s.release - 0.5, s.release - 0.15, t) : 0,
      stoop: smooth(s.at - 0.1, mid, t) * (1 - smooth(mid + 0.05, s.picked, t)),
    });
  }
  const r = s.receiver;
  if (r?.chest) {
    const w = smooth(s.land - 0.5, s.land - 0.1, t) * (1 - smooth(s.land + 0.15, s.land + 0.55, t));
    if (w > 0) {
      const [px, py] = spotOf(f, r.side, r.slot);
      const back = Math.atan2(sign * (s.x - px), sign * (s.y - py));
      const [x, z] = world(px, py, swapped);
      acts.set(actKey(r.side, r.slot), {
        kind: "chest",
        weight: w,
        yaw: back,
        turn: w,
        x,
        y: CHEST,
        z,
        phase: t - s.land,
        side: 0,
        stoop: 0,
      });
    }
  }
  return acts;
}
