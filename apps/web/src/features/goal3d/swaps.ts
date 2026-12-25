import {
  PITCH_LENGTH,
  PITCH_WIDTH,
  matchPeriods,
  type MatchEvent,
  type MatchLineups,
  type PositionFrame,
  type Side,
} from "@kagz/shared";
import { interpolateFrame, lineupsAt, sidesSwapped } from "../match/replay";
import type { Care } from "./care";
import type { Hold } from "./staging";

/**
 * Oyuncu değişikliği (Burak, 2026-12-22): kayıtta değişiklik oyun sürerken bir anda oluyordu.
 * Görüntüde oyunun ilk durduğu ana bekler: giren kenarda hazırlanır, dördüncü hakem tabelayı
 * kaldırır, çıkan kenara koşar, giren yerine koşar. O ana kadar sahada eski oyuncu görünür; olay
 * saati, kadro ve kayıt değişmez. Desimetre ve maç saniyesi.
 */

type Entry = MatchLineups["home"][number];

export interface Swap {
  side: Side;
  slot: number;
  /** Motorun değişikliği yaptığı an. */
  asked: number;
  /** Görüntüde yer değiştirdikleri an. */
  t: number;
  before: Entry;
  after: Entry;
  /** Kenardaki yer; duran top bulunamadıysa yok (oyuncu eskisi gibi anında değişir). */
  walk?: {
    x: number;
    /** Çizginin dışı ve kulübe tarafı. */
    line: number;
    bench: number;
    fromX: number;
    fromY: number;
    /** Çıkanın geldiği yan (x yönünün işareti). */
    from: 1 | -1;
    /** Çıkanın çizgiye, girenin yerine vardığı an. */
    out: number;
    settled: number;
  };
}

