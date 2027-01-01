import {
  PITCH_LENGTH,
  PITCH_WIDTH,
  type MatchEvent,
  type MatchLineups,
  type PositionFrame,
  type Side,
} from "@kagz/shared";
import { interpolateFrame, lineupsAt } from "../match/replay";
import { keeperStep } from "./keeper-angle";
import type { Leg, Lunge } from "./play-track";
import { canSpill, planSpill, spillChance, type Spill } from "./spill";

/**
 * Faul ve şut sahneleri (Burak, 2026-12-22): kayıtta faulü yapan, düdük anında rakibinden
 * metrelerce uzakta olabiliyor; gol olan şut kalecinin içinden geçiyor, kurtarılan şut hep üstüne
 * gidiyordu. Burada yalnızca görüntüdeki yerler düzeltilir: olaylar, skor ve kayıt değişmez.
 * Ölçüler desimetre, saatler maç saniyesi.
 */

/** Temas düdükten bu kadar önce olur. */
export const FOUL_LEAD = 0.3;
/** Faulde iki oyuncunun arası. */
const FOUL_GAP = 8.5;
/** Faulü yapan rakibine yetişirken en çok bu hızla koşar (dm/sn) ve en erken bu kadar önce başlar. */
const SPRINT = 76;
const EARLIEST = 13;
/** Faule uğrayanın yerde kaldığı ve oyuna karıştığı süre (sn). */
const DOWN = 5;
const BACK_UP = 3.5;
/** Faulden hemen kavga çıktıysa düşen yine bu kadar yerde kalır, sonra kalkıp karışır (sn). */
const BRAWL_DOWN = 4.2;
/** Kale direklerinin iç yüzü (kale ortasından) ve topun direkten payı. */
const POST = 36.6;
const INSIDE = 33;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const smooth = (a: number, b: number, v: number) => {
  const u = clamp((v - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};

interface Spot {
  side: Side;
  slot: number;
}
/** Oyuncunun bir süre belirli bir yerde tutulması; önce oraya yaklaşır, sonra oyuna karışır. */
export interface Hold extends Spot {
  /** Yaklaşmanın başı, yerinde durduğu aralık ve kayıttaki yoluna döndüğü an. */
  start: number;
  from: number;
  until: number;
  end: number;
  x: number;
  y: number;
  /** Yaklaşırken kayıttaki koşusuna eklenen yol. */
  dx: number;
  dy: number;
  /** Düşerken koştuğu yönde biraz kayar. */
  slideX: number;
  slideY: number;
  /** Kaleci: şut yoldayken yan adımlarla gittiği süre (sn). */
  glide?: number;
}
export interface FoulScene {
  /** Temas anı ve yeri. */
  t: number;
  x: number;
  y: number;
  fouler: Spot;
  victim: Spot;
  card?: "yellow" | "red";
  /** Oyunun yeniden başladığı an. */
  resume: number;
}

const place = (f: PositionFrame, p: Spot): [number, number] => [
  f[p.side][2 * p.slot]!,
  f[p.side][2 * p.slot + 1]!,
];

/** Kurtarış: topun eldivene vardığı an ve kayıttaki yerinden yana sapması. */
export interface Grip {
  seq: number;
  /** Kurtarılan uçuş: top o sırada zaten düzeltilmiş yerindedir. */
  leg: Leg;
  t: number;
  /** Topun kayıttaki yerine döndüğü an. */
  until: number;
  dx: number;
  dy: number;
  /** Top kalecide kaldı: yerden kalkarken topu ayağının önüne getirir. */
  held: boolean;
}
/** Kalecinin topu tutup ayağa kalktığı süre (sn). */
const GRIP_SECONDS = 1.05;
/** Topu tuttuktan sonra en az bu kadar bekleyip oyuna sokar (uçuş süresi yettiğince). */
const STEADY = 2.2;

/** Fauller: yapan rakibine yetişir, uğrayan olduğu yerde düşer ve bir süre kalkmaz. */
export function foulScenes(
  frames: PositionFrame[],
  interval: number,
  events: readonly MatchEvent[],
  lineups: MatchLineups | null,
) {
  const holds: Hold[] = [];
  const fouls: FoulScene[] = [];
  const end = (frames.length - 1) * interval;
  const at = (t: number) => interpolateFrame(frames, clamp(t, 0, end), interval)!;
  events.forEach((e, i) => {
    if (e.type !== "foul" || !e.side || !lineups || e.t > end) return;
    const now = lineupsAt(lineups, events as MatchEvent[], i);
    const other: Side = e.side === "home" ? "away" : "home";
    const a = now?.[e.side].find((p) => p.playerId === e.playerId)?.slot;
    const b = now?.[other].find((p) => p.playerId === e.targetPlayerId)?.slot;
    if (a === undefined || b === undefined) return;
    const fouler = { side: e.side, slot: a };
    const victim = { side: other, slot: b };
    const t = Math.max(0, e.t - FOUL_LEAD);
    const hit = at(t);
    const [x, y] = place(hit, victim);
    const [px, py] = place(hit, fouler);
    const [bx, by] = place(at(t - 1.2), fouler);
    const [vx, vy] = place(at(t - 0.5), victim);
    const runX = (x - vx) * 2;
    const runY = (y - vy) * 2;
    const run = Math.hypot(runX, runY);
    // Geldiği yönden girer; zaten iç içeyse rakibinin önünden.
    let ux = x - bx;
    let uy = y - by;
    if (Math.hypot(ux, uy) < 12) {
      ux = run > 8 ? -runX : other === "home" ? -1 : 1;
      uy = run > 8 ? -runY : 0;
    }
    const n = Math.hypot(ux, uy);
    ux /= n;
    uy /= n;
    const cx = clamp(x - ux * FOUL_GAP, 2, PITCH_LENGTH - 2);
    const cy = clamp(y - uy * FOUL_GAP, 2, PITCH_WIDTH - 2);
    const dx = cx - px;
    const dy = cy - py;
    // Aradaki yolu koşarak kapatır: depar hızını aşmayan en kısa yaklaşma.
    let reach = 0.8;
    for (; reach < EARLIEST; reach += 0.4) {
      let top = 0;
      let last = place(at(t - reach), fouler);
      for (let u = 0.2; u <= reach + 1e-6; u += 0.2) {
        const w = smooth(0, reach, u);
        const p = place(at(t - reach + u), fouler);
        const q: [number, number] = [p[0] + w * dx, p[1] + w * dy];
        top = Math.max(top, Math.hypot(q[0] - last[0], q[1] - last[1]) * 5);
        last = q;
      }
      if (top <= SPRINT) break;
    }
    // Sonraki faulün koşusu santra dizilişini bozmamalı.
    for (let j = i - 1; j >= 0 && events[j]!.t > t - reach; j--) {
      if (events[j]!.type === "kickoff" && events[j]!.t < t) {
        reach = Math.max(0.1, t - events[j]!.t);
        break;
      }
    }
    // Oyun hemen başlıyorsa sahne kısalır.
    const next = events
      .slice(i + 1, i + 12)
      .find((v) => v.type === "freeKick" || v.type === "penalty" || v.type === "brawl");
    const room = next ? clamp((next.t - t - 1.5) / (DOWN + BACK_UP), 0.15, 1) : 1;
    const hurt = events.slice(i + 1, i + 6).some((v) => v.type === "injury" && v.t - e.t < 2);
    // Kavga faulle aynı anda başlar: `room` düşeni yarım saniyede bırakıyor, oyuncu düşme
    // hareketi sürerken yattığı yerden kavga halkasına kayıyordu.
    const brawl = next?.type === "brawl";
    const down = brawl ? BRAWL_DOWN : (hurt ? DOWN * 1.8 : DOWN) * room;
    const slide = clamp(run * 0.22, 3, 12) / Math.max(1, run);
    holds.push({
      ...fouler,
      start: t - reach,
      from: t,
      until: t + 1.9 * room,
      end: t + 6 * room,
      x: cx,
      y: cy,
      dx,
      dy,
      slideX: ux * 3,
      slideY: uy * 3,
    });
    holds.push({
      ...victim,
      start: t - 0.6,
      from: t,
      until: t + down,
      end: t + down + BACK_UP * (brawl ? 1 : room),
      x,
      y,
      dx: 0,
      dy: 0,
      slideX: runX * slide,
      slideY: runY * slide,
    });
    const booked = events
      .slice(i + 1, i + 5)
      .find((v) => (v.type === "yellowCard" || v.type === "redCard") && v.t - e.t < 1);
    fouls.push({
      t,
      x,
      y,
      fouler,
      victim,
      resume: next?.t ?? t + 16,
      ...(booked
        ? { card: booked.type === "redCard" ? ("red" as const) : ("yellow" as const) }
        : {}),
    });
  });
  return { holds, fouls };
}

/** Seken topun sahnesini bozacak olaylar. */
const BREAKS = new Set(["corner", "shot", "goal", "foul", "halfTime", "fullTime", "substitution"]);

/**
 * Şutlar: gol olan top kalecinin yanından geçer; uçulan kurtarışta top gerçekten yana gider,
 * kaleci şut çıkınca yerini korur ve oradan uzanır. Uçuşların (`legs`) uçları yerinde düzeltilir.
 */
export function shotScenes(
  frames: PositionFrame[],
  interval: number,
  events: readonly MatchEvent[],
  legs: Leg[],
  lunges: readonly Lunge[] = [],
  /** Kalecinin açıya göre durmasının o anki ağırlığı; duran topta 0. */
  angle: (t: number) => number = () => 1,
): { holds: Hold[]; grips: Grip[]; spills: Spill[]; bare: number[] } {
  /** Sahnesi kurulamayan kurtarış ve goller: kaleci orada kayıttaki yerindedir. */
  const bare: number[] = [];
  const spills: Spill[] = [];
  const holds: Hold[] = [];
  const grips: Grip[] = [];
  let index = 0;
  events.forEach((shot, i) => {
    const result = events[i + 1];
    if (shot.type !== "shot" || !shot.side || !result) return;
    if (result.type === "miss" || result.type === "block") {
      const hold = watchShot(frames, interval, shot, legs, angle);
      if (hold) holds.push(hold);
      return;
    }
    if (result.type !== "save" && result.type !== "goal") return;
    while (index < legs.length && legs[index]!.b.t < shot.t - 0.6) index++;
    const right = shot.side === "home";
    const line = right ? PITCH_LENGTH : 0;
    const side: Side = right ? "away" : "home";
    // Vuruştan sonra kaleye doğru giden ilk hızlı uçuş.
    let k = index;
    for (; k < legs.length && legs[k]!.a.t <= result.t + 2.5; k++) {
      const { a, b, fetch } = legs[k]!;
      if (fetch || a.t < shot.t - 0.6) continue;
      const toward = right ? b.x - a.x : a.x - b.x;
      if (toward > 20 && Math.abs(line - b.x) < 75) break;
    }
    const leg = legs[k];
    if (!leg || leg.a.t > result.t + 2.5) {
      bare.push(result.t);
      return;
    }
    const { a, b } = leg;
    const end = (frames.length - 1) * interval;
    const start = interpolateFrame(frames, Math.min(end, a.t + 0.05), interval)!;
    const mid = PITCH_WIDTH / 2;
    const seconds = Math.max(0.15, leg.travel);
    // Vuruş anında açının ortasındadır; uzun süren şutta uzanmadan önce yan adımlarla yaklaşır.
    const ease = angle(a.t);
    const [sx, sy] = keeperStep({ ...start, ball: [a.x, a.y] }, side);
    const dx = ease * sx;
    const dy = ease * sy;
    const setY = start[side][1]! + dy;
    const glide = result.type === "save" && ease > 0.5 ? clamp(seconds - 0.85, 0, 1) : 0;
    const drift = glide > 0.25 ? clamp((b.y - setY) * 0.55, -13 * glide, 13 * glide) : 0;
    // Direğe kadar yürümez: son uzanışa yer kalır.
    const kx = start[side][0]! + dx;
    const ky = drift
      ? clamp(setY + drift, Math.min(setY, mid - 17), Math.max(setY, mid + 17))
      : setY;
    // Aynı şut her izleyişte aynı köşeye gider.
    const roll = ((shot.seq * 7919) % 101) / 100;
    const through = b.x - a.x;
    const s = clamp((kx - a.x) / (Math.abs(through) < 1 ? 1 : through), 0, 1);
    const lateral = a.y + (b.y - a.y) * s - ky;
    const { x: rx, y: ry } = b;
    let x = rx;
    let y = ry;
    let loose = false;
    let spill: Spill | undefined;
    if (result.type === "goal") {
      if (Math.abs(b.x - line) > 60) {
        bare.push(result.t);
        return;
      }
      const need = seconds > 0.3 ? 11 + 5 * roll : 8.5;
      if (Math.abs(lateral) < need) {
        // Topun kaleciyi geçeceği yan: kayıttaki yan, orada yer yoksa öteki.
        const aim = (sign: number) => a.y + (ky + sign * need - a.y) / Math.max(0.35, s);
        const first = Math.abs(lateral) > 2 ? Math.sign(lateral) : ky > mid ? -1 : 1;
        const options = [aim(first), aim(-first)];
        const fits = options.find((v) => Math.abs(v - mid) <= INSIDE);
        y = clamp(fits ?? options[0]!, mid - INSIDE, mid + INSIDE);
      }
    } else {
      const xg = shot.xg ?? 0.2;
      // Tutulamayacak kadar sert şut: top savunmacının önüne seker.
      const speed = Math.hypot(b.x - a.x, b.y - a.y) / seconds;
      loose =
        ((shot.seq * 6271) % 97) / 97 < spillChance(speed) &&
        !events.some((e, n) => n > i + 1 && e.t < result.t + 6 && BREAKS.has(e.type)) &&
        canSpill(leg, legs[k + 1], { side, slot: 0 }, a.t + leg.travel);
      const place = (parried: boolean) => {
        x = rx;
        y = ry;
        // Kolay şut kucağa, yakın şut gövdeye, ötekiler uzanılacak yana gider.
        const reach = parried
          ? 13 + 8 * roll
          : xg < 0.1
            ? 1 + 4 * roll
            : xg >= 0.35
              ? 2 + 4 * roll
              : 9 + 6 * roll;
        // Top kalecinin durduğu hizada, kollarının önünde karşılanır.
        if (Math.abs(kx - rx) < 45) x = kx + (right ? -4 : 4);
        const most = 6 + 42 * Math.max(0, seconds - 0.16);
        const want = Math.min(reach, most);
        // Uzanamayacağı kadar uzağa giden topu da kaleci yetişmiş sayılır: erişimine çekilir.
        const far = Math.max(want, Math.min(21, most));
        if (Math.abs(lateral) < want || Math.abs(lateral) > far) {
          // Çelinen top kornere hangi yandan çıkıyorsa kaleci oraya uzanır.
          const after = legs[k + 1];
          const exit = parried && !loose && after ? after.b.y - ry : 0;
          const turn =
            Math.abs(exit) > 8
              ? Math.sign(exit)
              : Math.abs(lateral) > 3
                ? Math.sign(lateral)
                : ky > mid
                  ? -1
                  : 1;
          y = clamp(ky + turn * (Math.abs(lateral) < want ? want : far), mid - POST, mid + POST);
        }
        // Çok çapraz kurtarışlarda eldiven düzleminden geçerken de erişim içinde kal.
        const plane = kx + (right ? -5 : 5);
        const u = (plane - a.x) / (x - a.x);
        if (u > 0 && u < 1 && Math.abs(a.y + (y - a.y) * u - ky) > far) {
          x = plane;
          y = clamp(y, ky - far, ky + far);
        }
      };
      const known = events[i + 2]?.type === "corner" || events[i + 2]?.type === "shot";
      place(loose || known);
      const after = legs[k + 1];
      if (loose && after) {
        const keeper = { side, slot: 0 };
        const at: [number, number] = [x, y];
        const hit = a.t + leg.travel;
        spill = planSpill(
          frames,
          interval,
          shot.seq,
          keeper,
          hit,
          at,
          after.b,
          lunges,
          roll,
          Math.sign(y - ky),
        );
      }
      if (loose && !spill) {
        // Yetişecek savunmacı yoksa kaleci topu tutar.
        loose = false;
        place(known);
      }
    }
    if (Math.hypot(x - rx, y - ry) > 0.5) {
      const bound = result.type === "goal" || (legs[k + 1]?.a.t ?? Infinity) - b.t < 0.3;
      if (bound && !loose) shift(legs, k, x - rx, y - ry, result.type === "goal");
      else leg.b = { ...b, x, y };
    }
    const reached = a.t + leg.travel;
    const rest = result.type === "goal" ? 1.7 : 1.15;
    if (result.type === "save") {
      const next = legs[k + 1];
      if (spill && next) {
        // Uçuş eldivende başlar, savunmacının topu karşıladığı yerde biter.
        const [mx, my] = spill.meet;
        if (spill.clear) {
          next.a = { t: spill.clear, x: mx, y: my, who: spill.receiver };
          next.travel = next.b.t - spill.clear;
        } else {
          next.a = { t: reached, x, y, who: null };
          next.b = { t: spill.met, x: mx, y: my, who: next.b.who };
          next.travel = spill.met - reached;
          next.loft = undefined;
        }
        spills.push(spill);
      } else if (next && next.a.t - b.t >= 0.3) {
        // Topu tutan kaleci önce kalkıp bakar: çıkış biraz gecikir, pas aynı anda varır.
        const wait = clamp(reached + STEADY - next.a.t, 0, next.travel * 0.4);
        next.a = { ...next.a, t: next.a.t + wait };
        next.travel -= wait;
      }
      grips.push({
        seq: shot.seq,
        leg,
        t: reached,
        until: Math.min(reached + GRIP_SECONDS, next ? next.a.t : Infinity),
        dx: x - rx,
        dy: y - ry,
        held: !spill && (!next || next.a.t - b.t >= 0.3),
      });
    }
    holds.push({
      side,
      slot: 0,
      start: a.t - SET_EARLY,
      from: a.t - SET,
      until: reached + rest,
      end: reached + rest + 1.6,
      x: kx,
      y: setY,
      dx,
      dy,
      slideX: 0,
      slideY: ky - setY,
      glide: glide || undefined,
    });
  });
  return { holds, grips, spills, bare };
}

/**
 * Gol olan top kalecinin içinden geçmesin: bütün sahneler yerleştikten sonra geçiş ölçülür, çok
 * yakınsa kaleci o yana doğru değil, öteki yana biraz açılmış durur.
 */
export function clearGoals(
  holds: readonly Hold[],
  events: readonly MatchEvent[],
  at: (t: number) => PositionFrame,
) {
  for (const h of holds) {
    if (h.slot || h.glide) continue;
    if (
      !events.some((e) => e.type === "goal" && e.side !== h.side && e.t > h.from && e.t < h.until)
    )
      continue;
    const right = h.side === "away";
    for (let t = h.from + SET; t < h.until; t += 0.02) {
      const f = at(t);
      const x = f[h.side][0]! + (right ? -5 : 5);
      if (right ? f.ball[0] < x : f.ball[0] > x) continue;
      const gap = f.ball[1] - f[h.side][1]!;
      const lack = 9 - Math.abs(gap);
      if (lack > 0) {
        const move = -(Math.sign(gap) || 1) * lack;
        h.y += move;
        h.dy += move;
      }
      break;
    }
  }
}

/** Kaleci vuruştan önce bu kadar erken yerine geçmeye başlar ve bu kadar önce durup yüklenir (sn). */
const SET_EARLY = 1.3;
const SET = 0.25;

/** Auta giden ya da bloklanan şutta kaleci yerini alır, topun gittiği yana kayar ve onu izler. */
function watchShot(
  frames: PositionFrame[],
  interval: number,
  shot: MatchEvent,
  legs: readonly Leg[],
  angle: (t: number) => number,
): Hold | undefined {
  const right = shot.side === "home";
  const side: Side = right ? "away" : "home";
  const leg = legs.find(
    ({ a, b, fetch }) =>
      !fetch && a.t >= shot.t - 0.6 && a.t < shot.t + 1.5 && (right ? b.x - a.x : a.x - b.x) > 20,
  );
  if (!leg) return;
  const { a, b } = leg;
  const ease = angle(a.t);
  const f = interpolateFrame(frames, Math.min((frames.length - 1) * interval, a.t), interval)!;
  const distance = Math.hypot((right ? PITCH_LENGTH : 0) - a.x, a.y - PITCH_WIDTH / 2);
  if (ease < 0.9 || distance > 380) return;
  const [dx, dy] = keeperStep({ ...f, ball: [a.x, a.y] }, side);
  const y = f[side][1]! + dy;
  const glide = clamp(leg.travel - 0.3, 0.4, 1.2);
  const reached = a.t + leg.travel;
  return {
    side,
    slot: 0,
    start: a.t - SET_EARLY,
    from: a.t - SET,
    until: reached + 1.2,
    end: reached + 2.9,
    x: f[side][0]! + dx,
    y,
    dx,
    dy,
    slideX: 0,
    slideY: clamp(y + clamp(0.5 * (b.y - y), -15 * glide, 15 * glide), 307, 373) - y,
    glide,
  };
}

/** Büyük fırsatı kaçıran oyuncu birkaç saniye olduğu yerde kalır (elleri başında, intent.ts). */
export function regretScenes(
  frames: PositionFrame[],
  interval: number,
  events: readonly MatchEvent[],
  lineups: MatchLineups | null,
): Hold[] {
  const holds: Hold[] = [];
  const end = (frames.length - 1) * interval;
  events.forEach((e, i) => {
    const result = events[i + 1];
    if (e.type !== "shot" || !e.side || (e.xg ?? 0) < 0.12 || !result) return;
    const next = events[i + 2];
    const corner = result.type === "save" && next?.type === "corner";
    if (result.type !== "miss" && !corner) return;
    // Topla ilk iş onda değilse ve oyun gerçekten durduysa.
    const resume = events.slice(i + 2).find((v) => v.t > result.t + 1);
    if (resume && resume.t - result.t < 9) return;
    const slot = lineupsAt(lineups, events as MatchEvent[], i)?.[e.side].find(
      (p) => p.playerId === e.playerId,
    )?.slot;
    if (!slot || result.t + 10 > end) return;
    const from = result.t + 1.3;
    const f = interpolateFrame(frames, from, interval)!;
    const x = f[e.side][2 * slot]!;
    const y = f[e.side][2 * slot + 1]!;
    holds.push({
      side: e.side,
      slot,
      start: result.t + 0.6,
      from,
      until: result.t + 6.2,
      end: result.t + 10,
      x,
      y,
      dx: 0,
      dy: 0,
      slideX: 0,
      slideY: 0,
    });
  });
  return holds;
}

/** Uçuşun varışını kaydırır; ağlarda bekleyen ya da eldivenden seken top da oradan sürer. */
function shift(legs: Leg[], k: number, dx: number, dy: number, net: boolean) {
  const leg = legs[k]!;
  const { x, y } = leg.b;
  leg.b = { ...leg.b, x: x + dx, y: y + dy };
  for (let n = k + 1; n < legs.length && n < k + 6; n++) {
    const next = legs[n]!;
    if (Math.hypot(next.a.x - x, next.a.y - y) > 4) break;
    next.a = { ...next.a, x: next.a.x + dx, y: next.a.y + dy };
    if (!net || Math.hypot(next.b.x - x, next.b.y - y) > 4) break;
    next.b = { ...next.b, x: next.b.x + dx, y: next.b.y + dy };
  }
}

/** Oyuncuları sahnedeki yerlerine koyar (`f` kopyadır, yerinde değişir; `raw` kayıttaki an). */
export function applyHolds(
  holds: readonly Hold[],
  f: PositionFrame,
  t: number,
  raw: PositionFrame,
) {
  for (const h of holds) {
    if (t <= h.start || t >= h.end) continue;
    const team = f[h.side];
    const j = h.slot * 2;
    const x = team[j]!;
    const y = team[j + 1]!;
    if (t < h.from) {
      const w = smooth(h.start, h.from, t);
      // Bekleme kıpırtısı yaklaşırken söner: sahneye sıçramadan girilir.
      team[j] = x + w * (raw[h.side][j]! - x + h.dx);
      team[j + 1] = y + w * (raw[h.side][j + 1]! - y + h.dy);
      continue;
    }
    const w = 1 - smooth(h.until, h.end, t);
    const slide = h.glide
      ? smooth(h.from + 0.16, h.from + 0.16 + h.glide, t)
      : 1 - (1 - clamp((t - h.from) / 0.9, 0, 1)) ** 2;
    team[j] = x + w * (h.x + slide * h.slideX - x);
    team[j + 1] = y + w * (h.y + slide * h.slideY - y);
  }
}
