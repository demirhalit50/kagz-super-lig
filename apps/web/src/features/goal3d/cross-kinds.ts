import {
  PITCH_LENGTH,
  PITCH_WIDTH,
  type MatchEvent,
  type PositionFrame,
  type Side,
} from "@kagz/shared";
import type { ClipAction } from "./clip";
import type { Leg } from "./play-track";
import { shotSeed, STYLES, type StrikeKind, type Style } from "./shot-kinds";
import type { StrikePlan } from "./technique";

/** Havadan oyun: içe ve dışa falsolu orta, sert alçak orta, arka direğe asılan top, yerden geri
 * çıkarma, derinden erken orta, dış ayak, yan değiştirme ve uzun top. */
export type CrossKind =
  "inswing" | "outswing" | "driven" | "float" | "cutback" | "early" | "trivela" | "switch" | "long";

/** İki temas arasındaki uçuşun görüntüsü. Uçlar ve saatler kayıttan gelir. */
export interface Loft {
  kind: CrossKind;
  /** Vuran ayak: 1 sol, −1 sağ. */
  foot: number;
  /** En çok yana açılma / yolun uzunluğu. Pozitif: gidiş yönünün sağına. */
  bend: number;
  /** Topun ilk kez yere (ya da kafaya) indiği an ve o ana kadar alınan yolun payı. */
  land: number;
  reach: number;
  /** Çıkış ve varış yüksekliği, araya eklenen yay (m). */
  from: number;
  to: number;
  rise: number;
  /** Yere indikten sonraki sekmelerin süreleri (sn). */
  hops: number[];
  /** Çimde kalan yatay hız payı ve dönüşün sekmede yolu kırma payı; sekmeyen topta yoktur. */
  keep?: number;
  kick?: number;
}

/**
 * Çimin topa etkisi. Kuru çim topu tutar: her değişte hız düşer, dönüş yönü sekmede yolu kırar.
 * Islak çimde top az seker, kayar ve hızını korur. Sahne kurulurken havaya göre seçilir.
 */
const DRY = { keep: 0.68, kick: 0.34, hop: 0.52, first: 1 };
const WET = { keep: 0.88, kick: 0.1, hop: 0.42, first: 0.8 };
let turf = DRY;
export function setWetTurf(wet: boolean) {
  turf = wet ? WET : DRY;
}

interface Flight {
  /** Yana açılma: uzunluğa oranı ve sınırları (m). */
  side: number;
  least: number;
  most: number;
  /** Yükseklik: serbest düşüş yayına oranı ve sınırları (m). */
  lift: number;
  low: number;
  high: number;
  /** İnişin dikliği: 1 simetrik yay, büyüdükçe top sonda daha dik düşer. */
  dip: number;
}

export const FLIGHTS: Readonly<Record<CrossKind, Flight>> = {
  inswing: { side: 0.105, least: 1.5, most: 3.7, lift: 1, low: 2.3, high: 5.2, dip: 1.7 },
  outswing: { side: 0.1, least: 1.5, most: 3.6, lift: 1, low: 2.3, high: 5, dip: 1.5 },
  driven: { side: 0.062, least: 1, most: 2, lift: 0.42, low: 0.75, high: 1.9, dip: 1.9 },
  float: { side: 0.065, least: 1.2, most: 2.8, lift: 1.35, low: 3.4, high: 7.4, dip: 1.15 },
  cutback: { side: 0.03, least: 0.3, most: 0.7, lift: 0.05, low: 0.07, high: 0.16, dip: 1 },
  early: { side: 0.1, least: 1.9, most: 4, lift: 0.8, low: 2.1, high: 5, dip: 1.8 },
  trivela: { side: 0.095, least: 1.5, most: 3, lift: 0.85, low: 1.9, high: 4, dip: 1.4 },
  switch: { side: 0.075, least: 2.4, most: 4.8, lift: 0.85, low: 3, high: 11, dip: 1.35 },
  long: { side: 0.055, least: 1.5, most: 3.8, lift: 0.85, low: 2.4, high: 11, dip: 1.4 },
};

