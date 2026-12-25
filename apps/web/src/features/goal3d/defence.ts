import { PITCH_LENGTH, PITCH_WIDTH, type PositionFrame, type Side } from "@kagz/shared";
import { ACTION_LEAD, toWorld, type ClipAction } from "./clip";
import type { DuelCue, planDuels } from "./duels";
import { playFrame } from "./play-track";
import type { Movement } from "./spacing";

/**
 * Savunma duruşu (Burak, 2026-12-23): topla kalesi arasındaki en yakın savunmacılar yan dönük ve
 * alçak karşılar (`jockey`), şut çizgisindekiler kendini siper eder (`block`), geçilen dönüp kovalar
 * (`chase`). Yalnızca konum kaydından ve hazır hareketlerden türetilir: kayıt, olay ve skor
 * değişmez, geri sarınca aynı görüntü gelir. Vücut `defence-pose.ts`'te kurulur.
 */
export interface GuardCue {
  kind: "jockey" | "block" | "chase";
  weight: number;
  /** Gövdenin döndüğü yön (dünya, rad). */
  yaw: number;
  /**
   * Karşılamada hangi ayağın önde olduğu (−1 sağ … 1 sol), siperde uzatılan bacak, kovalamada
   * dönülen yan.
   */
  side: number;
  /** Alçalma payı (0–1). */
  low: number;
  /** Siperde bacağın açılması (0–1). */
  reach?: number;
  /** Siper için şut çizgisine atılan adım (dünya, m). */
  dx?: number;
  dz?: number;
}
export type GuardCues = Record<Side, (GuardCue | undefined)[]>;

