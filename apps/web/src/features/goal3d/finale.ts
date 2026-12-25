import {
  PITCH_LENGTH,
  PITCH_WIDTH,
  matchPeriods,
  type MatchEvent,
  type MatchLineups,
  type PositionFrame,
  type Side,
} from "@kagz/shared";
import { sidesSwapped } from "../match/replay";
import { fansCheer } from "./cheer";
import type { ClipAction } from "./clip";
import { toWorld } from "./clip";
import type { Signal } from "./intent";
import type { Hold } from "./staging";

/**
 * Maç sonu (Burak, 2026-12-22): kayıt son düdükte biter. Görüntü `FINALE_SECONDS` boyunca sürer:
 * kazanan sevinir, kaybedenlerin bir kısmı çöker; yakındaki rakipler tokalaşır; kazanan takım
 * kendi taraftarının önüne koşup kutlar. Beraberlikte yalnızca tokalaşma vardır. Skor ve kayıt
 * değişmez. Desimetre ve maç saniyesi (oynatma 3 kat hızlı).
 */
export const FINALE_SECONDS = 54;

/** Tokalaşan çift sayısı ve aralarındaki yarı uzaklık. */
const PAIRS = 4;
const ARM = 5.4;
const RUN = 74;
/** Tokalaşma ve taraftara koşu bu anlarda başlar (düdükten sonra). */
const GREET = 5;
const GREET_FOR = 7.5;
/** Kale çizgisine uzaklık: kazanan takım ceza sahasında, tribünün önünde dizilir. */
const FANS = 78;
const SLOW = 2.6;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export interface Mood {
  side: Side;
  slot: number;
  from: number;
  until: number;
  kind: Signal["kind"];
  /** Baktığı yer (kayıt ekseni). */
  x: number;
  y: number;
}

export interface Finale {
  t: number;
  winner: Side | null;
  moods: Mood[];
  /** Tokalaşan ilk çiftin ortası, çöken bir oyuncu, taraftarın önündeki yer. */
  greet?: { x: number; y: number; from: number; until: number };
  down?: { side: Side; slot: number };
  fans?: { x: number; y: number; from: number; slots: { slot: number; at: number }[]; side: Side };
}