/** Değişiklik en çok bu kadar bekler (sn). */
const PATIENCE = 100;
/** Girenin kenarda, tabelanın havada göründüğü süreler (yer değiştirmeden önce). */
const READY = 7;
const OUT_PACE = 48;
const IN_PACE = 62;
/** Bu olaylardan biri girenin adınaysa sahnede artık o görünmelidir. */
const NAMED = new Set<MatchEvent["type"]>([
  "goal",
  "shot",
  "foul",
  "yellowCard",
  "redCard",
  "save",
]);

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const smooth = (a: number, b: number, v: number) => {
  const u = clamp((v - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};

export function planSwaps(
  frames: PositionFrame[],
  interval: number,
  events: readonly MatchEvent[],
  lineups: MatchLineups | null,
  busy: readonly Hold[],
  cares: readonly Care[] = [],
): { swaps: Swap[]; holds: Hold[] } {
  const swaps: Swap[] = [];
  const holds: Hold[] = [];
  if (!lineups?.bench) return { swaps, holds };
  const periods = matchPeriods(events as MatchEvent[]);
  const last = (frames.length - 1) * interval;
  const at = (t: number) => interpolateFrame(frames, clamp(t, 0, last), interval)!;
  events.forEach((e, i) => {
    if (e.type !== "substitution" || !e.side || e.t > last) return;
    const side = e.side;
    const old = lineupsAt(lineups, events as MatchEvent[], i)?.[side];
    const slot = old?.findIndex((p) => p.playerId === e.targetPlayerId) ?? -1;
    const before = old?.[slot];
    const after = lineupsAt(lineups, events as MatchEvent[], i + 1)?.[side][slot];
    if (!before || !after || after.playerId !== e.playerId) return;
    const stop = events
      .slice(i + 1)
      .find(
        (v) =>
          v.type === "halfTime" ||
          v.type === "fullTime" ||
          (v.type === "substitution" && v.targetPlayerId === e.playerId) ||
          (NAMED.has(v.type) && (v.playerId === e.playerId || v.targetPlayerId === e.playerId)),
      );
    const deadline = Math.min(e.t + PATIENCE, stop ? Math.max(e.t, stop.t - 1.5) : Infinity);
    const together = swaps.filter((s) => s.walk && s.side === side && s.asked > e.t - 1).length;
    const spot = (f: PositionFrame): [number, number] => [
      f[side][2 * slot]!,
      f[side][2 * slot + 1]!,
    ];
    /** `t` anında başlarsa sahne: oyun duruyor, top bu oyuncuya gelmeden yerleşiyor mu? */
    const plan = (t: number): Swap["walk"] | null | "unknown" => {
      const [bx, by] = at(t).ball;
      for (let q = 0.5; q <= 9; q += 0.5) {
        const b = at(t + q).ball;
        if (Math.hypot(b[0] - bx, b[1] - by) > 8) return null;
      }
      const [fromX, fromY] = spot(at(t));
      const far = sidesSwapped(t, periods) ? 1 : 0;
      const sign = far ? 1 : -1;
      const line = far * PITCH_WIDTH + sign * 12;
      const x = clamp(fromX, PITCH_LENGTH / 2 - 70, PITCH_LENGTH / 2 + 70) + (together % 3) * 24;
      const out = t + Math.max(2, Math.hypot(x - fromX, line - fromY) / OUT_PACE);
      const target = spot(at(out + 5));
      const settled =
        out + Math.max(2.5, (1.5 * Math.hypot(target[0] - x, target[1] - line)) / IN_PACE);
      if (settled + 1 > last) return "unknown";
      for (let q = t - 1; q < settled + 1.5; q += 0.5) {
        const f = at(q);
        const [px, py] = spot(f);
        if (Math.hypot(px - f.ball[0], py - f.ball[1]) < 32) return null;
      }
      if (busy.some((h) => h.side === side && h.slot === slot && h.start < settled && h.end > t))
        return null;
      return {
        x,
        line,
        bench: far * PITCH_WIDTH + sign * 72,
        fromX,
        fromY,
        from: fromX < x ? -1 : 1,
        out,
        settled,
      };
    };
    const base = { side, slot, asked: e.t, before, after };
    // Sakatlanan zaten kenardadır: orada yer değiştirirler.
    const care = cares.find(
      (c) => c.side === side && c.slot === slot && Math.abs(c.resume - e.t) < 1.5,
    );
    if (care) {
      const far = sidesSwapped(e.t, periods) ? 1 : 0;
      const target = spot(at(Math.min(last, e.t + 6)));
      const out = e.t + 1.2;
      const from: 1 | -1 = care.lineX > care.benchX ? 1 : -1;
      const x = care.lineX - 22 * from;
      const line = care.lineY;
      const settled =
        out + Math.max(2.5, (1.5 * Math.hypot(target[0] - x, target[1] - line)) / IN_PACE);
      const [rx, ry] = spot(at(e.t));
      swaps.push({
        ...base,
        t: e.t,
        walk: {
          x,
          line,
          bench: far * PITCH_WIDTH + (far ? 72 : -72),
          fromX: care.lineX,
          fromY: line,
          from,
          out,
          settled,
        },
      });
      holds.push({
        side,
        slot,
        start: e.t - 0.001,
        from: e.t,
        until: out - 0.4,
        end: settled,
        x,
        y: line,
        dx: x - rx,
        dy: line - ry,
        slideX: 0,
        slideY: 0,
      });
      return;
    }
    // Kaleci değişikliği kaleyi boş bırakamaz: anında olur.
    for (let t = e.t; slot > 0 && t < deadline; t += 0.5) {
      const walk = plan(t);
      if (walk === "unknown" || t + 9 > last) {
        // Canlı yayında gerisi henüz gelmedi: eski oyuncu sahada, karar sonraki pakette.
        if (deadline > last - 25) {
          swaps.push({ ...base, t: Math.max(deadline, last) });
          return;
        }
        continue;
      }
      if (!walk) continue;
      swaps.push({ ...base, t, walk });
      const [rx, ry] = spot(at(t));
      holds.push({
        side,
        slot,
        start: t - 0.001,
        from: t,
        until: walk.out - 0.4,
        end: walk.settled,
        x: walk.x,
        y: walk.line,
        dx: walk.x - rx,
        dy: walk.line - ry,
        slideX: 0,
        slideY: 0,
      });
      return;
    }
    swaps.push({ ...base, t: slot > 0 ? deadline : e.t });
  });
  return { swaps, holds };
}

/** Sahnede o an bu yerde kim görünür (değişiklik sürüyorsa eski oyuncu). */
export function shownPlayer(
  swaps: readonly Swap[],
  t: number,
  side: Side,
  slot: number,
): Entry | undefined {
  for (const s of swaps)
    if (s.side === side && s.slot === slot && t >= s.asked && t < s.t) return s.before;
  return undefined;
}

export interface Extra {
  key: number;
  side: Side;
  player: Entry;
  x: number;
  y: number;
  lookX: number;
  lookY: number;
}

/** Kenarda bekleyen ve sahadan çıkan oyuncular. */
export function extrasAt(swaps: readonly Swap[], t: number): Extra[] {
  const out: Extra[] = [];
  swaps.forEach((s, key) => {
    const w = s.walk;
    if (!w || t < s.t - READY || t > w.out + 5) return;
    const middle = { lookX: w.x, lookY: PITCH_WIDTH / 2 };
    if (t < s.t) {
      const u = smooth(s.t - READY, s.t - READY + 3.2, t);
      out.push({
        key: 2 * key,
        side: s.side,
        player: s.after,
        x: w.x,
        y: w.bench + (w.line - w.bench) * u,
        ...middle,
      });
      return;
    }
    const run = smooth(s.t - 0.6, w.out, t);
    const base = smooth(s.t - 0.6, w.out, s.t);
    const u = (run - base) / (1 - base);
    const off = smooth(w.out, w.out + 5, t);
    out.push({
      key: 2 * key + 1,
      side: s.side,
      player: s.before,
      // Bekleyenle çakışmadan, geldiği yandan çıkar; tabela öteki yandadır.
      x: w.fromX + (w.x + 17 * w.from - w.fromX) * u,
      y: w.fromY + (w.line - w.fromY) * u + (w.bench - w.line) * off,
      ...middle,
    });
  });
  return out;
}

export interface BoardPose {
  x: number;
  y: number;
  lookX: number;
  lookY: number;
  /** Tabelanın havadaki ağırlığı (0–1). */
  raise: number;
  out: number | null;
  in: number | null;
}

/** Dördüncü hakem: değişiklikte kenara gelir, tabelayı kaldırır, iş bitince döner. */
export function boardAt(swaps: readonly Swap[], t: number): BoardPose | null {
  const s = swaps.find((v) => v.walk && t > v.t - READY && t < v.walk.out + 4);
  const w = s?.walk;
  if (!s || !w) return null;
  const come = smooth(s.t - READY, s.t - READY + 2.6, t) * (1 - smooth(w.out, w.out + 4, t));
  return {
    x: w.x - 19 * w.from,
    y: w.bench + (w.line - w.bench) * come,
    lookX: w.x - 19 * w.from,
    lookY: PITCH_WIDTH / 2,
    raise: smooth(s.t - 3.8, s.t - 3, t) * (1 - smooth(w.out - 1, w.out - 0.2, t)),
    out: s.before.shirtNumber ?? null,
    in: s.after.shirtNumber ?? null,
  };
}