// Duruş, şutun iskeletini kullanır: kalça dışa açık, ayak topu sarar, takip gövdenin önünden
// geçer, göğüs geride kalır. Tür adı pozun temas yüzeyini seçer.
const WRAP: Style = {
  ...STYLES.curl,
  back: 0.96,
  follow: 1.02,
  loft: 1.12,
  wrap: 5.2,
  plantWidth: 0.262,
  toe: 0.12,
  lean: -0.09,
  tilt: 0.24,
  away: 0.12,
  angle: 0.78,
};
const DRIVE: Style = {
  ...STYLES.instep,
  back: 1.06,
  lean: -0.05,
  tilt: 0.2,
  angle: 0.5,
  toe: 0.05,
};
const SWINGS: Readonly<Record<CrossKind, { base: StrikeKind; style: Style }>> = {
  inswing: { base: "curl", style: WRAP },
  outswing: { base: "curl", style: { ...WRAP, wrap: 4.4, angle: 0.62 } },
  early: { base: "curl", style: { ...WRAP, back: 1, wrap: 4.6, lean: -0.06 } },
  float: { base: "curl", style: { ...WRAP, back: 0.84, follow: 0.82, loft: 1.3, lean: -0.15 } },
  driven: { base: "instep", style: { ...DRIVE, loft: 0.8, lean: 0.07 } },
  cutback: { base: "placed", style: { ...STYLES.placed, follow: 0.6, toe: 0.1 } },
  trivela: { base: "outside", style: STYLES.outside },
  switch: { base: "instep", style: DRIVE },
  long: { base: "instep", style: { ...DRIVE, angle: 0.42 } },
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const G = 9.81;

/** Yolun `s` oranındaki yana sapma / uzunluk. İnişe kadar sabit dönüşle kavis çizer; yere
 * değince dönüş onu biraz daha içeri kırar ve oradan düz gider. */
export function loftCurve(l: Pick<Loft, "bend" | "reach" | "kick">, s: number) {
  const kick = l.kick ?? 0;
  const m = (4 * l.bend) / (2 - l.reach + kick * (1 - l.reach)) ** 2;
  if (s >= l.reach) return m * (1 + kick) * (1 - s);
  return (m * s * (2 - l.reach - s / l.reach + kick * (1 - l.reach))) / l.reach;
}

/** Havada yitirilen ve çimde yuvarlanırken yitirilen hız payı. */
const AIR_DRAG = 0.16;
const ROLL_DRAG = 0.35;

/** İniş anı `u`daysa yolun havada geçen payı: çimdeki yol, orada kalan hız kadar kısadır. */
function airShare(u: number, keep: number, roll: number) {
  return ((1 + roll) * u) / ((1 + roll) * u + keep * (1 - AIR_DRAG) * (1 - u));
}

/**
 * Topun yoldaki payı. `u`: sürenin payı. Yerde yavaşlar; havadan giderken önce hava, çime değince
 * çim yavaşlatır, iki uçta yer ve saat aynıdır.
 */
export function legProgress(leg: Pick<Leg, "a" | "travel" | "drag" | "loft">, u: number) {
  const l = leg.loft;
  const down = l?.keep ? (l.land - leg.a.t) / leg.travel : 1;
  if (!l || down >= 1) return u * (1 + leg.drag * (1 - u));
  if (u < down) return (l.reach * u * (1 + AIR_DRAG * (1 - u / down))) / down;
  const y = (u - down) / (1 - down);
  return l.reach + (1 - l.reach) * y * (1 + Math.max(ROLL_DRAG, leg.drag) * (1 - y));
}

const arch = (u: number, dip: number) => {
  const top = (1 + dip) ** (-1 / dip);
  return (u * (1 - u ** dip)) / (top * (1 - top ** dip));
};

/** `t` anında topun çimden yüksekliği (m). */
export function loftHeight(leg: Pick<Leg, "a" | "loft">, t: number) {
  const l = leg.loft!;
  const u = clamp((t - leg.a.t) / (l.land - leg.a.t), 0, 1);
  if (u < 1)
    return Math.max(0, l.from + (l.to - l.from) * u + l.rise * arch(u, FLIGHTS[l.kind].dip));
  let age = t - l.land;
  for (const hop of l.hops) {
    if (age < hop) return (G / 2) * age * (hop - age);
    age -= hop;
  }
  return l.to;
}

/** Topun havadaki dönüşü (`ballSpin` ile aynı ölçüler). Kavis hangi yöne ise o yöne döner. */
export function loftSpin(l: Pick<Loft, "kind" | "bend">, air: number) {
  const turn = Math.sign(l.bend) * air;
  switch (l.kind) {
    case "cutback":
      return { rate: 1 - 0.3 * air, roll: 1, side: 0.3 * turn };
    // Altından kesilen top geriye döner.
    case "float":
    case "switch":
    case "long":
      return { rate: 1 - 0.55 * air, roll: 1 - 1.8 * air, side: 1.1 * turn };
    case "driven":
      return { rate: 1 - 0.6 * air, roll: 1, side: 1.2 * turn };
    default:
      return { rate: 1 - 0.55 * air, roll: 1 - 0.6 * air, side: 2.1 * turn };
  }
}

export interface CrossContext {
  cross: boolean;
  /** Hücum yönünde kale çizgisine ve sahanın eksenine göre iki uç (m). `side` vuranın kanadı. */
  depth: number;
  wide: number;
  targetDepth: number;
  /** Varışın eksene uzaklığı: vuranın kanadında pozitif, karşı tarafta negatif. */
  targetWide: number;
  distance: number;
  /** Topu kafa ya da vole bekliyor. */
  aerial: boolean;
  seed: number;
}

/** Durumdan ortanın türü. Aynı durum her izleyişte aynı türü verir. */
export function chooseCross(c: CrossContext): CrossKind {
  const across = c.wide - c.targetWide;
  const box = c.targetDepth < 20 && Math.abs(c.targetWide) < 22;
  const cross = c.distance < 46 && c.depth < 46 && c.wide > 9 && (c.cross || box);
  if (!cross)
    return across > 24 && across > Math.abs(c.depth - c.targetDepth) * 0.9 ? "switch" : "long";
  const back = c.targetDepth - c.depth;
  if (!c.aerial && c.depth < 13 && back > 0.5 && c.distance < 25 && c.seed < 0.8) return "cutback";
  // Ön direğe koşan alıcıya kısa, hızlı servis. Havada buluşmayı bozma.
  if (!c.aerial && back <= 0 && c.targetWide > 1.5 && c.depth < 19 && c.distance < 20)
    return "driven";
  if (c.depth > 23) return c.seed > 0.93 ? "trivela" : "early";
  if (c.targetWide > 0.5 && c.distance < 24 && c.seed < 0.6) return "driven";
  if (c.targetWide < -3.5 && c.seed < 0.6) return "float";
  if (c.seed > 0.92 && c.distance < 28) return "trivela";
  // Çizgiye inmiş oyuncunun dışa falsosu topu auta taşır.
  return c.depth < 6 || c.seed > 0.68 ? "inswing" : "outswing";
}

const HX = PITCH_LENGTH / 20,
  HZ = PITCH_WIDTH / 20;
const KICKED = new Set<MatchEvent["type"]>(["longBall", "cross"]);
const AIR_SHOT = { header: 1.95, volley: 0.9, bicycle: 1.7 } as const;
const cache = new WeakMap<PositionFrame, { from: PositionFrame; key: string; loft?: Loft }>();

/** Kayıtta havalanan her uçuşa türünü ve eğrisini verir. Korner, taç ve şut kendi sahnesindedir. */
export function planLofts(
  legs: readonly Leg[],
  frames: PositionFrame[],
  interval: number,
  events: readonly MatchEvent[],
) {
  let first = 0;
  for (const leg of legs) {
    const { a, b } = leg;
    if (leg.fetch || b.t - a.t < 0.55 || Math.hypot(b.x - a.x, b.y - a.y) < 90) continue;
    const start = Math.round(a.t / interval),
      end = Math.min(frames.length - 1, Math.round(b.t / interval));
    let last = -1,
      top = 0;
    for (let k = start; k <= end; k++) {
      const h = frames[k]?.ballHeight ?? 0;
      if (h > 0) last = k;
      top = Math.max(top, h);
    }
    if (top < 8) continue;
    while (first < events.length && events[first]!.t < a.t - 3) first++;
    let kick: MatchEvent | undefined,
      gap = 2.8,
      shot: MatchEvent | undefined,
      cut: MatchEvent | undefined,
      skip = false;
    for (let k = first; k < events.length && events[k]!.t < b.t + 1.6; k++) {
      const e = events[k]!;
      const prev = events[k - 1];
      const late = Math.abs(e.t - a.t);
      if (KICKED.has(e.type) && late < gap && (!a.who || e.side === a.who.side)) {
        kick = e;
        gap = late;
      }
      if ((e.type === "longThrow" || prev?.type === "throwIn") && late < 0.7) skip = true;
      if (e.type !== "shot") continue;
      if (late < 0.7 && e.side === a.who?.side) skip = true;
      if (e.t > a.t + 0.5 && e.t < b.t - 0.3) cut ??= e;
      if (e.shotKind && e.shotKind in AIR_SHOT && e.t > a.t + 0.5 && Math.abs(e.t - b.t) < 1.3)
        shot = e;
    }
    if (skip && gap > 0.3) continue;
    if (HX - Math.abs(a.x / 10 - HX) < 2 && HZ - Math.abs(a.y / 10 - HZ) < 2) continue;
    const key = [a.t, b.t, kick?.seq, shot?.seq, cut?.seq].join();
    const mark = frames[end]!;
    let hit = cache.get(mark);
    if (!hit || hit.from !== frames[start] || hit.key !== key) {
      hit = {
        from: frames[start]!,
        key,
        loft: plan(leg, frames, interval, last, kick, cut ?? shot),
      };
      cache.set(mark, hit);
    }
    leg.loft = hit.loft;
  }
}

function plan(
  leg: Leg,
  frames: PositionFrame[],
  interval: number,
  last: number,
  kick: MatchEvent | undefined,
  shot: MatchEvent | undefined,
): Loft {
  const { a, b } = leg;
  const x = a.x / 10 - HX,
    z = a.y / 10 - HZ,
    dx = (b.x - a.x) / 10,
    dz = (b.y - a.y) / 10;
  const length = Math.hypot(dx, dz);
  const side: Side = a.who?.side ?? kick?.side ?? "home";
  const dir = side === "home" ? 1 : -1;
  const flank = z < 0 ? -1 : 1;
  const seed = shotSeed(x, z, a.t),
    vary = shotSeed(z + 3.1, x, b.t);
  // Kayıt şutu aynı uçuşun içinde yazmışsa orta şutun anında biter.
  const arrive = Math.min(a.t + leg.travel, shot && shot.t < b.t - 0.3 ? shot.t : Infinity);
  const air = AIR_SHOT[shot?.shotKind as keyof typeof AIR_SHOT] ?? 0;
  const aerial = !!shot;
  // Kayıttaki son iki yükseklikten iniş anı.
  const y = (frames[last]?.ballHeight ?? 0) / 10,
    fall = Math.max(0.4, (frames[last - 1]?.ballHeight ?? 0) / 10 - y);
  let land = (last + clamp(y / (1.4 * fall), 0.1, 1)) * interval;
  // Temas havadayken kaydedilmişse (sıradaki yol yüksekten başlar) o yükseklikte bit.
  const recorded = (t: number) => {
    const k = Math.min(frames.length - 1, Math.floor(t / interval + 1e-6));
    const h = frames[k]?.ballHeight ?? 0;
    const w = clamp(t / interval - k, 0, 1);
    return (h + ((frames[k + 1]?.ballHeight ?? h) - h) * w) / 10;
  };
  const high = aerial ? 0 : recorded(b.t);
  const met = high > 0.5 ? high : 0;
  if (aerial || met || arrive - land < 0.34) land = arrive;
  land = clamp(land, a.t + Math.min(0.5, leg.travel), arrive);
  const context = {
    cross: kick?.type === "cross",
    depth: HX - dir * x,
    wide: Math.abs(z),
    targetDepth: HX - dir * (x + dx),
    targetWide: flank * (z + dz),
    distance: length,
    aerial,
    seed,
  };
  let kind = chooseCross(context);
  // Sahanın sağındaki kanatta doğal ayak sağdır (−1). Ortadan uzun vuran çoğunlukla sağ ayaklıdır.
  const natural = dir * z > 0 ? -1 : 1;
  const common = context.wide > 14 && vary < 0.7 ? natural : vary < 0.78 ? -1 : 1;
  const footOf = (k: CrossKind) =>
    k === "outswing" ? natural : k === "inswing" ? -natural : k === "early" ? natural : common;
  const make = (k: CrossKind, foot: number, scale = 1): Loft => {
    const f = FLIGHTS[k];
    // Yere yakın giden top alıcıya kadar yerden gelir, sekme aranmaz.
    const touch = k === "cutback" ? arrive : land;
    const u = (touch - a.t) / leg.travel;
    const bounces = !air && !met && arrive - touch > 0.12 && arrive >= a.t + leg.travel - 0.01;
    const reach = bounces
      ? airShare(u, turf.keep, Math.max(ROLL_DRAG, leg.drag))
      : clamp(u * (1 + leg.drag * (1 - u)), 0.3, 1);
    const seconds = touch - a.t;
    const peak = clamp(
      length * f.side * (0.86 + 0.28 * vary) * Math.min(1, reach + 0.15),
      Math.min(f.least, length * 0.13),
      f.most,
    );
    const to = air || met;
    const from = recorded(a.t);
    const free = (G / 8) * seconds ** 2;
    const top =
      !to && k === "driven" ? clamp(0.33 * free, 0.24, 1.04) : clamp(f.lift * free, f.low, f.high);
    const rise = Math.min(Math.max(0.35, top - 0.55 * (to + from)), 1.35 * free + 0.1);
    const hops: number[] = [];
    // Top sekerek gelir: her sekme öncekinin yarısı kadar sürer, sonuncusu alıcının önünde biter.
    let rest = arrive - touch;
    if (!to && rest > 0.05) {
      let hop = turf.first * clamp(0.34 * Math.sqrt((8 * rise) / G), 0.3, 1);
      while (rest > 0.12 && hops.length < 3) {
        if (rest < hop * 1.35) hop = rest;
        hops.push(hop);
        rest -= hop;
        hop *= turf.hop;
      }
    }
    return {
      kind: k,
      foot,
      bend: (Math.min(f.most, scale * peak) * (k === "trivela" ? foot : -foot)) / length,
      land: touch,
      reach,
      from,
      to,
      rise,
      hops,
      ...(bounces ? { keep: turf.keep, kick: turf.kick } : {}),
    };
  };

  // Çizgiler ve oyuncular: kavis topu dışarı taşımaz, gövdelerin içinden geçirmez.
  const cost = (l: Loft) => {
    let n = 0;
    const lane = { ...leg, loft: l };
    for (let i = 1; i < 24; i++) {
      const u = i / 24;
      const t = a.t + leg.travel * u;
      const s = legProgress(lane, u);
      const c = loftCurve(l, s);
      const px = x + dx * s - dz * c,
        pz = z + dz * s + dx * c;
      const out = (v: number, edge: number, p: number, q: number) =>
        Math.max(0, Math.abs(v) - Math.max(edge - 0.2, Math.abs(p), Math.abs(q)));
      n += 40 * Math.min(1, 3 * (out(px, HX, x, x + dx) + out(pz, HZ, z, z + dz)));
      const h = loftHeight(lane, t);
      if (h > 1.95) continue;
      const k = Math.min(frames.length - 2, Math.floor(t / interval));
      const w = t / interval - k;
      for (const team of ["home", "away"] as const)
        for (let slot = 0; slot < 11; slot++) {
          if ([a.who, b.who].some((p) => p?.side === team && p.slot === slot)) continue;
          const p = frames[k]![team],
            q = frames[k + 1]![team];
          const ax = (p[2 * slot]! + (q[2 * slot]! - p[2 * slot]!) * w) / 10 - HX,
            az = (p[2 * slot + 1]! + (q[2 * slot + 1]! - p[2 * slot + 1]!) * w) / 10 - HZ;
          if (Math.hypot(ax - px, az - pz) < 0.5) n += 3;
        }
    }
    return n;
  };
  const options: Loft[] = [];
  const offer = (k: CrossKind, foot = footOf(k)) => {
    for (const scale of [1, 0.8, 1.2, 0.62]) options.push(make(k, foot, scale));
  };
  offer(kind);
  // Alçak topun yolu kapalıysa kaldır, çizgiye sığmayan falsoyu öbür ayakla kullan.
  if (kind === "cutback" || kind === "driven") {
    offer("outswing");
    offer("inswing");
  } else if (kind === "inswing") offer("outswing");
  else if (kind === "outswing") offer("inswing");
  else offer(kind, -footOf(kind));
  options.push(make(kind, footOf(kind), 0.3), make(kind, footOf(kind), 0.1));
  let best = options[0]!,
    least = Infinity;
  options.forEach((l, i) => {
    const n = cost(l) + 0.12 * i;
    if (n < least) {
      least = n;
      best = l;
    }
  });
  kind = best.kind;
  return best;
}

/** Vuran oyuncunun duruşu: şut iskeletinin ortaya göre ayarı. */
export function crossPlan(l: Loft, speed: number): StrikePlan {
  const { base, style } = SWINGS[l.kind];
  const run = clamp(speed / 7, 0, 1);
  return {
    ...style,
    kind: base,
    run,
    hurry: 0.2 * run,
    bank: 0,
    bend: l.bend,
    plantWidth: style.plantWidth + 0.018 * run,
    plantBack: style.plantBack - 0.012 * run,
  };
}

/** Uçuşun çıkıştaki yatay açısı: gövde, topun ilk gideceği yöne döner. */
export function loftYaw(leg: Leg) {
  const l = leg.loft!;
  const dx = leg.b.x - leg.a.x,
    dz = leg.b.y - leg.a.y;
  const k = loftCurve(l, 0.02) / 0.02;
  return Math.atan2(dx - k * dz, dz + k * dx);
}

/** Şut gibi tam adımlarla vurulan hareketler: şutlar ve havadan ortalar. */
export const fullSwing = (a: ClipAction) => !!a.target || (!!a.loft && !!a.approachPlan);
