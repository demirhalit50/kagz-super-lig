import { PITCH_LENGTH, PITCH_WIDTH, type PositionFrame, type Side } from "@kagz/shared";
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
 * Korner sahnesi (Burak, 2026-12-23): kayıtta atan topun üstünde bekliyor, ceza sahasındakiler tek
 * sırada duruyor ve top dümdüz gidiyordu. Burada atan topu köşe yayına koyar, geri açılır, kolunu
 * kaldırır, açılı koşup kavisli vurur. İçeride hücumcular ikişer ikişer tutulur, vuruşla birlikte
 * ön direğe, arka direğe ve penaltı noktasına koşar. Koşular kayıttaki yerlerde biter: vuruşun ve
 * varışın saati, topun gittiği yer ve sonrası motorundur. Desimetre, maç saniyesi.
 */
export interface CornerPiece {
  from: number;
  kick: number;
  x: number;
  y: number;
  dirX: number;
  dirY: number;
  who: { side: Side; slot: number };
  corner?: CornerScene;
}
interface Runner {
  side: Side;
  slot: number;
  /** Vuruştan önce beklediği yer, koşuya çıktığı an. */
  x: number;
  y: number;
  go: number;
  /** Kayıttaki yerine vardığı an. */
  end: number;
  /** Tuttuğu ya da onu tutan oyuncu. */
  rival?: { side: Side; slot: number };
  /** Markajcı: hücumcunun hareketini bir an geriden izler. */
  marks: boolean;
  /** İtişme salınımının evresi. */
  beat: number;
}
export interface CornerScene {
  who: { side: Side; slot: number };
  from: number;
  /** Atanın topun başına vardığı an. */
  set: number;
  /** Topu bıraktığı, geri açılmayı bitirdiği ve koşuya başladığı an. */
  placed: number;
  back: number;
  run: number;
  kick: number;
  /** Topun ilk dokunana vardığı an ve yeri; dokunan (kaleci, hücumcu, savunmacı ya da kimse). */
  land: number;
  x: number;
  y: number;
  target: { x: number; y: number };
  first: { side: Side; slot: number } | null;
  /** Vuruş yönü (birim), koşunun geldiği yön (toptan geriye) ve vuran ayak (+1 sol). */
  dx: number;
  dy: number;
  ax: number;
  ay: number;
  foot: number;
  /** Kavisin tepedeki sapması (dm; + vuranın sağı). Kısa kornerde sıfır, top yerden. */
  bend: number;
  short: boolean;
  runners: Runner[];
  leapers: { side: Side; slot: number }[];
  /** İçeridekilerin yerini aldığı an. */
  settled: number;
}

/** Topun köşe bayrağından iki eksendeki uzaklığı: çeyrek dairenin (1 m) içi. */
const SPOT = 5.5;
/** Koşunun boyu; bayrak direğinden geçerken bırakılan açıklık açısı. */
const RUN_UP = 36;
const RUN_SECONDS = 1.7;
const FLAG_ANGLE = 1.05;
/** Bundan kısa vuruş arkadaşa kısa kornerdir. */
const SHORT = 170;
/** Ceza sahasındakiler top konmadan bu kadar önce yerlerini almaya başlar (sn). */
export const GATHER = 2.5;
const HEAD = 1.98;
const CLAIM = 2.35;

const turnBy = (x: number, y: number, a: number): [number, number] => [
  x * Math.cos(a) - y * Math.sin(a),
  x * Math.sin(a) + y * Math.cos(a),
];

