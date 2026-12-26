import { PITCH_LENGTH, PITCH_WIDTH, type PositionFrame, type Side } from "@kagz/shared";
import { interpolateFrame } from "../match/replay";
import type { Leg, Lunge } from "./play-track";

/**
 * Kaleciden seken top ve kademe (Burak, 2026-12-26). Kayıtta kurtarılan top kalede kalır ve kaleci
 * onu yarım saniye sonra oyuna sokar. Sert şutta görüntü başkadır: kaleci topu tutamaz, top önüne
 * seker. Pas yakına gidiyorsa alacak savunmacı topa koşup alır; uzağa gidiyorsa en yakın savunmacı
 * topa yetişip aynı yere uzaklaştırır. Arkadaşları kademeye girer, en yakın rakip de topa gelir ama
 * geç kalır. Kaleciden sonra topu kimin, ne zaman ve nerede aldığı kayıttakiyle aynıdır: olaylar ve
 * skor değişmez. Ölçüler desimetre, saatler maç saniyesi; yer yalnızca `t`den hesaplanır.
 */
interface Who {
  side: Side;
  slot: number;
}
type Point = readonly [number, number];

/** Topa ya da boşluğa koşan oyuncu: `peak` anında kayıttaki yerinden `dx, dy` kadar ayrıdır. */
interface Runner {
  who: Who;
  start: number;
  peak: number;
  end: number;
  dx: number;
  dy: number;
}
export interface Spill {
  /** Kurtarılan şutun sırası. */
  seq: number;
  keeper: Who;
  /** Topun eldivenden çıktığı, savunmacının aldığı ve kayıttaki yerine vardığı an. */
  hit: number;
  met: number;
  until: number;
  from: Point;
  meet: Point;
  /** Seken topa yetişen savunmacı. */
  receiver: Who;
  /** Topu sürmeden uzaklaştırdığı an; top kayıttaki alıcıya gider. */
  clear?: number;
  /** Uzaklaştırılan topu kayıtta alan takım arkadaşı. */
  mate?: number;
  /** Topun savunmacıya göre yeri: aldığında ve kayda dönerken. */
  near: Point;
  far: Point;
  runners: Runner[];
}

