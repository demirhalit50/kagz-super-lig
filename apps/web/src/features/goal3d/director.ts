import { matchPeriods, PITCH_WIDTH, type MatchEvent, type Side } from "@kagz/shared";
import { sidesSwapped } from "../match/replay";
import type { Flag } from "./assistants";
import type { Party } from "./party";
import type { FoulScene } from "./staging";
import type { Swap } from "./swaps";
import type { Wall } from "./wall";

/**
 * Yayın yönetmeni (Burak, 2026-12-22): canlı maçta "Yayın" açısında top oyundayken kamera topu
 * izler; oyun durunca kısa planlara keser: faul ve kart, kaçan büyük fırsat, gol sevinci, baraj
 * kurulan serbest vuruş. Kornerde ceza sahasını gören açıya kayar. Plan yalnızca maç saatinden
 * bulunur, geri sarınca da aynıdır. "Geniş" ve "Yakın" açılara dokunmaz. Maç saniyesi, desimetre.
 */
export type Shot = {
  from: number;
  until: number;
} & (
  | { kind: "player"; side: Side; slot: number }
  | { kind: "party"; side: Side; slot: number }
  | { kind: "foul" | "sub"; x: number; y: number }
  | { kind: "freeKick"; x: number; y: number; goalX: number }
  | { kind: "flag"; who: 0 | 1 }
  | { kind: "corner" | "cornerKick"; x: number; y: number; kick: number }
);

interface Piece {
  from: number;
  kick: number;
  x: number;
  y: number;
}

/** Kaçan şut bu xG'nin üstündeyse vuran yakından gösterilir. */
const BIG_CHANCE = 0.12;

export function shotList(
  events: readonly MatchEvent[],
  fouls: readonly FoulScene[],
  parties: readonly Party[],
  walls: readonly Wall[],
  pieces: readonly Piece[],
  swaps: readonly Swap[],
  flags: readonly Flag[],
  slotOf: (index: number, side: Side, playerId: string | null) => number | undefined,
): Shot[] {
  const shots: Shot[] = [];
  const periods = matchPeriods(events as MatchEvent[]);
  for (const p of parties) {
    const party = { kind: "party" as const, side: p.side, slot: p.slot };
    const from = p.t + 3;
    const until = p.until + 1.5;
    if (until - from < 34) {
      shots.push({ ...party, from, until });
      continue;
    }
    // Sevincin ortasında kısa bir plan gol yiyen kaleciye.
    const cut = p.t + 25;
    const keeper: Side = p.side === "home" ? "away" : "home";
    shots.push({ ...party, from, until: cut });
    shots.push({ kind: "player", from: cut, until: cut + 5, side: keeper, slot: 0 });
    shots.push({ ...party, from: cut + 5, until });
  }
  for (const f of fouls) {
    // Düşüş geniş açıda görünür; oyuncu yerdeyken yaklaşılır, kart çıkınca biraz daha kalınır.
    const until = Math.min(f.t + (f.card ? 9.5 : 6.5), f.resume - 5);
    if (until - f.t > 4) shots.push({ kind: "foul", from: f.t + 1.1, until, x: f.x, y: f.y });
  }
  for (const w of walls)
    if (w.direct)
      shots.push({
        kind: "freeKick",
        from: w.kick - 6,
        until: w.over?.end ?? w.kick + 1.2,
        x: w.ballX,
        y: w.ballY,
        goalX: w.side === "away" ? 1050 : 0,
      });
  events.forEach((e, i) => {
    if (e.type === "corner") {
      const piece = pieces.find((p) => p.kick > e.t - 0.5 && p.kick < e.t + 40);
      if (!piece) return;
      const { x, y, kick } = piece;
      const from = Math.max(e.t + 1.5, kick - 12);
      // Yakın köşede atan geniş açıda kadraj dışında kalır: önce onun arkasından gösterilir.
      const near = y > PITCH_WIDTH / 2 !== sidesSwapped(kick, periods);
      const corner = { kind: "corner" as const, x, y, kick };
      if (near && kick - from > 3) {
        const start = Math.max(from, kick - 6);
        shots.push({ ...corner, from, until: start });
        shots.push({ ...corner, kind: "cornerKick", from: start, until: kick + 0.3 });
        shots.push({ ...corner, from: kick + 0.3, until: kick + 3.2 });
      } else shots.push({ ...corner, from, until: kick + 3.2 });
      return;
    }
    if (e.type !== "shot" || !e.side || (e.xg ?? 0) < BIG_CHANCE) return;
    const result = events[i + 1];
    // Yalnızca oyun durduysa: aut ya da korner. Dönen topta oyun sürer, kamera kesmez.
    const next = events[i + 2];
    const dead = result?.type === "miss" || next?.type === "corner";
    if (!result || !dead || (next && next.t - result.t < 7 && next.type !== "corner")) return;
    const slot = slotOf(i, e.side, e.playerId);
    if (slot === undefined) return;
    shots.push({
      kind: "player",
      from: result.t + 1.4,
      until: result.t + 6,
      side: e.side,
      slot,
    });
  });
  // Ofsaytta bayrağı kaldıran yan hakeme kısa bir plan.
  for (const f of flags)
    if (f.kind === "up")
      shots.push({ kind: "flag", from: f.from + 0.5, until: f.from + 4.6, who: f.who });
  // Değişiklik planı yalnızca boş yere girer: faul, korner ve sevinç önceliklidir.
  for (const s of swaps) {
    if (!s.walk) continue;
    let from = s.t + 0.2;
    for (const v of shots) if (v.from < from + 3 && v.until > from) from = v.until;
    const next = Math.min(...shots.filter((v) => v.from >= from).map((v) => v.from));
    const until = Math.min(from + 7.5, s.t + 10, next);
    if (until - from > 3) shots.push({ kind: "sub", from, until, x: s.walk.x, y: s.walk.line });
  }
  shots.sort((a, b) => a.from - b.from);
  // Planlar çakışmaz: sonraki başlayınca önceki biter. Çok kısalan plan atlanır.
  return shots
    .map((s, i) => {
      const next = shots[i + 1];
      return next && next.from < s.until ? { ...s, until: next.from } : s;
    })
    .filter((s) => s.until - s.from > 1.8);
}