export function planCorner(
  frames: PositionFrame[],
  interval: number,
  piece: CornerPiece,
  legs: Leg[],
  leg: Leg,
): CornerScene | undefined {
  const right = piece.x > PITCH_LENGTH / 2;
  const low = piece.y > PITCH_WIDTH / 2;
  const goal = right ? PITCH_LENGTH : 0;
  const flag = low ? PITCH_WIDTH : 0;
  if (Math.abs(piece.x - goal) > 45 || Math.abs(piece.y - flag) > 45) return;
  const inX = right ? -1 : 1;
  const inY = low ? -1 : 1;
  // Top taç çizgisi boyunca vurulacaksa kale çizgisinden biraz açılır: atanın arkasında yer kalır.
  const along = Math.abs(leg.b.x - goal) > 1.4 * Math.abs(leg.b.y - flag);
  const x = goal + inX * (along ? 8 : SPOT);
  const y = flag + inY * SPOT;
  // Kavis kayıtta köşeli bir yolsa top birkaç parçaya bölünmüş olabilir: ilk dokunana kadar git.
  let end = legs.indexOf(leg);
  while (
    !legs[end]!.b.who &&
    legs[end + 1] &&
    legs[end + 1]!.a.t - legs[end]!.b.t < 0.05 &&
    legs[end + 1]!.b.t - piece.kick < 3.2
  )
    end++;
  const { b } = legs[end]!;
  const land = Math.max(b.t, piece.kick + 0.4);
  const length = Math.hypot(b.x - x, b.y - y);
  const dx = (b.x - x) / length;
  const dy = (b.y - y) / length;
  const short = length < SHORT;
  const { side, slot } = piece.who;
  const other: Side = side === "home" ? "away" : "home";
  const foot = (slot + (side === "home" ? 0 : 1)) % 3 === 0 ? 1 : -1;
  // Sağ ayaklı topun solundan, sol ayaklı sağından gelir; yolu bayrak direğine değmez.
  let turn = foot * -0.75;
  const flagAngle = Math.atan2(-inY, -inX);
  for (let i = 0; i < 12; i++) {
    const [ux, uy] = turnBy(-dx, -dy, turn);
    const d = Math.atan2(uy, ux) - flagAngle;
    if (Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) >= FLAG_ANGLE) break;
    turn -= foot * 0.1;
  }
  const [ax, ay] = turnBy(-dx, -dy, turn);
  // Top kayıtta köşede beklerken atan hâlâ koşuyor olabilir: hazırlık o gelince başlar.
  let set = piece.from;
  for (let t = piece.from; t < piece.kick - 2.5; t += interval) {
    const [px, py] = spotOf(frames[Math.round(t / interval)]!, side, slot);
    if (Math.hypot(px - x, py - y) > 40) set = t + interval;
  }
  const wait = piece.kick - set;
  const settled = Math.min(piece.kick - RUN_SECONDS - 0.2, piece.from + 5);
  // Kısa beklemede ve hızlı ortada kimse yetişemeyeceği yere gönderilmez.
  const pull = (
    p: { x: number; y: number },
    x: number,
    y: number,
    go: number,
  ): [number, number] => {
    const span = Math.min(settled - piece.from + GATHER, Math.max(0.7, land - go));
    const k = Math.min(1, (span * 42) / Math.max(1, Math.hypot(x - p.x, y - p.y)));
    return [mix(p.x, x, k), mix(p.y, y, k)];
  };
  const placed = set + clamp(wait * 0.22, 0.3, 2);
  const run = piece.kick - Math.min(RUN_SECONDS, wait * 0.4);
  const back = Math.min(run - 0.1, placed + clamp(wait * 0.3, 0.3, 3.4));

  const at = frames[Math.min(frames.length - 1, Math.round(piece.kick / interval))]!;
  const then = frames[Math.min(frames.length - 1, Math.round(land / interval))]!;
  const mid = PITCH_WIDTH / 2;
  // Yakın direk topun geldiği yandadır.
  const far = low ? -1 : 1;
  const inside = (s: Side) => {
    const list: { slot: number; x: number; y: number; depth: number; gap: number }[] = [];
    for (let k = 1; k < 11; k++) {
      if (s === side && k === slot) continue;
      const [px, py] = spotOf(at, s, k);
      const [qx, qy] = spotOf(then, s, k);
      const depth = Math.abs(px - goal);
      if (depth < 230 && Math.abs(py - mid) < 220)
        list.push({ slot: k, x: px, y: py, depth, gap: Math.hypot(qx - px, qy - py) });
    }
    return list;
  };
  const runners: Omit<Runner, "end">[] = [];
  const attack = inside(side)
    .sort((a, b) => (a.y - b.y) * far)
    .slice(0, 6);
  const depth = [112, 132, 108, 138, 120, 145];
  attack.forEach((p, i) => {
    // Kaydın kendisi koşturuyorsa (yeni motor) ya da ceza yayında bekliyorsa yeri korunur.
    const own = p.gap > 26 || p.depth > 175;
    const go = piece.kick - 0.5 + 0.2 * ((i * 2) % 3);
    const [sx, sy] = own
      ? [p.x, p.y]
      : pull(p, goal + inX * depth[i]!, mid + far * (-46 + i * 27), go);
    runners.push({
      side,
      slot: p.slot,
      x: sx,
      y: sy,
      go,
      marks: false,
      beat: i * 2.1,
    });
  });
  const defend = inside(other);
  const take = (px: number, py: number) => {
    let best = -1;
    let gap = Infinity;
    defend.forEach((p, i) => {
      const d = Math.hypot(p.x - px, p.y - py);
      if (d < gap) {
        gap = d;
        best = i;
      }
    });
    return best < 0 ? undefined : defend.splice(best, 1)[0];
  };
  if (defend.length > 3 && !short) {
    // Ön direğe geçen savunmacı ve altı pasın ön köşesini tutan bir ikincisi.
    const posts: [number, number][] = [[goal + inX * 5, mid - far * 32]];
    if (defend.length > attack.length + 1) posts.push([goal + inX * 48, mid - far * 44]);
    for (const [px, py] of posts) {
      const p = take(px, py);
      if (!p) continue;
      const [sx, sy] = pull(p, px, py, land - 0.9);
      runners.push({
        side: other,
        slot: p.slot,
        x: sx,
        y: sy,
        go: land - 0.9,
        marks: false,
        beat: 1 + p.slot,
      });
    }
  }
  for (const r of runners.filter((r) => r.side === side)) {
    // Markajcı kale tarafında ve topa yakın omuzdadır.
    const px = r.x - inX * 5.4;
    const py = r.y - far * 2.6;
    const p = take(px, py);
    if (!p) break;
    r.rival = { side: other, slot: p.slot };
    const [sx, sy] = pull(p, px, py, r.go + 0.18);
    runners.push({
      side: other,
      slot: p.slot,
      x: sx,
      y: sy,
      go: r.go + 0.18,
      rival: { side, slot: r.slot },
      marks: true,
      beat: r.beat,
    });
  }
  const leapers: CornerScene["leapers"] = [];
  if (!short && b.who) {
    for (const s of [side, other] as const) {
      const near = [];
      for (let k = 1; k < 11; k++) {
        const [px, py] = spotOf(then, s, k);
        near.push({ k, gap: Math.hypot(px - b.x, py - b.y) });
      }
      near.sort((a, b) => a.gap - b.gap);
      for (const { k, gap } of near.slice(0, 2))
        if (gap < 34 || (b.who.side === s && b.who.slot === k)) leapers.push({ side: s, slot: k });
    }
  }
  // Vuruş ve uçuş köşe yayındaki topla başlar: hareketlerin temas noktası da orasıdır.
  leg.a = { ...leg.a, x, y };
  piece.x = x;
  piece.y = y;
  piece.dirX = dx;
  piece.dirY = dy;
  return {
    who: piece.who,
    from: piece.from,
    set,
    placed,
    back,
    run,
    kick: piece.kick,
    land,
    x,
    y,
    target: { x: b.x, y: b.y },
    first: b.who,
    dx,
    dy,
    ax,
    ay,
    foot,
    // İçe falso: sağ ayağın topu önce sağa açılıp sola döner. Sapma boyla artar.
    bend: short ? 0 : -foot * clamp(length * 0.085, 14, 34),
    short,
    runners: runners.map((r) => {
      // Koşu topla birlikte biter; yol uzunsa insanca hızda kalacak kadar uzar.
      const [px, py] = spotOf(then, r.side, r.slot);
      const far = Math.hypot(px - r.x, py - r.y);
      const end = Math.max(r.go + 0.7, land + (r.marks ? 0.15 : -0.05), r.go + far / 40);
      return { ...r, end: Math.min(end, land + 1.6) };
    }),
    leapers,
    settled,
  };
}

