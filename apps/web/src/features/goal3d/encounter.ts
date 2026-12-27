import {
  PITCH_LENGTH,
  PITCH_WIDTH,
  type MatchEvent,
  type MatchLineups,
  type PositionFrame,
  type Side,
} from "@kagz/shared";
import { lineupsAt } from "../match/replay";
import type { Track } from "./play-track";
import { shotSeed } from "./shot-kinds";

/**
 * Çalım ve müdahale sahneleri (Burak, 2026-12-24: "geçilen savunmacı topun 3–4 metre uzağında
 * kalıyor; ikisi yan yana gelsin, savunmacı hamle yapıp boşa düşsün"). Kayıtta ikili çoğu zaman
 * olay anında buluşmuyor. Burada savunmacı önceden, koşabileceği hızla buluşma yerine gelir,
 * sahneden sonra kayıttaki yoluna karışır. Kayıt, olaylar ve skor değişmez; yer yalnızca `t`den
 * hesaplanır, geri sarınca aynı görüntü gelir. Ölçüler desimetre, saatler maç saniyesi.
 */

type Point = readonly [number, number];
interface Who {
  side: Side;
  slot: number;
}
/** Çalım: vücut aldatması, yandan geçirme, dur-kalk, makas. Müdahale: ayakta, omuz omuza, kayarak. */
export type DuelStyle = "feint" | "knock" | "stop" | "scissors" | "stand" | "shoulder" | "slide";
export interface Encounter {
  seq: number;
  kind: "dribble" | "tackle";
  style: DuelStyle;
  /** Ayağın topa değdiği an. */
  t: number;
  /** Savunmacının yolundan ayrıldığı ve yoluna döndüğü an. */
  start: number;
  end: number;
  attacker: Who;
  defender: Who;
  /** Savunmacının temas anındaki yeri. */
  x: number;
  y: number;
  /** Topu taşıyanın koşu yönü (birim) ve hızı (dm/sn). */
  dirX: number;
  dirY: number;
  speed: number;
  /** Savunmacı koşu yönünün hangi yanında (±1): çalım öteki yandan çıkar. */
  side: number;
  /** Müdahalede topun itildiği yön; çalımda savunmacının boşa hamle yaptığı yön (birim). */
  pushX: number;
  pushY: number;
  /** Müdahaleden sonra topun ayaktan çıktığı an; çalımda sonraki vuruş. */
  release: number;
  /** Topu taşıyanın kayıttaki yoluna döndüğü an. */
  settle: number;
  /** Boşa hamle: kayarak mı, ayak uzatarak mı, ters ayakta kalarak mı. */
  bite: "slide" | "reach" | "wrongfoot";
}