export function shotAt(shots: readonly Shot[], t: number): Shot | undefined {
  let lo = 0;
  let hi = shots.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (shots[mid]!.until <= t) lo = mid + 1;
    else hi = mid;
  }
  const s = shots[lo];
  return s && s.from <= t ? s : undefined;
}

export interface View {
  pos: [number, number, number];
  look: [number, number, number];
  /** Dikey görüş açısı (derece, 16:9'da). */
  fov: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const smooth = (a: number, b: number, v: number) => {
  const u = clamp((v - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};
/** Kamera sahanın kendi yanında kalır: tribünün (44 m) önünde. */
const RAIL = 40.5;

/**
 * Planın kamerası, dünya ölçüsünde (m). `x`, `z`: odak; `sign`: takımlar yer değiştirdiyse −1.
 */
export function shotView(shot: Shot, t: number, x: number, z: number, sign: number): View {
  const age = t - shot.from;
  if (shot.kind === "corner") {
    // Yüksekten ceza sahasına: top gelirken kale önüne yaklaşır.
    const end = Math.sign(x) || 1;
    const close = smooth(shot.kick - 1, shot.kick + 0.9, t);
    const mix = (a: number, b: number) => a + (b - a) * close;
    return z > 0
      ? {
          pos: [end * mix(29, 32), mix(13, 10.5), mix(38, 31)],
          look: [end * 45, mix(0.6, 1), mix(4, 1)],
          fov: mix(36, 32),
        }
      : {
          pos: [end * mix(29, 33), mix(12.5, 10), mix(25, 22)],
          look: [end * mix(44.5, 45.5), mix(0.4, 1), mix(-9, -1)],
          fov: mix(39, 32),
        };
  }
  if (shot.kind === "cornerKick") {
    // Köşenin arkasından: atan önde, ceza sahası karşısında.
    const end = Math.sign(x) || 1;
    return { pos: [end * 58.6, 4.1, 41.6], look: [end * 47, 0.2, 13], fov: 40 };
  }
  if (shot.kind === "freeKick") {
    // Vuranın arkasından: baraj ve kale aynı karede.
    const goal = (sign * (shot.goalX - 525)) / 10;
    const d = Math.hypot(goal - x, z);
    const ux = (goal - x) / d;
    const uz = -z / d;
    const side = z > 0 ? 1 : -1;
    const px = x - ux * 8.6 - uz * 2.6 * side;
    const pz = z - uz * 8.6 + ux * 2.6 * side;
    return {
      pos: [px, 3.1, clamp(pz, -RAIL, RAIL)],
      look: [x + ux * 11, 1.25, z + uz * 11],
      fov: 36,
    };
  }
  if (shot.kind === "flag") {
    // Sahanın içinden çizgiye bakar; bayrak kadrajın üstüne sığar.
    const inward = z > 0 ? -1 : 1;
    return { pos: [x + 2.2, 1.9, z + inward * 8.6], look: [x, 1.5, z], fov: 29 };
  }
  if (shot.kind === "sub") {
    // Saha içinden kenara: tabela, bekleyen ve çıkan oyuncu bir arada.
    const pan = 0.12 * (age - 3);
    return { pos: [x - 3.4 + pan, 2.3, z + 11], look: [x + 0.7, 1.25, z], fov: 34 };
  }
  // Göz hizasının üstünden, yavaşça kayarak.
  const drift = (shot.kind === "party" ? 0.16 : 0.3) * (age - 3);
  const [back, height, fov, aim] =
    shot.kind === "party"
      ? [11.5, 3.1, 31, 0.95]
      : shot.kind === "foul"
        ? [11.5, 3.6, 31, 0.7]
        : [8.5, 2.1, 27, 1.15];
  const cz = Math.min(RAIL, z + back);
  // Yakın çizgide geri gidecek yer yoksa yandan bakılır, uzaklık değişmez.
  const lateral = Math.sqrt(Math.max(4, back * back - (cz - z) ** 2)) * (x > 0 ? -1 : 1);
  const px = clamp(x + (cz - z < back - 0.1 ? lateral : 2.4 * (x > 0 ? -1 : 1)) + drift, -57, 57);
  return { pos: [px, height, cz], look: [x, aim, z], fov };
}

/** Atakta yaklaşma: orta sahada 1, ceza sahası önünde en yakın (kamera uzaklığı katsayısı). */
export function attackZoom(x: number): number {
  return 0.86 - 0.2 * smooth(12, 38, Math.abs(x));
}
