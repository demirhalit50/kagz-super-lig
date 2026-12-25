import { legProgress } from "./cross-kinds";
import {
  PITCH_LENGTH,
  PITCH_WIDTH,
  type MatchEvent,
  type MatchLineups,
  type PositionFrame,
  type Side,
} from "@kagz/shared";
import { interpolateFrame, lineupsAt } from "../match/replay";
import type { ClipAction } from "./clip";
import type { Leg } from "./play-track";
import type { Hold } from "./staging";

/**
 * Serbest vuruşta baraj (Burak, 2026-12-22): kayıtta savunma topun önünü boş bırakıyordu. Kaleye
 * yakın vuruşta 3–5, ortada 2 oyuncu 9,15 m'de yan yana dizilir, vuruşta zıplar; top barajın
 * üstünden aşar, bloklanan top barajda kalır. Yalnızca görüntüdür. Desimetre ve maç saniyesi.
 */

const DISTANCE = 95;
/** Omuz omuza: iki oyuncunun merkezleri arası. */
const SHOULDER = 7.4;
/** Kaleye bundan uzak vuruşta baraj kurulmaz. */
const RANGE = 360;
const RUN = 45;
/** Topun barajı aştığı yükseklik (m). */
const CLEAR = 2.55;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export interface Wall {
  /** Oyuncuların yürümeye başladığı, dizildiği an ve vuruş. */
  from: number;
  ready: number;
  kick: number;
  side: Side;
  slots: number[];
  /** Barajın ortası ve topun yeri. */
  x: number;
  y: number;
  ballX: number;
  ballY: number;
  /** Doğrudan şut mu (orta değil). */
  direct: boolean;
  /** Topun barajı geçtiği an ve uçuşun sonu (geçmiyorsa ya da bloklandıysa yok). */
  over?: { t: number; end: number };
}

/** Kaleye uzaklığa göre barajdaki oyuncu sayısı. */
export function wallSize(distance: number, direct: boolean): number {
  if (distance > RANGE || distance < 110) return 0;
  if (!direct) return 2;
  return distance < 215 ? 5 : distance < 265 ? 4 : 3;
}