/** Bayrak direğinin çevresi atana kapalıdır (dm): yolu ya da vuruş yeri değerse yana kayar. */
const POLE = 4;
function taker(c: CornerScene, t: number): [number, number] {
  const [x, y] = takerPath(c, t);
  const px = c.x > PITCH_LENGTH / 2 ? PITCH_LENGTH : 0;
  const py = c.y > PITCH_WIDTH / 2 ? PITCH_WIDTH : 0;
  const gap = Math.hypot(x - px, y - py);
  if (gap >= POLE || gap < 0.01) return [x, y];
  return [px + ((x - px) * POLE) / gap, py + ((y - py) * POLE) / gap];
}

/** Vuranın topa göre yeri: koyar, geri geri açılır, hızlanarak gelir. */
function takerPath(c: CornerScene, t: number): [number, number] {
  // Vuruşta top vuran ayağın önündedir.
  const hitX = c.x - c.dx * 5 + c.dy * 2.2 * -c.foot;
  const hitY = c.y - c.dy * 5 - c.dx * 2.2 * -c.foot;
  if (t < c.run) {
    const d = mix(5.5, RUN_UP, smooth(c.placed, c.back, t));
    // Beklerken ağırlığını bir ayaktan öbürüne verir; koşuya başlarken yerine oturur.
    const sway = 2.2 * Math.sin(t * 1.7) * smooth(c.placed, c.back, t) * smooth(0, 0.5, c.run - t);
    return [c.x + c.ax * d - c.ay * sway, c.y + c.ay * d + c.ax * sway];
  }
  const u = clamp((t - c.run) / (c.kick - c.run));
  const k = u ** 1.45;
  // Son adımlarda koşu topun gideceği yöne kıvrılır.
  const curve = 3.2 * Math.sin(Math.PI * k) * c.foot;
  return [
    mix(c.x + c.ax * RUN_UP, hitX, k) - c.ay * curve,
    mix(c.y + c.ay * RUN_UP, hitY, k) + c.ax * curve,
  ];
}