type Contacts = ReturnType<typeof planDuels>;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const ease = (a: number, b: number, x: number) => {
  const u = clamp((x - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};
const other = (side: Side): Side => (side === "home" ? "away" : "home");

/** Karşılama mesafesi (m): bundan yakında ikili mücadele pozu, bundan uzakta koşu sürer. */
const NEAR = 0.75;
const FAR = 11;
/** Hızlı koşan savunmacı önce koşar, yaklaşınca frenleyip yan adıma geçer (m/sn). */
const SLOW = 4.3;
const FAST = 6.2;

interface Block {
  side: Side;
  slot: number;
  kick: number;
  /** Topun savunmacının hizasına geldiği an. */
  arrive: number;
  foot: number;
  yaw: number;
  dx: number;
  dz: number;
  reach: number;
}

/**
 * Şuta siper olanlar: vuruş anında topla kale arasında, çizgiye 2,3 m'den yakın duran en çok üç
 * savunmacı. Bloklanan şutta çizgiye ve vurana en yakın olan topa kadar uzanır.
 */
export function shotBlocks(
  a: ClipAction,
  frames: PositionFrame[],
  interval: number,
  sentOff?: Movement["sentOff"],
  lineups?: Movement["lineups"],
): Block[] {
  if (!a.target || !a.launch) return [];
  const { x, z, dx, dz } = a.launch;
  const n = Math.hypot(dx, dz);
  if (n < 0.5) return [];
  const ux = dx / n;
  const uz = dz / n;
  const speed = Math.max(8, n / 0.4);
  const kick = a.t + ACTION_LEAD[a.kind];
  const frame = playFrame(frames, kick, interval);
  if (!frame) return [];
  const side = other(a.side);
  const found: { slot: number; along: number; off: number; score: number }[] = [];
  for (let slot = 1; 2 * slot + 1 < frame[side].length; slot++) {
    const id = lineups?.[side].find((p) => p.slot === slot)?.playerId;
    if (id && sentOff?.has(id)) continue;
    const [px, pz] = toWorld(frame[side][2 * slot]!, frame[side][2 * slot + 1]!);
    const along = (px - x) * ux + (pz - z) * uz;
    const off = (px - x) * -uz + (pz - z) * ux;
    if (along < 0.7 || along > 9 || Math.abs(off) > (a.target.block ? 3.2 : 2.3)) continue;
    found.push({ slot, along, off, score: Math.abs(off) + 0.18 * along });
  }
  found.sort((p, q) => p.score - q.score);
  return found.slice(0, 3).map(({ slot, along, off }, i) => {
    const full = !!a.target?.block && i === 0;
    // Şuta bakan oyuncu çizginin solundaysa (`off` > 0) sağ ayağını uzatır.
    const foot = off > 0 ? -1 : 1;
    const gap = Math.abs(off);
    // Bacak ~0,75 m yetişir; kalanını bir adımla kapatır.
    const step = full ? clamp(gap - 0.55, 0, 1.9) : clamp(gap - 0.8, 0, 0.55);
    return {
      side,
      slot,
      kick,
      arrive: kick + along / speed,
      foot,
      yaw: Math.atan2(-ux, -uz),
      dx: Math.sign(off) * uz * step,
      dz: -Math.sign(off) * ux * step,
      reach: full ? 1 : clamp(1.15 - 0.09 * along, 0.35, 0.85),
    };
  });
}

/** Sahne başına bir tane: şut siperleri vuruş başına bir kez hesaplanır. */
export function defenceGuards() {
  const cache = new WeakMap<ClipAction, Block[]>();
  const none: GuardCues = { home: [], away: [] };

  return function guards(
    actions: readonly ClipAction[],
    movement: Movement | undefined,
    frame: PositionFrame,
    cues: Record<Side, (DuelCue | undefined)[]>,
    contacts: Contacts,
    t: number,
    height: number,
    carrier: { side: Side; slot: number } | null | undefined,
    swapped: boolean,
  ): GuardCues {
    if (!movement?.frames.length) return none;
    const { frames, interval, lineups, sentOff } = movement;
    const mirror = swapped ? -1 : 1;
    const out: GuardCues = { home: [], away: [] };
    const put = (side: Side, slot: number, cue: GuardCue) => {
      if (cue.weight > (out[side][slot]?.weight ?? 0.01)) out[side][slot] = cue;
    };

    if (carrier && height < 1.2) {
      const side = other(carrier.side);
      const j = 2 * carrier.slot;
      const cx = frame[carrier.side][j]!;
      const cy = frame[carrier.side][j + 1]!;
      const [bx, by] = frame.ball;
      // Oyun durmuşken (faul, sakatlık, atış beklerken) top saniyelerdir yerindedir: kimse karşılamaz.
      const past = playFrame(frames, Math.max(0, t - 2.5), interval);
      const still = past
        ? Math.hypot(
            bx - mirrored(past.ball[0], PITCH_LENGTH, mirror),
            by - mirrored(past.ball[1], PITCH_WIDTH, mirror),
          )
        : 99;
      const held = (1 - ease(16, 30, Math.hypot(cx - bx, cy - by))) * ease(2, 9, still);
      // `frame` ekrandaki (devre arasında aynalanmış) sahadır: savunulan kale kaleciden okunur.
      const goalX = frame[side][0]! < PITCH_LENGTH / 2 ? 0 : PITCH_LENGTH;
      const before = playFrame(frames, t - 0.2, interval);
      const near: { slot: number; d: number }[] = [];
      for (let slot = 1; 2 * slot + 1 < frame[side].length; slot++) {
        const id = lineups?.[side].find((p) => p.slot === slot)?.playerId;
        if (id && sentOff?.has(id)) continue;
        const d = Math.hypot(frame[side][2 * slot]! - bx, frame[side][2 * slot + 1]! - by) / 10;
        if (d < FAR) near.push({ slot, d });
      }
      near.sort((p, q) => p.d - q.d || p.slot - q.slot);
      for (const [rank, { slot, d }] of near.slice(0, 3).entries()) {
        const cue = cues[side][slot];
        if (cue && cue.kind !== "press") continue;
        const x = frame[side][2 * slot]!;
        const y = frame[side][2 * slot + 1]!;
        // Topla kalesi arasında mı: arkada kalan karşılamaz, kovalar.
        const gx = goalX - bx;
        const gy = PITCH_WIDTH / 2 - by;
        const goalward = ((x - bx) * gx + (y - by) * gy) / Math.max(1, 10 * d * Math.hypot(gx, gy));
        const speed = before
          ? Math.hypot(
              x - mirrored(before[side][2 * slot]!, PITCH_LENGTH, mirror),
              y - mirrored(before[side][2 * slot + 1]!, PITCH_WIDTH, mirror),
            ) / 2
          : 0;
        const weight =
          held *
          ease(NEAR, 1.25, d) *
          (1 - ease(rank === 0 ? 8 : 5, rank === 0 ? FAR : 8, d)) *
          ease(-0.15, 0.3, goalward) *
          (1 - ease(SLOW, FAST, speed)) *
          (rank === 2 ? 0.7 : 1);
        if (weight < 0.02) continue;
        // Yan dönük: rakibi kenara gösterir, içteki (kale ortasına yakın) ayak öndedir. Ortada
        // yön yumuşakça değişir.
        const wide = (by - PITCH_WIDTH / 2) / 45 + (slot % 2 ? 0.25 : -0.25);
        const turn = clamp(wide, -1, 1) * (goalX === 0 ? -1 : 1);
        const facing = Math.atan2(bx - x, by - y);
        put(side, slot, {
          kind: "jockey",
          weight,
          yaw: facing + 0.5 * turn,
          side: -turn,
          low: 1 - 0.55 * ease(2, 6.5, d),
        });
      }
    }

    // Karşılama anından önce kale tarafındaki en yakın savunmacı
    // gövdesini pas çizgisi ile alıcı arasına açar. Yeni bir top kapma yok.
    if (height < 0.65 && lineups)
      for (const c of contacts) {
        const left = c.at - t;
        if (c.kind !== "control" || left < 0.04 || left > 1.15 || c.high) continue;
        const { side: team, slot } = c.player;
        const side = other(team),
          rx = frame[team][2 * slot]!,
          ry = frame[team][2 * slot + 1]!;
        const [bx, by] = frame.ball;
        const gap = Math.hypot(rx - bx, ry - by);
        if (!(gap > 12 && gap < 175)) continue;
        const goal = frame[side][0]! < PITCH_LENGTH / 2 ? -1 : 1;
        let best = 80,
          guard = 0;
        for (const p of lineups[side]) {
          if (!p.slot || sentOff?.has(p.playerId) || cues[side][p.slot]) continue;
          const dx = frame[side][2 * p.slot]! - rx,
            dy = frame[side][2 * p.slot + 1]! - ry;
          if (dx * goal < 0) continue;
          const d = Math.hypot(dx, dy);
          if (d < best) {
            guard = p.slot;
            best = d;
          }
        }
        if (!guard || best < 12) continue;
        const x = frame[side][2 * guard]!,
          y = frame[side][2 * guard + 1]!;
        const prev = playFrame(frames, t - 0.2, interval);
        if (!prev) continue;
        const speed =
          Math.hypot(
            x - mirrored(prev[side][2 * guard]!, PITCH_LENGTH, mirror),
            y - mirrored(prev[side][2 * guard + 1]!, PITCH_WIDTH, mirror),
          ) / 2;
        const weight =
          0.78 *
          ease(0.04, 0.26, left) *
          (1 - ease(0.61, 1.15, left)) *
          (1 - ease(40, 80, best)) *
          (1 - ease(2.5, 4.8, speed)) *
          ease(12, 25, gap);
        const turn = clamp((by - ry) / 40, -1, 1) * goal;
        put(side, guard, {
          kind: "jockey",
          weight,
          yaw: Math.atan2(rx - x, ry - y) - turn * 0.48,
          side: turn,
          low: 0.72,
        });
      }
    for (const a of actions) {
      if (!a.target || Math.abs(t - a.t - ACTION_LEAD[a.kind]) > 2.4) continue;
      let blocks = cache.get(a);
      if (!blocks) cache.set(a, (blocks = shotBlocks(a, frames, interval, sentOff, lineups)));
      for (const b of blocks) {
        const set = ease(b.kick - 0.34, b.kick - 0.02, t);
        const weight = set * (1 - ease(b.arrive + 0.3, b.arrive + 0.75, t));
        const slip =
          ease(b.kick - 0.4, b.arrive, t) * (1 - ease(b.arrive + 0.5, b.arrive + 1.9, t));
        if (weight <= 0 && slip <= 0) continue;
        out[b.side][b.slot] = {
          kind: "block",
          weight,
          yaw: b.yaw + (swapped ? Math.PI : 0),
          side: b.foot,
          low: 0.8,
          reach: b.reach * ease(b.kick - 0.06, b.arrive, t),
          dx: mirror * b.dx * slip,
          dz: mirror * b.dz * slip,
        };
      }
    }

    for (const c of contacts) {
      if (c.kind !== "cut" || !c.rival?.slot) continue;
      // Boşa düşen önce toparlanır, sonra dönüp kovalar.
      const age = t - c.at - (c.scene ? 0.55 : 0);
      const weight = ease(0.16, 0.36, age) * (1 - ease(0.75, 1.25, age));
      if (weight <= 0) continue;
      const { side, slot } = c.rival;
      const dx = frame.ball[0] - frame[side][2 * slot]!;
      const dy = frame.ball[1] - frame[side][2 * slot + 1]!;
      if (Math.hypot(dx, dy) > 45) continue;
      put(side, slot, {
        kind: "chase",
        weight,
        yaw: Math.atan2(dx, dy),
        side: -c.foot,
        low: 1 - ease(0.35, 1.1, age),
      });
    }
    return out;
  };
}

/** Kayıttaki konumun ekrandaki (devre arasında aynalanmış) karşılığı. */
const mirrored = (v: number, size: number, mirror: number) => (mirror < 0 ? size - v : v);