export function planFinale(
  frames: PositionFrame[],
  interval: number,
  events: readonly MatchEvent[],
  lineups: MatchLineups | null,
): { finale: Finale | null; holds: Hold[] } {
  const holds: Hold[] = [];
  const over = events.filter((e) => e.type === "fullTime").at(-1);
  const last = frames.at(-1);
  if (!over || !lineups || !last || over.t > (frames.length - 1) * interval + interval)
    return { finale: null, holds };
  const t = over.t;
  const score = { home: 0, away: 0 };
  const sent = { home: new Set<number>(), away: new Set<number>() };
  for (const e of events) {
    if (e.type === "goal" && e.side) score[e.side]++;
    if (e.type === "redCard" && e.side) {
      const slot = lineups[e.side].find((p) => p.playerId === e.playerId)?.slot;
      if (slot !== undefined) sent[e.side].add(slot);
    }
  }
  const winner: Side | null =
    score.home === score.away ? null : score.home > score.away ? "home" : "away";
  const first: Side = winner ?? "home";
  const second: Side = first === "home" ? "away" : "home";
  const at = (side: Side, slot: number): [number, number] => [
    last[side][2 * slot]!,
    last[side][2 * slot + 1]!,
  ];
  const on = (side: Side) =>
    Array.from({ length: 11 }, (_, k) => k).filter((k) => !sent[side].has(k));
  const swapped = sidesSwapped(t, matchPeriods(events as MatchEvent[]));
  // Çöken ve üzülen oyuncunun yüzü kameraya dönüktür.
  const front = swapped ? -90 : 90;
  const moods: Mood[] = [];
  /** `from` anında yola çıkar, yürüyüş ya da koşuyla varır. */
  const go = (
    side: Side,
    slot: number,
    x: number,
    y: number,
    from: number,
    pace: number,
    until: number,
    end: number,
  ) => {
    const [rx, ry] = at(side, slot);
    const prev = holds.filter((h) => h.side === side && h.slot === slot).at(-1);
    const [sx, sy] = prev ? [prev.x, prev.y] : [rx, ry];
    const there = from + Math.max(1.2, (1.5 * Math.hypot(x - sx, y - sy)) / pace);
    if (prev) prev.end = Math.max(prev.until + 0.5, there);
    holds.push({
      side,
      slot,
      start: from,
      from: there,
      until: Math.max(until, there + 1),
      end: Math.max(end, there + 2),
      x,
      y,
      dx: x - rx,
      dy: y - ry,
      slideX: 0,
      slideY: 0,
    });
    return there;
  };

  // Birbirine en yakın rakipler; çiftler ayrı yerlerde.
  const pairs: { a: number; b: number; x: number; y: number; d: number }[] = [];
  for (const a of on(first))
    for (const b of on(second)) {
      if (!a || !b) continue;
      const [ax, ay] = at(first, a);
      const [bx, by] = at(second, b);
      pairs.push({ a, b, x: (ax + bx) / 2, y: (ay + by) / 2, d: Math.hypot(ax - bx, ay - by) });
    }
  pairs.sort((p, q) => p.d - q.d);
  const chosen: typeof pairs = [];
  for (const p of pairs) {
    if (chosen.length >= PAIRS || p.d > 260) break;
    if (chosen.some((q) => q.a === p.a || q.b === p.b || Math.hypot(q.x - p.x, q.y - p.y) < 34))
      continue;
    chosen.push(p);
  }
  let greet: Finale["greet"];
  const met = new Map<number, number>();
  for (const p of chosen) {
    const x = clamp(p.x, 40, PITCH_LENGTH - 40);
    const y = clamp(p.y, 30, PITCH_WIDTH - 30);
    // Yan yana gelirler: kamera ikisinin arasındaki eli görür.
    const sign = at(first, p.a)[0] <= at(second, p.b)[0] ? 1 : -1;
    const from = t + GREET;
    const a = go(first, p.a, x - sign * ARM, y, from, 38, 0, 0);
    const b = go(second, p.b, x + sign * ARM, y, from, 38, 0, 0);
    const ready = Math.max(a, b);
    const until = ready + GREET_FOR;
    for (const h of holds.slice(-2)) {
      h.until = until;
      h.end = t + FINALE_SECONDS + 30;
    }
    met.set(p.a, until);
    moods.push({
      side: first,
      slot: p.a,
      from: ready - 0.6,
      until,
      kind: "shake",
      x: x + sign * 90,
      y,
    });
    moods.push({
      side: second,
      slot: p.b,
      from: ready - 0.6,
      until,
      kind: "shake",
      x: x - sign * 90,
      y,
    });
    if (!greet) greet = { x, y, from: ready - 1.2, until };
  }

  const finale: Finale = { t, winner, moods, ...(greet ? { greet } : {}) };
  if (!winner) return { finale, holds };

  // Kaybeden: tokalaşmayanların üçü çöker, kalanlar başı önde bekler.
  const crushed = on(second).filter((k) => !chosen.some((p) => p.b === k));
  crushed.forEach((slot, n) => {
    const [x, y] = at(second, slot);
    const kneel = n % 2 === 0 && n < 8;
    moods.push({
      side: second,
      slot,
      from: t + 0.8 + 0.4 * n,
      until: t + FINALE_SECONDS + 5,
      kind: kneel ? "kneel" : "regret",
      x,
      y: y + front,
    });
    holds.push({
      side: second,
      slot,
      start: t,
      from: t + 0.5,
      until: t + FINALE_SECONDS + 5,
      end: t + FINALE_SECONDS + 6,
      x,
      y,
      dx: 0,
      dy: 0,
      slideX: 0,
      slideY: 0,
    });
    // Kaleci tek başına değil, sahadaki biri gösterilir.
    if (kneel && (!finale.down || !finale.down.slot)) finale.down = { side: second, slot };
  });
  for (const p of chosen)
    moods.push({
      side: second,
      slot: p.b,
      from: met.get(p.a)! + 0.6,
      until: t + FINALE_SECONDS + 5,
      kind: "regret",
      x: p.x,
      y: p.y + front,
    });

  // Kazanan: önce olduğu yerde kollar havada, sonra kendi taraftarının önüne.
  // Ev sahibinin taraftarı dünyada hep -x kale arkasında (stands.ts).
  const left = (winner === "home") !== swapped;
  const x = left ? FANS : PITCH_LENGTH - FANS;
  const team = on(winner).sort((a, b) => at(winner, a)[1] - at(winner, b)[1]);
  const slots = team.map((slot, n) => {
    const y = PITCH_WIDTH / 2 + (n - (team.length - 1) / 2) * 13;
    const leave = (met.get(slot) ?? t + 6 + (n % 3) * 0.5) + 0.3;
    if (!met.has(slot)) {
      const [px, py] = at(winner, slot);
      moods.push({
        side: winner,
        slot,
        from: t + 0.3 + 0.25 * (n % 4),
        until: leave,
        kind: "raise",
        x: px,
        y: py + front,
      });
    }
    const there = go(
      winner,
      slot,
      x + (n % 2 ? 6 : 0) * (left ? 1 : -1),
      y,
      leave,
      RUN,
      t + FINALE_SECONDS + 5,
      t + FINALE_SECONDS + 6,
    );
    return { slot, at: there };
  });
  // Kaybeden kaleci o kaledeyse kutlamanın içinde kalmaz: ceza sahası dışına yürür.
  const keeper = at(second, 0);
  if (Math.abs(keeper[0] - x) < 130) {
    const own = holds.find((h) => h.side === second && h.slot === 0);
    if (own) own.until = t + 9;
    for (const m of moods)
      if (m.side === second && m.slot === 0) {
        m.kind = "regret";
        m.from = t + 1;
      }
    go(
      second,
      0,
      left ? 225 : PITCH_LENGTH - 225,
      180,
      t + 9,
      34,
      t + FINALE_SECONDS + 5,
      t + FINALE_SECONDS + 6,
    );
  }
  finale.fans = {
    x,
    y: PITCH_WIDTH / 2,
    from: Math.min(
      t + 36,
      slots.map((s) => s.at).sort((a, b) => a - b)[Math.floor(slots.length / 2)]!,
    ),
    slots,
    side: winner,
  };
  return { finale, holds };
}