/** İtişme: yarım adımlık kıpırtılar, arada kısa bir aldatma. İki oyuncu aynı eğriyi izler. */
function jostle(t: number, beat: number): [number, number] {
  const fake = Math.max(0, Math.sin(t * 0.83 + beat)) ** 6;
  return [
    1.5 * Math.sin(t * 1.9 + beat) + 5 * fake * Math.cos(beat * 3),
    1.8 * Math.sin(t * 1.5 + beat * 1.7) + 8 * fake * Math.sin(beat * 5 + 1),
  ];
}

export function stageCorner(c: CornerScene, f: PositionFrame, t: number, holds: readonly Hold[]) {
  const { side, slot } = c.who;
  if (t > c.from && t <= c.kick) {
    const k = smooth(c.from, c.from + 0.4, t);
    f.ball = [mix(f.ball[0], c.x, k), mix(f.ball[1], c.y, k)];
  }
  const loose = freeOf(holds, side, slot, t);
  if (loose > 0) {
    const [x, y] = taker(c, t);
    const team = f[side];
    const gap = Math.hypot(team[2 * slot]! - c.x, team[2 * slot + 1]! - c.y);
    const w =
      loose *
      smooth(c.set - 0.4, Math.min(c.set + 1.2, c.back), t) *
      (1 - smooth(c.kick, c.kick + 0.9, t)) *
      // Uzaktaysa önce kendi koşar; geri açılma bitene kadar yerine yavaşça çekilir.
      mix(1 - smooth(25, 70, gap), 1, smooth(c.back - 2.2, c.back, t));
    team[2 * slot] = mix(team[2 * slot]!, x, w);
    team[2 * slot + 1] = mix(team[2 * slot + 1]!, y, w);
  }
  for (const r of c.runners) {
    const w =
      freeOf(holds, r.side, r.slot, t) *
      smooth(c.from - GATHER, c.settled, t) *
      (1 - smooth(r.go, r.end, t));
    if (w <= 0) continue;
    const [jx, jy] = jostle(t - (r.marks ? 0.22 : 0), r.beat);
    const team = f[r.side];
    team[2 * r.slot] = mix(team[2 * r.slot]!, r.x + jx, w);
    team[2 * r.slot + 1] = mix(team[2 * r.slot + 1]!, r.y + jy, w);
  }
  // Rakip kornerde topa 9,15 m'den yaklaşamaz; arkadaşı da vuranın yoluna girmez.
  const push = smooth(c.from, c.from + 2.2, t) * (1 - smooth(c.kick, c.kick + 0.9, t));
  for (const s of ["home", "away"] as const)
    for (let k = 1; k < 11; k++) {
      if (s === side && k === slot) continue;
      const team = f[s];
      const dx = team[2 * k]! - c.x;
      const dy = team[2 * k + 1]! - c.y;
      const gap = Math.max(1, Math.hypot(dx, dy));
      const need = s === side ? 45 : 95;
      if (gap >= need) continue;
      const w = push * freeOf(holds, s, k, t);
      team[2 * k] = clamp(team[2 * k]! + (dx / gap) * (need - gap) * w, 1, PITCH_LENGTH - 1);
      team[2 * k + 1] = clamp(team[2 * k + 1]! + (dy / gap) * (need - gap) * w, 1, PITCH_WIDTH - 1);
    }
}

