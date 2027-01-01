import { goalReaction } from "./goal-reaction";
import type { Cheer } from "./cheer";
import {
  matchPeriods,
  PITCH_LENGTH,
  PITCH_WIDTH,
  type MatchEvent,
  type MatchLineups,
  type PositionFrame,
  type Side,
} from "@kagz/shared";
import { interpolateFrame, lineupsAt, sidesSwapped } from "../match/replay";
import { mateCheer, scorerCheer } from "./cheer";
import type { ClipAction } from "./clip";
import { toWorld } from "./clip";
import type { Hold } from "./staging";

/**
 * Canlı maçta gol sevinci (Burak, 2026-12-22): kayıtta takım golden sonra doğruca santraya
 * dönüyordu. Golcü köşeye koşar, arkadaşları çevresinde toplanır, sonra herkes kayıttaki yerine
 * döner. Yalnızca görüntüdür; santra saati ve kayıt değişmez. Gol tekrarının kendi sevinci ayrıdır
 * (scene.ts › celebrationGather). Ölçüler desimetre, saatler maç saniyesi.
 */

/** Koşu hızı (dm/sn) ve golden sonra sevincin en geç bittiği an (sn). */
const RUN = 58;
const BACK = 40;
const LAST = 46;
/** Santraya bundan az kaldıysa (devre biterken) sevinç kurulmaz. */
const SHORTEST = 30;
/** Golcünün köşeye doğru en çok koştuğu yol. */
const FARTHEST = 300;
/** Geride kalan (koşuya katılmayan) oyuncu sayısı. */
const STAY = 2;
/** Maç 3 kat hızlı oynar: hareket bu kadar yavaşlatılınca ekranda gerçek hızında görünür. */
const SLOW = 2.6;
const CHEER_SECONDS = 4.6;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export interface Party {
  /** Gol anı, takımın toplandığı ve dağılmaya başladığı an. */
  t: number;
  gathered: number;
  until: number;
  side: Side;
  slot: number;
  /** Golcünün sevindiği yer. */
  x: number;
  y: number;
  members: { slot: number; at: number; /** Golcüye sarılacak kadar yakın. */ near: boolean }[];
  seq: number;
  reaction?: Cheer;
  /** Kameranın durduğu yan (`y` yönünün işareti): ikinci yarıda saha çevrilir. */
  front: 1 | -1;
}