export function freeKickWalls(
  frames: PositionFrame[],
  interval: number,
  events: readonly MatchEvent[],
  lineups: MatchLineups | null,
  legs: Leg[],
  pieces: readonly { from: number; kick: number; x: number; y: number }[],
): { walls: Wall[]; holds: Hold[] } {
  const walls: Wall[] = [];
  const holds: Hold[] = [];
  events.forEach((e, i) => {
    const play = events[i + 1];
    if (e.type !== "freeKick" || !e.side || !lineups) return;
    if (play?.type !== "shot" && play?.type !== "cross") return;
    const piece = pieces.find((p) => p.kick > e.t - 1 && p.kick < e.t + 8);
    if (!piece || piece.kick - piece.from < 5) return;
    const direct = play.type === "shot";
    const goalX = e.side === "home" ? PITCH_LENGTH : 0;
    const mid = PITCH_WIDTH / 2;
    const { x: bx, y: by, kick } = piece;
    const size = wallSize(Math.hypot(goalX - bx, mid - by), direct);
    if (!size) return;
    const side: Side = e.side === "home" ? "away" : "home";
    // Baraj yakın direği kapatır, kaleci uzak direği görür.
    const aim = mid + (by < mid ? -1 : 1) * Math.min(20, Math.abs(by - mid) * 0.25);
    const reach = Math.hypot(goalX - bx, aim - by);
    const ux = (goalX - bx) / reach;
    const uy = (aim - by) / reach;
    const x = bx + ux * DISTANCE;
    const y = by + uy * DISTANCE;
    const at = (t: number) =>
      interpolateFrame(frames, clamp(t, 0, (frames.length - 1) * interval), interval)!;
    const now = at(kick);
    const spot = (f: PositionFrame, slot: number): [number, number] => [
      f[side][2 * slot]!,
      f[side][2 * slot + 1]!,
    ];
    const on = lineupsAt(lineups, events as MatchEvent[], i)?.[side] ?? [];
    const sent = new Set(
      events
        .slice(0, i)
        .filter((v) => v.type === "redCard" && v.side === side)
        .map((v) => v.playerId),
    );
    const result = events[i + 2];
    const blocker =
      direct && result?.type === "block"
        ? on.find((p) => p.playerId === result.playerId)?.slot
        : undefined;
    // Kaleye en yakın duran son iki savunmacı yerinde kalır; bloklayan hep barajdadır.
    const free = Array.from({ length: 11 }, (_, k) => k)
      .filter((k) => k > 0 && !sent.has(on.find((p) => p.slot === k)?.playerId ?? ""))
      .sort((a, b) => {
        const d = (k: number) => {
          if (k === blocker) return -1;
          const [px, py] = spot(now, k);
          return Math.hypot(px - x, py - y);
        };
        return d(a) - d(b);
      })
      .slice(0, size);
    // Birbirinin yolunu kesmeden: barajdaki sıra, geldikleri sıradır.
    const across = (k: number) => {
      const [px, py] = spot(at(piece.from + 2), k);
      return (px - x) * -uy + (py - y) * ux;
    };
    free.sort((a, b) => across(a) - across(b));
    const from = Math.max(piece.from + 1, kick - 18);
    let ready = from;
    const places = free.map((slot, n) => {
      const offset = (n - (free.length - 1) / 2) * SHOULDER;
      return { slot, x: x - uy * offset, y: y + ux * offset };
    });
    for (const p of places) {
      const [ax, ay] = spot(at(from), p.slot);
      const there = Math.min(
        kick - 1.2,
        from + Math.max(1.5, (1.5 * Math.hypot(p.x - ax, p.y - ay)) / RUN),
      );
      const [rx, ry] = spot(at(there), p.slot);
      ready = Math.max(ready, there);
      holds.push({
        side,
        slot: p.slot,
        start: from,
        from: there,
        until: kick + 0.9,
        end: kick + 4.2,
        x: p.x,
        y: p.y,
        dx: p.x - rx,
        dy: p.y - ry,
        slideX: 0,
        slideY: 0,
      });
    }
    const wall: Wall = {
      from,
      ready,
      kick,
      side,
      slots: free,
      x,
      y,
      ballX: bx,
      ballY: by,
      direct,
    };
    const k = legs.findIndex((l) => !l.fetch && Math.abs(l.a.t - kick) < 0.05);
    const leg = legs[k];
    if (leg) {
      const dx = leg.b.x - leg.a.x;
      const dy = leg.b.y - leg.a.y;
      const along = dx * ux + dy * uy;
      if (blocker !== undefined) {
        // Top bloklayanın göğsünde kalır ve oradan seker.
        const p = places.find((v) => v.slot === blocker)!;
        const next = legs[k + 1];
        const travel = clamp(DISTANCE / 210, 0.2, leg.travel);
        const hit = { ...leg.b, x: p.x - ux * 4, y: p.y - uy * 4, t: leg.a.t + travel };
        if (next && Math.hypot(next.a.x - leg.b.x, next.a.y - leg.b.y) < 6) {
          next.travel += next.a.t - hit.t;
          next.a = { ...next.a, x: hit.x, y: hit.y, t: hit.t };
        }
        leg.b = hit;
        leg.travel = travel;
      } else if (result?.type !== "block" && along > DISTANCE + 15) {
        // Uçuşun baraj hizasına vardığı an (`legSpot` ile aynı eğri).
        const want = DISTANCE / along;
        let lo = 0;
        let hi = 1;
        for (let n = 0; n < 18; n++) {
          const u = (lo + hi) / 2;
          if (legProgress(leg, u) < want) lo = u;
          else hi = u;
        }
        const side2 = Math.abs((dx * -uy + dy * ux) * want);
        if (side2 < (free.length / 2) * SHOULDER + 12)
          wall.over = { t: leg.a.t + lo * leg.travel, end: leg.a.t + leg.travel };
      }
    }
    walls.push(wall);
  });
  return { walls, holds };
}

/** Barajı aşan topun ek yüksekliği (m): baraj hizasında `CLEAR`, uçuşun iki ucunda sıfır. */
export function overWall(walls: readonly Wall[], t: number, height: (t: number) => number): number {
  for (const w of walls) {
    if (!w.over || t <= w.kick || t >= w.over.end) continue;
    const u = (t - w.kick) / (w.over.end - w.kick);
    const v = (w.over.t - w.kick) / (w.over.end - w.kick);
    const missing = CLEAR - height(w.over.t);
    if (missing <= 0) return 0;
    // Tepe barajın hemen ardında: yükselir, kaleye inerek gider.
    const arc = (s: number) => Math.sin(Math.PI * Math.min(1, s ** 0.75));
    return (missing * arc(u)) / Math.max(0.3, arc(v));
  }
  return 0;
}

/** Barajdakiler vuruşla birlikte zıplar. */
export function wallActions(walls: readonly Wall[], start: number, end: number): ClipAction[] {
  return walls
    .filter((w) => w.direct && w.kick > start - 2 && w.kick < end + 2)
    .flatMap((w) =>
      w.slots.map((slot, n) => ({
        t: w.kick - 0.12 + 0.05 * (n % 3),
        side: w.side,
        slot,
        kind: "wallJump" as const,
        variant: slot + n,
      })),
    );
}