const SPRINT = 80;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const smooth = (a: number, b: number, v: number) => {
  const u = b <= a ? Number(v >= b) : clamp((v - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};

/** Topun elde kalmama payı: yumuşak şut tutulur, sertleştikçe seker. `speed` dm/sn. */
export function spillChance(speed: number) {
  return 0.05 + 0.75 * smooth(65, 170, speed);
}

/** Kaleciden savunmacıya giden kayıtlı top (`next`) seken top olarak oynanabilir mi? */
export function canSpill(shot: Leg, next: Leg | undefined, keeper: Who, hit: number) {
  if (!next || next.fetch) return false;
  if (next.a.who?.side !== keeper.side || next.a.who.slot !== keeper.slot) return false;
  return next.b.t - hit > 1.15 && (simple(shot, next, keeper, hit) || next.b.t - hit > 2.1);
}

/** Pasın alıcısı seken topu kendisi alabilecek kadar yakında mı? */
function simple(shot: Pick<Leg, "b">, next: Pick<Leg, "b">, keeper: Who, hit: number) {
  const { who, x, y, t } = next.b;
  if (!who || who.side !== keeper.side || !who.slot) return false;
  const far = Math.hypot(x - shot.b.x, y - shot.b.y);
  // Top kaleden dışarı seker.
  const out = shot.b.x > PITCH_LENGTH / 2 ? shot.b.x - x : x - shot.b.x;
  return far > 45 && far < 270 && out > 12 && t - hit < 5.2;
}

function runnerShift(r: Runner, t: number) {
  return smooth(r.start, r.peak, t) * (1 - smooth(r.peak, r.end, t));
}

/** Sahneyi kurar. `lunges`: kayıttaki yere sonradan eklenen kısa sapmalar. */
export function planSpill(
  frames: PositionFrame[],
  interval: number,
  seq: number,
  keeper: Who,
  hit: number,
  from: Point,
  /** Kaleciden savunmacıya giden kayıtlı uçuşun ucu. */
  end: Leg["b"],
  lunges: readonly Lunge[],
  roll: number,
  /** Kalecinin uzandığı yan (+1: artan y). */
  dive: number,
): Spill | undefined {
  const last = (frames.length - 1) * interval;
  const until = end.t;
  if (until > last) return;
  const spot = ({ side, slot }: Who, t: number): Point => {
    const c = interpolateFrame(frames, clamp(t, 0, last), interval)![side];
    return [c[2 * slot]!, c[2 * slot + 1]!];
  };
  const T = until - hit;
  const [ax, ay] = from;
  const dx = end.x - ax;
  const dy = end.y - ay;
  const length = Math.hypot(dx, dy);
  // Top savunmacının tam üstüne değil, çelindiği yana doğru açılır.
  const mid = PITCH_WIDTH / 2;
  const bank = (dive || Math.sign(roll - 0.5)) * Math.min(24, 0.16 * length) * (0.5 + roll);

  /** Ek koşunun hızı sınırı aşıyorsa payını küçültür. */
  const limit = (r: Runner, need: number): Runner | undefined => {
    for (let k = 1; k >= need - 1e-6; k -= 0.15) {
      const lane = { ...r, dx: r.dx * k, dy: r.dy * k };
      let fast = 0;
      let before: Point | undefined;
      for (let t = r.start; t <= r.end + 0.1; t += 0.1) {
        const w = runnerShift(lane, t);
        const [x, y] = spot(r.who, t);
        const now: Point = [x + w * lane.dx, y + w * lane.dy];
        if (before) fast = Math.max(fast, Math.hypot(now[0] - before[0], now[1] - before[1]) / 0.1);
        before = now;
      }
      if (fast <= SPRINT) return lane;
    }
    return;
  };

  let scene: Spill | undefined;
  const near = simple({ b: { t: hit, x: ax, y: ay, who: null } }, { b: end }, keeper, hit);
  if (near) takeDown(end.who!);
  if (!scene) clearance();
  if (!scene) return;

  function takeDown(receiver: Who) {
    // Savunmacı topu olabildiğince erken karşılar; yetişemiyorsa top ona biraz daha gelir.
    for (const share of [0.62, 0.74, 0.86, 0.95]) {
      const met = hit + clamp(T * (0.42 + 0.3 * share), 0.75, T - 0.25);
      const side = bank * (1 - share) * 2.2;
      const meet: Point = [
        clamp(ax + dx * share - (dy / length) * side, 4, PITCH_LENGTH - 4),
        clamp(ay + dy * share + (dx / length) * side, 4, PITCH_WIDTH - 4),
      ];
      const [rx, ry] = spot(receiver, met);
      // Topu kalesine arkası dönük değil, topun gerisinden gelerek alır.
      const bx = meet[0] - rx;
      const by = meet[1] - ry;
      const gap = Math.max(1, Math.hypot(bx, by));
      const near: Point = [(bx / gap) * 7, (by / gap) * 7];
      const run = limit(
        {
          who: receiver,
          start: hit + 0.12,
          peak: met,
          end: until,
          dx: bx - near[0],
          dy: by - near[1],
        },
        1,
      );
      if (!run) continue;
      const [ex, ey] = spot(receiver, until);
      const pull = lunges.find(
        (l) =>
          Math.abs(l.t - until) < 0.05 &&
          l.who.side === receiver.side &&
          l.who.slot === receiver.slot,
      );
      scene = {
        seq,
        keeper,
        hit,
        met,
        until,
        from,
        meet,
        receiver,
        near,
        far: [end.x - ex - (pull?.dx ?? 0), end.y - ey - (pull?.dy ?? 0)],
        runners: [run],
      };
      break;
    }
  }

  /** En yakın savunmacı seken topa yetişip tek vuruşla uzaklaştırır. */
  function clearance() {
    const forth = ax > PITCH_LENGTH / 2 ? -1 : 1;
    const options: { who: Who; gap: number }[] = [];
    for (let slot = 1; slot < 11; slot++) {
      const who = { side: keeper.side, slot };
      if (end.who?.side === who.side && end.who.slot === slot) continue;
      const [x, y] = spot(who, hit + 1);
      const gap = Math.hypot(x - ax, y - ay);
      if (gap < 210 && (x - ax) * forth > -25 && y > 4 && y < PITCH_WIDTH - 4)
        options.push({ who, gap: gap - ((y - ay) * dive > 0 ? 45 : 0) });
    }
    options.sort((a, b) => a.gap - b.gap || a.who.slot - b.who.slot);
    for (const { who } of options.slice(0, 4))
      for (const seconds of [0.95, 1.2, 1.5, 1.75]) {
        const met = hit + seconds;
        if (until - met < Math.max(0.7, Math.hypot(end.x - ax, end.y - ay) / 235)) continue;
        const [px, py] = spot(who, met);
        const angle = Math.atan2(py - ay, (px - ax) * forth);
        // Top kalecinin önündeki yelpazeye seker, savunmacı oraya koşar.
        const fan = clamp(0.72 * angle + dive * (0.3 + 0.3 * roll), -1.2, 1.2);
        const far = clamp(34 + 0.6 * Math.hypot(px - ax, py - ay), 62, 50 + 45 * seconds);
        const meet: Point = [
          clamp(ax + forth * Math.cos(fan) * far, 4, PITCH_LENGTH - 4),
          clamp(ay + Math.sin(fan) * far, 8, PITCH_WIDTH - 8),
        ];
        const tx = end.x - meet[0];
        const ty = end.y - meet[1];
        const go = Math.max(1, Math.hypot(tx, ty));
        const near: Point = [(tx / go) * 6, (ty / go) * 6];
        const run = limit(
          {
            who,
            start: hit + 0.12,
            peak: met,
            end: met + 0.5 + Math.max(1.2, Math.hypot(meet[0] - px, meet[1] - py) / 34),
            dx: meet[0] - near[0] - px,
            dy: meet[1] - near[1] - py,
          },
          1,
        );
        if (!run) continue;
        scene = {
          seq,
          keeper,
          hit,
          met,
          until: met,
          from,
          meet,
          receiver: who,
          clear: met,
          mate: end.who?.side === who.side ? end.who.slot : undefined,
          near,
          far: near,
          runners: [run],
        };
        return;
      }
  }
  const { met, meet, receiver } = scene as Spill;
  const goal: Point = [ax > PITCH_LENGTH / 2 ? PITCH_LENGTH : 0, mid];
  const rivals: Side = keeper.side === "home" ? "away" : "home";
  const taken = new Set([receiver.side + receiver.slot]);
  if (end.who) taken.add(end.who.side + end.who.slot);
  /** Hedefe en yakın boştaki oyuncu, yetişebildiği kadar o yöne koşar. */
  const send = (side: Side, x: number, y: number, reach: number, delay: number, stop: number) => {
    let best: { slot: number; gap: number; dx: number; dy: number } | undefined;
    for (let slot = 1; slot < 11; slot++) {
      if (taken.has(side + slot)) continue;
      const [px, py] = spot({ side, slot }, met);
      // Oyundan çıkanın kenardaki yer tutucusu.
      if (py <= 4 || py >= PITCH_WIDTH - 4) continue;
      const gap = Math.hypot(x - px, y - py);
      if (gap < reach && gap < (best?.gap ?? Infinity))
        best = { slot, gap, dx: x - px, dy: y - py };
    }
    if (!best) return;
    taken.add(side + best.slot);
    const k = Math.max(0, best.gap - stop) / Math.max(1, best.gap);
    const run = limit(
      {
        who: { side, slot: best.slot },
        start: hit + delay,
        peak: met + 0.15,
        end: met + 0.6 + Math.max(1.3, (best.gap * k) / 32),
        dx: best.dx * k,
        dy: best.dy * k,
      },
      0.25,
    );
    if (run) scene!.runners.push(run);
  };
  const toGoal = Math.max(1, Math.hypot(goal[0] - meet[0], goal[1] - meet[1]));
  const step = Math.min(38, toGoal * 0.4) / toGoal;
  // Rakip topa gelir, savunmacının bir adım gerisinde kalır.
  send(rivals, meet[0], meet[1], 170, 0.22, 17);
  // İkinci savunmacı topla kale arasına, üçüncüsü yerdeki kalecinin önündeki boşluğa girer.
  send(
    keeper.side,
    meet[0] + (goal[0] - meet[0]) * step,
    meet[1] + (goal[1] - meet[1]) * step,
    140,
    0.2,
    0,
  );
  send(
    keeper.side,
    goal[0] + (goal[0] ? -24 : 24),
    mid + Math.sign(meet[1] - ay || 1) * 14,
    120,
    0.3,
    0,
  );
  return scene;
}

/** Sahnenin o anki etkisini oyunculara ve topa uygular (`f` kopyadır). `recorded`: kayıttaki yerler;
 * bekleyen oyuncunun kıpırdanması topa koşarken söner. */
export function applySpills(
  list: readonly Spill[],
  f: PositionFrame,
  t: number,
  recorded: PositionFrame,
) {
  for (const s of list) {
    if (t < s.hit) break;
    if (t > s.until + 6) continue;
    for (const r of s.runners) {
      const w = runnerShift(r, t);
      if (!w) continue;
      const team = f[r.who.side];
      const j = 2 * r.who.slot;
      const raw = recorded[r.who.side];
      team[j] = clamp(team[j]! + w * (raw[j]! - team[j]! + r.dx), 2, PITCH_LENGTH - 2);
      team[j + 1] = clamp(
        team[j + 1]! + w * (raw[j + 1]! - team[j + 1]! + r.dy),
        2,
        PITCH_WIDTH - 2,
      );
    }
    if (t >= s.until) continue;
    if (t <= s.met) {
      // Eldivenden hızlı çıkar, çimde yavaşlar.
      const u = (t - s.hit) / (s.met - s.hit);
      const k = u * (1 + 0.42 * (1 - u));
      f.ball = [s.from[0] + (s.meet[0] - s.from[0]) * k, s.from[1] + (s.meet[1] - s.from[1]) * k];
    } else {
      // Savunmacı topu önüne alıp kayıttaki yerine sürer.
      const k = smooth(s.met, s.until, t);
      const j = 2 * s.receiver.slot;
      const team = f[s.receiver.side];
      f.ball = [
        team[j]! + s.near[0] + (s.far[0] - s.near[0]) * k,
        team[j + 1]! + s.near[1] + (s.far[1] - s.near[1]) * k,
      ];
    }
  }
}

/** Seken topun yüksekliği (m): eldivenden hafif yükselir, çimde alçalarak seker. */
export function spillHeight(height: number, age: number, span: number) {
  let y = height;
  let up = 1.1;
  let from = 0;
  for (let n = 0; n < 5; n++) {
    const land = (up + Math.sqrt(up * up + 19.62 * y)) / 9.81;
    if (age < from + land) {
      const s = age - from;
      // Savunmacının ayağına varırken yere yapışır.
      return (y + up * s - 4.905 * s * s) * (1 - smooth(span - 0.3, span, age));
    }
    from += land;
    up = 0.52 * (9.81 * land - up);
    y = 0;
    if (up < 0.5) break;
  }
  return 0;
}