/** Depar sınırı (dm/sn): sahneye yetişmek için bundan hızlı koşulmaz. */
const SPRINT = 82;
/** Sahnenin başı ve sonu temastan en çok bu kadar uzakta (sn). */
const EARLIEST = 4;
const LATEST = 4;
/** Boşa düşen savunmacının yerinde kaldığı süre (sn). */
const STRANDED = 0.6;
/** Topu kaptıranın savrulduğu süre (sn). */
export const TACKLE_SHOVE = 0.55;
/** Yolundan bu kadardan çok ayrılacaksa sahne kurulmaz (dm). */
const FARTHEST = 130;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const smooth = (a: number, b: number, v: number) => {
  if (b <= a) return v < a ? 0 : 1;
  const u = clamp((v - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};
const index = (p: Who) => (p.side === "home" ? 0 : 11) + p.slot;

/** Savunmacının sahnedeki yeri: önünde geri çekilir, temasta yetişilir, hamlesinde boşa kalır. */
function defenderSpot(e: Encounter, t: number): Point {
  const u = t - e.t;
  if (e.kind === "tackle") {
    // Topa girer, kaptığı topun peşinden gider.
    const follow = knocked(e, t - 0.07);
    return [e.x + e.pushX * follow, e.y + e.pushY * follow];
  }
  const retreat = 0.5 * Math.min(e.speed, 55);
  // Dribbling yapanın önünde geri geri açılır; temastan sonra ayağı yere takılır.
  const along = u < 0 ? Math.max(-26, retreat * u) : retreat * 0.13 * (1 - Math.exp(-u / 0.13));
  const lunge = (e.bite === "slide" ? 13 : e.bite === "reach" ? 5 : 3.5) * smooth(-0.12, 0.5, u);
  return [e.x + e.dirX * along + e.pushX * lunge, e.y + e.dirY * along + e.pushY * lunge];
}

/** Savunmacının sahneye bağlılığı (0: kayıttaki yolunda). */
function hold(e: Encounter, t: number) {
  const stay = e.kind === "tackle" ? 0.12 : STRANDED;
  return smooth(e.start, e.t - 0.3, t) * (1 - smooth(e.t + stay, e.end, t));
}

/** Müdahalede topun kayıttaki yerinden itildiği yol: ayaktan çıkınca kapanın önüne düşer. */
function knocked(e: Encounter, t: number) {
  const u = t - e.t;
  const room = Math.max(0.3, e.release - e.t);
  const pace = smooth(12, 65, e.speed);
  const far =
    e.style === "slide" ? 9 + 5 * pace : e.style === "stand" ? 4.6 + 3 * pace : 6 + 3 * pace;
  return u <= 0
    ? 0
    : far * (1 - (1 - clamp(u / 0.3, 0, 1)) ** 2) * (1 - smooth(0.3 * room, 0.8 * room, u));
}

/** Topu taşıyanın ayrılması: topu kaptıran yana savrulur, dur-kalkta gövde geride kalır. */
function attackerShift(e: Encounter, t: number): Point {
  const u = t - e.t;
  if (e.kind === "tackle") {
    const momentum = smooth(14, 65, e.speed);
    const travel = (e.style === "slide" ? 10 : e.style === "shoulder" ? 8 : 7) + 5 * momentum;
    const w =
      travel *
      smooth(-0.02, 0.38 + 0.18 * momentum, u) *
      (1 - smooth(e.release + 0.1, e.settle, t));
    // Kapanın geldiği yanın tersine savrulur.
    const lateral = e.style === "shoulder" ? e.side * w * 0.52 : 0;
    return [e.dirX * w - e.dirY * lateral, e.dirY * w + e.dirX * lateral];
  }
  if (e.style !== "stop") return [0, 0];
  const w = -6 * smooth(-0.5, -0.02, u) * (1 - smooth(0.12, 0.85, u));
  return [e.dirX * w, e.dirY * w];
}

/** Topun kayıttaki yerinden sapması. */
function ballShift(e: Encounter, t: number): Point {
  const u = t - e.t;
  if (e.kind === "tackle") {
    const k = knocked(e, t);
    return [e.pushX * k, e.pushY * k];
  }
  if (e.style === "stop") {
    const w = -5 * smooth(-0.45, -0.05, u) * (1 - smooth(0.1, 0.6, u));
    return [e.dirX * w, e.dirY * w];
  }
  if (e.style !== "knock") return [0, 0];
  // Topu savunmacının yanından öne atar, kendisi koşup yetişir.
  const w =
    (6 + 6 * smooth(16, 64, e.speed)) *
    (1 - (1 - clamp(u / 0.34, 0, 1)) ** 2) *
    (1 - smooth(0.36, 0.95, u));
  const across = 3 * e.side * smooth(0, 0.2, u) * (1 - smooth(0.3, 0.9, u));
  return u <= 0 ? [0, 0] : [e.dirX * w + e.dirY * across, e.dirY * w - e.dirX * across];
}

/** Sahnenin o anki etkisini karedeki iki oyuncuya ve topa uygular (`f` kopyadır). */
export function applyEncounters(list: readonly Encounter[], f: PositionFrame, t: number) {
  for (const e of list) {
    if (t <= e.start || t >= Math.max(e.end, e.settle)) continue;
    const w = hold(e, t);
    const d = f[e.defender.side];
    const j = 2 * e.defender.slot;
    const [x, y] = defenderSpot(e, t);
    d[j] = clamp(d[j]! + (x - d[j]!) * w, 2, PITCH_LENGTH - 2);
    d[j + 1] = clamp(d[j + 1]! + (y - d[j + 1]!) * w, 2, PITCH_WIDTH - 2);
    const a = f[e.attacker.side];
    const k = 2 * e.attacker.slot;
    const [ax, ay] = attackerShift(e, t);
    a[k] = a[k]! + ax;
    a[k + 1] = a[k + 1]! + ay;
    const [bx, by] = ballShift(e, t);
    if (bx || by)
      f.ball = [
        clamp(f.ball[0] + bx, 1, PITCH_LENGTH - 1),
        clamp(f.ball[1] + by, 1, PITCH_WIDTH - 1),
      ];
  }
}

/** Oyuncunun `t` anında bir sahneye bağlılığı (0–1): takım yerleşimi onu sahneden çekmesin. */
export function staged(list: readonly Encounter[], side: Side, slot: number, t: number) {
  let w = 0;
  for (const e of list) {
    if (t <= e.start || t >= Math.max(e.end, e.settle)) continue;
    if (e.defender.side === side && e.defender.slot === slot) w = Math.max(w, hold(e, t));
    if (e.attacker.side === side && e.attacker.slot === slot)
      w = Math.max(w, smooth(e.start, e.t - 0.4, t) * (1 - smooth(e.t + 0.3, e.settle, t)));
  }
  return w;
}

/** Olayın ikilisini buluşturan sahneler. `at`: sahnesiz görüntüdeki kare. */
export function planEncounters(
  track: Pick<Track, "holder" | "legOf" | "legs" | "holds">,
  frames: PositionFrame[],
  interval: number,
  events: readonly MatchEvent[],
  lineups: MatchLineups | null,
  at: (t: number) => PositionFrame,
): Encounter[] {
  const out: Encounter[] = [];
  const last = (frames.length - 1) * interval;
  if (!lineups) return out;
  // Yalnız bir oyuncunun yeri: hız denetiminde kare kopyalamadan okunur.
  const spot = (p: Who, t: number): Point => {
    const u = clamp(t, 0, last) / interval;
    const i = Math.min(frames.length - 2, Math.floor(u));
    const a = frames[i]![p.side];
    const b = frames[i + 1]![p.side];
    const j = 2 * p.slot;
    return [a[j]! + (b[j]! - a[j]!) * (u - i), a[j + 1]! + (b[j + 1]! - a[j + 1]!) * (u - i)];
  };
  const busyUntil = new Map<number, number>();
  events.forEach((e, i) => {
    if ((e.type !== "dribble" && e.type !== "tackle") || !e.side || e.t + 1 > last) return;
    const now = lineupsAt(lineups, events as MatchEvent[], i);
    const rivals: Side = e.side === "home" ? "away" : "home";
    const own = now?.[e.side].find((p) => p.playerId === e.playerId)?.slot;
    const met = now?.[rivals].find((p) => p.playerId === e.targetPlayerId)?.slot;
    if (own === undefined || met === undefined) return;
    const first = { side: e.side, slot: own };
    const second = { side: rivals, slot: met };
    const tackle = e.type === "tackle";
    const attacker = tackle ? second : first;
    const named = tackle ? first : second;
    if (!named.slot || !attacker.slot) return;
    const a = index(attacker);
    const key = Math.floor(e.t / interval);
    // Topun gerçekten bu oyuncunun ayağında olduğu aralık.
    let from = -1;
    for (let k = Math.max(0, key - 2); k <= key + 5 && k < frames.length; k++)
      if (track.holder[k] === a) {
        from = k;
        break;
      }
    if (from < 0) return;
    let to = from;
    while (from > 0 && track.holder[from - 1] === a && key - from < 8) from--;
    while (to + 1 < frames.length && track.holder[to + 1] === a && to - key < 14) to++;
    const leg = track.legs[track.legOf[to]!];
    const gone = Math.max(to * interval, leg && leg.a.t >= (to - 1) * interval ? leg.a.t : 0);
    const next = events.slice(i + 1).find((v) => v.t > e.t + 0.05)?.t ?? last;
    const release = tackle ? gone : Math.min(gone, next + 1);
    const lo = Math.max(from * interval + 0.3, e.t - (tackle ? 0.3 : 0.9));
    const hi = Math.min(release - (tackle ? 0.55 : 0.6), e.t + 2.3, last - 0.3);
    if (hi < lo) return;

    // Çalım yiyen, sahneye yetişemeyecek kadar uzaktaysa yerini en yakın arkadaşı alır.
    const others: Who[] = [];
    const f = at(clamp(e.t + 0.4, lo, hi));
    const [ax, ay] = [
      f[attacker.side][2 * attacker.slot]!,
      f[attacker.side][2 * attacker.slot + 1]!,
    ];
    const far = (p: Who) =>
      Math.hypot(f[p.side][2 * p.slot]! - ax, f[p.side][2 * p.slot + 1]! - ay);
    for (const { slot } of now![named.side])
      if (slot && slot !== named.slot) others.push({ side: named.side, slot });
    others.sort((p, q) => far(p) - far(q) || p.slot - q.slot).splice(3);
    for (const defender of [named, ...others]) {
      const scene = meet(defender);
      if (!scene) continue;
      out.push(scene);
      busyUntil.set(index(defender), scene.end);
      busyUntil.set(a, scene.settle);
      return;
    }

    function meet(defender: Who): Encounter | undefined {
      // Topu kapan kayıtta topun başındadır; yerine giren arkadaşı ise dürtüp kendi yoluna döner.
      const owner = tackle && defender === named;
      // Savunmacının öteki işleri: topa dokunduğu anlarda ve başka sahnelerde yerinde olmalı.
      const d = index(defender);
      let earliest = Math.max(0, busyUntil.get(d) ?? 0);
      let latest = owner ? release - 0.04 : last;
      for (let k = Math.max(0, key - 9); k < Math.min(frames.length, key + 12); k++) {
        const g = track.legs[track.legOf[k]!];
        const times = track.holder[k] === d ? [k * interval] : [];
        if (g?.a.who && index(g.a.who) === d) times.push(g.a.t);
        if (g?.b.who && index(g.b.who) === d) times.push(g.b.t);
        for (const at of times)
          if (at < lo) earliest = Math.max(earliest, at + 0.1);
          else latest = Math.min(latest, at - 0.1);
      }
      for (const h of track.holds) {
        const n = index(h);
        if (n !== d && n !== a) continue;
        if (h.end > lo - EARLIEST && h.start < hi + LATEST) {
          if (h.end <= lo) earliest = Math.max(earliest, h.end);
          else if (h.start >= lo) latest = Math.min(latest, h.start);
          else return;
        }
      }
      earliest = Math.max(earliest, busyUntil.get(a) ?? 0);

      let best: { cost: number; scene: Encounter } | undefined;
      const steps = Math.max(1, Math.round((hi - lo) / 0.15));
      for (let n = 0; n <= steps; n++) {
        const t = lo + ((hi - lo) * n) / steps;
        if (t - 0.7 < earliest || t + (owner ? 0.2 : 1.2) > latest) continue;
        const cost =
          Math.abs(t - e.t - (tackle ? 0.3 : 0.1)) * 1.1 +
          (tackle ? 3 * Math.max(0, 0.6 - release + t) : 0) +
          Math.hypot(
            spot(attacker, t)[0] - spot(defender, t)[0],
            spot(attacker, t)[1] - spot(defender, t)[1],
          ) /
            26;
        if (best && cost >= best.cost) continue;
        const scene = compose(t);
        if (scene) best = { cost, scene };
      }
      return best?.scene;

      function compose(t: number): Encounter | undefined {
        const f = at(t);
        const j = 2 * attacker.slot;
        const ax = f[attacker.side][j]!;
        const ay = f[attacker.side][j + 1]!;
        const [bx, by] = f.ball;
        const [x0, y0] = spot(attacker, t - 0.4);
        const [x1, y1] = spot(attacker, t + 0.4);
        const speed = Math.hypot(x1 - x0, y1 - y0) / 0.8;
        const run = smooth(6, 22, speed);
        let dirX =
          (attacker.side === "home" ? 1 : -1) * (1 - run) +
          (run * (x1 - x0)) / Math.max(1, 0.8 * speed);
        let dirY = (run * (y1 - y0)) / Math.max(1, 0.8 * speed);
        const size = Math.hypot(dirX, dirY) || 1;
        dirX /= size;
        dirY /= size;
        const [px, py] = spot(defender, t);
        const [qx, qy] = spot(defender, t - 0.9);
        // Yan: savunmacının geldiği yan; tam karşıdan geliyorsa seed'le seçilir.
        const across = dirX * (0.5 * (py + qy) - ay) - dirY * (0.5 * (px + qx) - ax);
        const roll = shotSeed(ax, ay, t);
        const side = Math.abs(across) > 4 ? Math.sign(across) : roll > 0.5 ? 1 : -1;
        const base = {
          seq: e.seq,
          kind: tackle ? ("tackle" as const) : ("dribble" as const),
          t,
          attacker,
          defender,
          speed,
          side,
          release,
        };
        let scene: Encounter;
        if (tackle) {
          // Topa rakibin karşısından ya da geldiği yandan girer: ayağı topa yetişecek kadar yakın.
          let ux = px - bx;
          let uy = py - by;
          const [vx, vy] = [
            (px - spot(defender, t - 0.5)[0]) * 2,
            (py - spot(defender, t - 0.5)[1]) * 2,
          ];
          if (Math.hypot(ux, uy) < 8) {
            ux = qx - bx;
            uy = qy - by;
          }
          const n = Math.hypot(ux, uy) || 1;
          ux /= n;
          uy /= n;
          // Rakibin gövdesinin içinden girmez: önüne ya da yanına döner.
          let ox = bx - ax;
          let oy = by - ay;
          const m = Math.hypot(ox, oy) || 1;
          ox /= m;
          oy /= m;
          const front = ux * ox + uy * oy;
          const lx = -oy * (Math.sign(ox * uy - oy * ux) || side);
          const ly = ox * (Math.sign(ox * uy - oy * ux) || side);
          if (front < 0.25) {
            ux = 0.25 * ox + 0.97 * lx;
            uy = 0.25 * oy + 0.97 * ly;
          }
          const pace = Math.hypot(vx, vy);
          const beside =
            pace > 20 &&
            speed > 20 &&
            (vx * (x1 - x0) + vy * (y1 - y0)) / (0.8 * pace * speed) > 0.5;
          const style: DuelStyle =
            !beside && front > 0.15 && n > 12 && pace > 17 && release - t > 0.85 && roll > 0.24
              ? "slide"
              : beside || front < 0.25
                ? "shoulder"
                : "stand";
          const reach = style === "slide" ? 8.8 : style === "shoulder" ? 6 : 6.4;
          // Top, kapanın hücum yönüne doğru yana kaçar.
          const goal = defender.side === "home" ? 1 : -1;
          const turn = Math.sign(-uy * goal) || side;
          const pushX = -uy * turn * 0.92 - ux * 0.38;
          const pushY = ux * turn * 0.92 - uy * 0.38;
          scene = {
            ...base,
            style,
            x: bx + ux * reach,
            y: by + uy * reach,
            dirX: -ux * 0.75 + ox * -0.65,
            dirY: -uy * 0.75 + oy * -0.65,
            pushX,
            pushY,
            bite: "reach",
            start: 0,
            end: 0,
            settle: t + 1.3,
          };
        } else {
          const latX = -dirY * side;
          const latY = dirX * side;
          const style: DuelStyle =
            speed > 48 && roll > 0.3 && release - t > 1.1
              ? "knock"
              : speed < 26
                ? roll > 0.45
                  ? "stop"
                  : "scissors"
                : roll > 0.62
                  ? "scissors"
                  : "feint";
          const pick = shotSeed(ay, ax, t);
          scene = {
            ...base,
            style,
            x: ax + dirX * 8.5 + latX * 7,
            y: ay + dirY * 8.5 + latY * 7,
            dirX,
            dirY,
            // Boşa hamle: çalımın gösterildiği yana, dışarı.
            pushX: latX * 0.96 - dirX * 0.28,
            pushY: latY * 0.96 - dirY * 0.28,
            bite: style === "knock" || pick < 0.3 ? "slide" : pick < 0.68 ? "reach" : "wrongfoot",
            start: 0,
            end: 0,
            settle: t + 1.3,
          };
        }
        // Oyun kurulan yer çizginin dışına taşmaz.
        if (scene.x < 4 || scene.x > PITCH_LENGTH - 4 || scene.y < 4 || scene.y > PITCH_WIDTH - 4)
          return;
        if (Math.hypot(scene.x - px, scene.y - py) > FARTHEST) return;
        // Sıçramadan koşulabilen en kısa yaklaşma ve dönüş.
        const top = (a: number, b: number) => {
          let peak = 0;
          let was: Point | undefined;
          for (let u = a; u <= b + 1e-6; u += 0.1) {
            const w = hold(scene, u);
            const [sx, sy] = defenderSpot(scene, u);
            const [rx, ry] = spot(defender, u);
            const p: Point = [rx + (sx - rx) * w, ry + (sy - ry) * w];
            if (was) peak = Math.max(peak, Math.hypot(p[0] - was[0], p[1] - was[1]) * 10);
            was = p;
          }
          return peak;
        };
        let fits = false;
        scene.end = t + 1;
        for (let back = 0.8; back <= EARLIEST && t - back >= earliest; back += 0.4) {
          scene.start = t - back;
          if (top(scene.start, t) <= SPRINT) {
            fits = true;
            break;
          }
        }
        if (!fits) return;
        // Topu kaptıran, kapan çıktıktan sonra oyuna karışır.
        if (tackle) scene.settle = release + 1.8;
        if (owner) {
          scene.end = latest;
          if (top(t, scene.end) > SPRINT + 8) return;
          return scene;
        }
        for (let ahead = 1.3; ahead <= LATEST && t + ahead <= latest; ahead += 0.4) {
          scene.end = t + ahead;
          if (top(t, scene.end) <= SPRINT) return scene;
        }
        return;
      }
    }
  });
  return out.sort((p, q) => p.start - q.start);
}