/** Topun uçuştaki yeri (dm) ve açıklığı (m). Sapma uçlarda sıfırdır; tepe ilk yarıdadır. */
export function cornerFlight(c: CornerScene, t: number, land = c.land) {
  const u = clamp((t - c.kick) / (land - c.kick));
  const s = u * (1 + 0.16 * (1 - u));
  const side = c.bend * 4 * u * (1 - u) * (1.25 - 0.5 * u);
  const keeper = c.first?.slot === 0;
  const end = c.short ? 0 : c.first ? (keeper ? CLAIM : HEAD) - 0.11 : 0.1;
  return {
    x: mix(c.x, c.target.x, s) - c.dy * side,
    y: mix(c.y, c.target.y, s) + c.dx * side,
    height: c.short ? 0.12 * Math.sin(Math.PI * u) : arc(0, end, land - c.kick, u),
    u,
  };
}

/** Atan topu eğilip iki eliyle alır, yaya oturtur (m, yerden açıklık). */
const handHeight = (c: CornerScene, t: number) => {
  const u = clamp((t - mix(c.set, c.placed, 0.3)) / (0.5 * (c.placed - c.set)));
  return 0.22 * Math.sin(Math.PI * u) ** 2;
};

export function cornerBall(
  c: CornerScene,
  f: PositionFrame,
  t: number,
  swapped: boolean,
  met?: number,
): SetBall | undefined {
  if (t <= c.kick) {
    const [x, z] = world(c.x, c.y, swapped);
    return { x, z, height: handHeight(c, t), weight: smooth(c.set - 0.2, c.set + 0.2, t), lift: 1 };
  }
  // Kafa vuruşunun kendi planı varsa top onun saatinde ve yerinde buluşur.
  const planned = met !== undefined && met > c.kick + 0.4 && met <= c.land + 1;
  const land = planned ? met : c.land;
  const p = cornerFlight(c, t, land);
  const [x, z] = world(p.x, p.y, swapped);
  if (t < land) {
    const w = 1 - smooth(0.7, 1, p.u);
    return { x, z, height: p.height, weight: w, lift: planned || c.short ? w : 1 };
  }
  if (planned || c.short || !c.first) return;
  const age = t - land;
  if (c.first.slot === 0) {
    // Kaleci topu tepede yakalar, göğsüne çeker.
    const [px, py] = spotOf(f, c.first.side, 0);
    const out = c.x > PITCH_LENGTH / 2 ? -1 : 1;
    const [kx, kz] = world(px + out * 3.2, py, swapped);
    const w = 1 - smooth(1, 1.5, age);
    return {
      x: kx,
      z: kz,
      height: mix(CLAIM - 0.11, 1.05, smooth(0.12, 0.55, age)),
      weight: w,
      lift: w,
    };
  }
  const height = Math.max(0, HEAD - 0.11 + 0.4 * age - 4.905 * age * age);
  return { x, z, height, weight: 0, lift: 1 - smooth(0.62, 0.8, age) };
}