export function goalParties(
  frames: PositionFrame[],
  interval: number,
  events: readonly MatchEvent[],
  lineups: MatchLineups | null,
): { parties: Party[]; holds: Hold[] } {
  const parties: Party[] = [];
  const holds: Hold[] = [];
  const periods = matchPeriods(events as MatchEvent[]);
  const end = (frames.length - 1) * interval;
  const at = (t: number) => interpolateFrame(frames, clamp(t, 0, end), interval)!;
  events.forEach((e, i) => {
    if (e.type !== "goal" || !e.side || !lineups || e.t > end) return;
    const next = events
      .slice(i + 1)
      .find((v) => v.type === "kickoff" || v.type === "halfTime" || v.type === "fullTime");
    const room = next ? next.t - e.t : 80;
    if (room < SHORTEST) return;
    const reaction = goalReaction(events, i);
    // Geri dönüşte köşeye koşmak ve santraya geç kalmak yerine yerinde çağrı.
    if (reaction === "rally") return;
    const side = e.side;
    const now = at(e.t);
    const team = now[side];
    const spot = (f: PositionFrame, slot: number): [number, number] => [
      f[side][2 * slot]!,
      f[side][2 * slot + 1]!,
    ];
    const far = (slot: number, x: number, y: number) =>
      Math.hypot(team[2 * slot]! - x, team[2 * slot + 1]! - y);
    const on = lineupsAt(lineups, events as MatchEvent[], i)?.[side] ?? [];
    const sent = new Set(
      events
        .slice(0, i)
        .filter((v) => v.type === "redCard" && v.side === side)
        .map((v) => v.playerId),
    );
    const outfield = Array.from({ length: Math.min(11, team.length / 2) }, (_, k) => k).filter(
      (k) => k > 0 && !sent.has(on.find((p) => p.slot === k)?.playerId ?? ""),
    );
    // Kendi kalesine golde topa en yakın hücumcu sevinir.
    const own = events[i - 1]?.type === "ownGoal";
    const named = own ? undefined : on.find((p) => p.playerId === e.playerId)?.slot;
    const slot =
      named && outfield.includes(named)
        ? named
        : outfield.reduce((a, b) => (far(b, ...now.ball) < far(a, ...now.ball) ? b : a));
    const toward = sidesSwapped(e.t, periods) ? -1 : 1;
    // Vurduğu yandaki köşe; ortadan vurduysa golün sırası seçer.
    const start = at(e.t + 0.6);
    const [sx, sy] = spot(start, slot);
    const low = Math.abs(sy - PITCH_WIDTH / 2) < 50 ? e.seq % 2 === 0 : sy < PITCH_WIDTH / 2;
    const cx = side === "home" ? PITCH_LENGTH - 62 : 62;
    const cy = low ? 58 : PITCH_WIDTH - 58;
    const way = Math.max(1, Math.hypot(cx - sx, cy - sy));
    const until = e.t + Math.min(LAST, room - 26);
    // Devre bitiyorsa vakit kısadır: yalnızca yetişebileceği kadar koşar.
    const go = Math.min(way, FARTHEST, ((until - e.t - 4) * RUN) / 1.4);
    const x = sx + ((cx - sx) / way) * go;
    const y = sy + ((cy - sy) / way) * go;
    const join = (who: number, px: number, py: number, wait: number) => {
      const from0 = e.t + wait;
      // Kayıttaki yolu da sürer: varış anı koşu hızına göre birkaç adımda bulunur.
      let from = from0 + 1.2;
      for (let n = 0; n < 4; n++) {
        const [rx, ry] = spot(at(from), who);
        const [ax, ay] = spot(at(from0), who);
        from = from0 + Math.max(1.2, (1.4 * Math.hypot(px - ax, py - ay)) / RUN);
        if (Math.hypot(rx - ax, ry - ay) < 1) break;
      }
      if (from > until - 3) return null;
      const [rx, ry] = spot(at(from), who);
      const leave = until + (who % 4) * 0.7;
      const [bx, by] = spot(at(leave + 12), who);
      holds.push({
        side,
        slot: who,
        start: from0,
        from,
        until: leave,
        end: Math.min(
          e.t + room - 2,
          leave + Math.max(6, (1.5 * Math.hypot(bx - px, by - py)) / BACK),
        ),
        x: px,
        y: py,
        dx: px - rx,
        dy: py - ry,
        slideX: 0,
        slideY: 0,
      });
      return from;
    };
    const arrived = join(slot, x, y, 0.6) ?? until - 3;
    const mates = outfield
      .filter((k) => k !== slot)
      .sort((a, b) => far(a, x, y) - far(b, x, y))
      .slice(0, Math.max(0, outfield.length - 1 - STAY));
    const members = mates.flatMap((k, n) => {
      // Kamera tarafı açık kalır: golcünün yüzü görünür. Arkadakiler ikinci sıradadır.
      const front = n < 4;
      const count = front ? Math.min(4, mates.length) : mates.length - 4;
      const place = count > 1 ? (front ? n : n - 4) / (count - 1) : 0.5;
      const angle = Math.PI * (front ? -0.08 + 1.16 * place : 0.12 + 0.76 * place);
      // Ortadaki iki arkadaşı golcüye sarılır, yanlardakiler bir adım açıkta.
      const near = front && (n === 1 || n === 2) && count === 4;
      const spread = reaction === "wings" || reaction === "surge";
      const r = near ? (spread ? 10.5 : 6.4) : front ? (spread ? 17 : 13) : 21;
      const px = clamp(x + Math.cos(angle) * r, 6, PITCH_LENGTH - 6);
      const py = clamp(y - toward * Math.sin(angle) * r, 6, PITCH_WIDTH - 6);
      const at = join(k, px, py, 0.68 + 0.13 * n + 0.08 * (k % 3));
      return at === null ? [] : [{ slot: k, at, near }];
    });
    parties.push({
      t: e.t,
      gathered: Math.max(arrived, members[2]?.at ?? arrived),
      until,
      side,
      slot,
      x,
      y,
      members,
      seq: e.seq,
      reaction,
      front: toward,
    });
  });
  return { parties, holds };
}

/** Toplanan oyuncuların sevinç hareketleri (`start`–`end` arasında görünenler). */
export function partyActions(parties: readonly Party[], start: number, end: number): ClipAction[] {
  const out: ClipAction[] = [];
  const duration = CHEER_SECONDS * SLOW;
  for (const p of parties) {
    if (p.until < start || p.t > end) continue;
    const [cx, cz] = toWorld(p.x, p.y);
    const all = [{ slot: p.slot, at: p.t, near: false }, ...p.members];
    const arrived = Math.min(...p.members.map((m) => m.at), p.gathered);
    all.forEach((m, n) => {
      const first = n
        ? m.near
          ? Math.max(p.gathered - 0.25, m.at - 0.35)
          : m.at - 0.4
        : arrived - 0.2;
      for (let k = 0, t = first; t < p.until - 3; k++, t += duration)
        out.push({
          t,
          side: p.side,
          slot: m.slot,
          kind: "celebrate",
          variant: p.seq + n + k,
          cheer: n
            ? k === 0 && p.reaction === "surge" && !m.near
              ? n % 2
                ? "leap"
                : "pump"
              : mateCheer(p.seq + 2 * n + k, m.near && k === 0)
            : ((k === 0 ? p.reaction : undefined) ?? scorerCheer(p.seq + k)),
          duration: Math.min(duration, p.until - t),
          // Golcü kameraya, arkadaşları golcüye bakar.
          toward: n ? { x: cx, z: cz } : { x: cx, z: cz + 12 * p.front },
        });
    });
  }
  return out;
}