/** Taraftarın önünde kutlama hareketleri. */
export function finaleActions(finale: Finale | null, start: number, end: number): ClipAction[] {
  const fans = finale?.fans;
  if (!finale || !fans || end < fans.from - 20) return [];
  const out: ClipAction[] = [];
  const duration = 4.6 * SLOW;
  const far = toWorld(fans.x < PITCH_LENGTH / 2 ? -200 : PITCH_LENGTH + 200, fans.y);
  for (const s of fans.slots)
    for (let k = 0, t = s.at - 0.3; t < finale.t + FINALE_SECONDS + 4; k++, t += duration)
      if (t < end && t + duration > start)
        out.push({
          t,
          side: fans.side,
          slot: s.slot,
          kind: "celebrate",
          variant: s.slot + k,
          cheer: fansCheer(s.slot + 2 * k),
          duration,
          toward: { x: far[0], z: far[1] },
        });
  return out;
}

/** O an bu oyuncunun duruşu ve baktığı yer. */
export function moodAt(
  finale: Finale | null,
  t: number,
  side: Side,
  slot: number,
): (Mood & { weight: number }) | undefined {
  if (!finale || t < finale.t) return undefined;
  const m = finale.moods.find(
    (v) => v.side === side && v.slot === slot && t > v.from && t < v.until,
  );
  if (!m) return undefined;
  const ease = (u: number) => clamp(u, 0, 1) ** 2 * (3 - 2 * clamp(u, 0, 1));
  return { ...m, weight: ease((t - m.from) / 0.8) * ease((m.until - t) / 0.6) };
}