export function cornerActs(
  c: CornerScene,
  f: PositionFrame,
  t: number,
  swapped: boolean,
): Map<number, SetAct> {
  const acts = new Map<number, SetAct>();
  const [bx, bz] = world(c.x, c.y, swapped);
  const at = (side: Side, slot: number) => world(...spotOf(f, side, slot), swapped);
  const plain = { phase: 0, side: 0, stoop: 0 };
  const [px, pz] = at(c.who.side, c.who.slot);
  const near = Math.hypot(px - bx, pz - bz) < 5.5;
  if (near && t < c.run + 0.1) {
    const ball = Math.atan2(bx - px, bz - pz);
    const put =
      smooth(c.set - 0.1, c.set + 0.25, t) * (1 - smooth(c.placed - 0.2, c.placed + 0.25, t));
    // Açıldıktan sonra kolunu kaldırıp içeriye işaret verir, koşmadan indirir.
    const call = smooth(c.back - 0.5, c.back + 0.1, t) * (1 - smooth(c.run - 0.5, c.run - 0.05, t));
    const placing = put > 0;
    acts.set(actKey(c.who.side, c.who.slot), {
      ...plain,
      kind: placing ? "place" : c.run - c.back > 0.9 && call > 0 ? "call" : "wait",
      weight: placing ? put : call,
      yaw: ball,
      turn: smooth(c.from - 0.1, c.from + 0.3, t) * (1 - smooth(c.run - 0.25, c.run + 0.1, t)),
      x: bx,
      y: 0.11 + handHeight(c, t),
      z: bz,
      stoop:
        smooth(c.set, mix(c.set, c.placed, 0.3), t) *
        (1 - smooth(mix(c.set, c.placed, 0.8), c.placed + 0.25, t)),
      side: c.foot,
      back: true,
    });
  }
  for (const r of c.runners) {
    if (!r.rival) continue;
    const [x, z] = at(r.side, r.slot);
    const [rx, rz] = at(r.rival.side, r.rival.slot);
    const gap = Math.hypot(rx - x, rz - z);
    const w =
      smooth(c.settled - 0.8, c.settled, t) *
      (1 - smooth(r.go + 0.35, r.go + 0.8, t)) *
      (1 - smooth(0.95, 1.35, gap));
    if (w <= 0.01) continue;
    const ball = Math.atan2(bx - x, bz - z);
    const rival = Math.atan2(rx - x, rz - z);
    // Markajcı yan durur: hem topu hem adamını görür. Hücumcu topa bakar.
    const yaw = Math.atan2(
      Math.sin(ball) + (r.marks ? 0.9 : 0.2) * Math.sin(rival),
      Math.cos(ball) + (r.marks ? 0.9 : 0.2) * Math.cos(rival),
    );
    const side = Math.sign(Math.sin(rival - yaw)) || 1;
    acts.set(actKey(r.side, r.slot), {
      ...plain,
      kind: "mark",
      weight: w,
      yaw,
      turn: w * (1 - smooth(r.go, r.go + 0.35, t)),
      x: rx,
      y: r.marks ? 1.16 : 1.02,
      z: rz,
      side,
      phase: Math.sin(t * 1.9 + r.beat),
      defending: r.marks,
    });
  }
  if (!c.short && c.first) {
    const phase = t - c.land;
    const [x, z] = world(c.target.x, c.target.y, swapped);
    if (c.first.slot === 0) {
      const w = smooth(-0.6, -0.2, phase) * (1 - smooth(0.9, 1.4, phase));
      const p = w > 0 ? cornerBall(c, f, t, swapped) : undefined;
      if (p) {
        const [kx] = at(c.first.side, 0);
        acts.set(actKey(c.first.side, 0), {
          ...plain,
          kind: "claim",
          weight: w,
          yaw:
            phase < 0
              ? Math.atan2(p.x - kx, p.z - at(c.first.side, 0)[1])
              : kx > 0
                ? -Math.PI / 2
                : Math.PI / 2,
          turn: w * smooth(-0.1, 0.4, phase),
          x: phase < 0 ? x : p.x,
          y: phase < 0 ? CLAIM : p.height + 0.11,
          z: phase < 0 ? z : p.z,
          phase,
        });
      }
    }
    for (const [i, l] of c.leapers.entries()) {
      if (l.slot === 0) continue;
      const winner = c.first.side === l.side && c.first.slot === l.slot;
      const age = phase - (winner ? 0 : 0.05 * (i + 1));
      const w = smooth(-0.53, -0.29, age) * (1 - smooth(0.36, 0.7, age));
      if (w <= 0) continue;
      const [lx, lz] = at(l.side, l.slot);
      acts.set(actKey(l.side, l.slot), {
        ...plain,
        kind: "leap",
        weight: w,
        yaw: Math.atan2(bx - lx, bz - lz),
        turn: w,
        x: winner ? x : lx + 0.3 * Math.sin(Math.atan2(bx - lx, bz - lz)),
        y: HEAD - 0.11,
        z: winner ? z : lz + 0.3 * Math.cos(Math.atan2(bx - lx, bz - lz)),
        phase: age,
        side: i % 2 ? 1 : -1,
        defending: l.side !== c.who.side,
      });
    }
  }
  return acts;
}
