import { PITCH_LENGTH, PITCH_WIDTH, type PositionFrame, type Side } from "@kagz/shared";
import type { ClipAction } from "./clip";
import { ACTION_LEAD } from "./clip";
import type { Leg } from "./play-track";

/**
 * Top temassız hareket etmez (Burak, 2027-01-01). Kayıtta topun çıktığı ya da vardığı anda oyuncu
 * bazen metrelerce uzaktadır: yarım saniyelik karelerin arasında kalır ya da başka bir sahne onu
 * geri çeker. Burada her çıkış ve varış son görüntüde ölçülür; topa dokunması gereken oyuncu hızı
 * sınırlı bir koşuyla topun başına getirilir. Topun yolu, olaylar ve skor değişmez.
 * Ölçüler desimetre, saatler maç saniyesi.
 */
interface Who {
  side: Side;
  slot: number;
}
export interface Reach {
  t: number;
  who: Who;
  dx: number;
  dy: number;
  /** Topa varmadan ve ayrıldıktan sonraki koşunun süresi. */
  rise: number;
  fall: number;
}

/** Ayağın rahat yetiştiği ve oyuncunun getirildiği uzaklık. */
const TOUCH = 10.5;
const STAND = 6;
const FARTHEST = 150;
const SPRINT = 88;
/** Bundan kısa oynayan top sürmedir. */
const MOVES = 12;
/** Kimse dokunmadan bundan yavaş giden top yerine taşınıyordur (dm/sn). */
const RETURN = 100;

const inPlay = ({ x, y }: { x: number; y: number }) =>
  x > 15 && x < PITCH_LENGTH - 15 && y > 6 && y < PITCH_WIDTH - 6;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const ease = (u: number) => {
  const k = clamp(u, 0, 1);
  return k * k * (3 - 2 * k);
};

const weight = (r: Reach, t: number) =>
  t < r.t ? ease(1 - (r.t - t) / r.rise) : ease(1 - (t - r.t) / r.fall);

/** Koşuların o anki etkisi; `list` saat sırasındadır. */
export function applyReaches(list: readonly Reach[], f: PositionFrame, t: number) {
  for (let k = first(list, t - LONGEST); k < list.length && list[k]!.t <= t + LONGEST; k++) {
    const r = list[k]!;
    const w = weight(r, t);
    if (!w) continue;
    const team = f[r.who.side];
    const j = 2 * r.who.slot;
    team[j] = clamp(team[j]! + w * r.dx, 0, PITCH_LENGTH);
    team[j + 1] = clamp(team[j + 1]! + w * r.dy, 0, PITCH_WIDTH);
  }
}
const LONGEST = 6;
function first(list: readonly Reach[], t: number) {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid]!.t < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Her çıkış ve varışı ölçüp eksik koşuları `list`e ekler. `at` bu koşuları da içeren görüntüdür. */
export function planReaches(
  legs: readonly Leg[],
  list: Reach[],
  at: (t: number) => PositionFrame & { hidden?: boolean; locked?: boolean },
  last: number,
  /** Başka bir sahnede (kurtarış, baraj, taç, faul) yeri belli olan oyuncu çekilmez. */
  busy: (who: Who, from: number, to: number) => boolean,
  /** Top elde ya da oyun dışında: kimse ona koşmaz. */
  dead: (t: number) => boolean,
) {
  const place = (f: PositionFrame, { side, slot }: Who) =>
    [f[side][2 * slot]!, f[side][2 * slot + 1]!] as const;
  const gapOf = (f: PositionFrame, who: Who) => {
    const [x, y] = place(f, who);
    return Math.hypot(f.ball[0] - x, f.ball[1] - y);
  };
  /** Oyundakiler, topa yakınlık sırasıyla. */
  const byGap = (f: PositionFrame) => {
    const all: { who: Who; gap: number }[] = [];
    for (const side of ["home", "away"] as const)
      for (let slot = 0; slot < 11; slot++) {
        const who = { side, slot };
        const [, y] = place(f, who);
        if (y > 4 && y < PITCH_WIDTH - 4) all.push({ who, gap: gapOf(f, who) });
      }
    return all.sort((a, b) => a.gap - b.gap);
  };

  // Kimsenin vurmadığı, yavaşça yerine dönen top (korner, taç, aut) yeni top gibi konur.
  for (const leg of legs) {
    const speed = Math.hypot(leg.b.x - leg.a.x, leg.b.y - leg.a.y) / (leg.b.t - leg.a.t || 1);
    if (leg.fetch || leg.a.who || speed > RETURN) continue;
    if ((byGap(at(leg.a.t))[0]?.gap ?? 0) > 5 * TOUCH) leg.fetch = true;
  }

  const bring = (f: PositionFrame, t: number, who: Who) => {
    const gap = gapOf(f, who);
    if (gap <= TOUCH || gap > FARTHEST) return false;
    const [x, y] = place(f, who);
    const pull = (gap - STAND) / gap;
    const run = { t, who, dx: (f.ball[0] - x) * pull, dy: (f.ball[1] - y) * pull };
    for (let time = clamp(gap / 42, 0.35, 2); time <= LONGEST; time *= 1.3) {
      const r: Reach = { ...run, rise: Math.min(time, t), fall: time };
      if (busy(who, t - r.rise, t + r.fall)) return false;
      if (fastest(r, at, last) > SPRINT) continue;
      list.splice(first(list, t), 0, r);
      return true;
    }
    return false;
  };
  const settle = (t: number, known: Who | null) => {
    if (t <= 0.2 || t >= last - 0.2 || dead(t)) return;
    const f = at(t);
    if (f.hidden || f.locked) return;
    // Ağlardaki ya da direkten dönen top.
    if (!inPlay({ x: f.ball[0], y: PITCH_WIDTH / 2 }) && Math.abs(f.ball[1] - PITCH_WIDTH / 2) < 60)
      return;
    const near = byGap(f);
    if (!near.length || near[0]!.gap <= TOUCH) return;
    // Kaleci uzanarak ya da yatarak dokunur: eldivenindeki topa arkadaşı koşturulmaz.
    if (near.some((n) => !n.who.slot && n.gap < 28 && known?.slot !== 0)) return;
    const able = known ? [known] : near.slice(0, 4).map((n) => n.who);
    able.some((who) => bring(f, t, who));
  };

  // İkinci tur: komşu iki koşu aynı oyuncudaysa birinin öbürünü bozduğu yeri düzeltir.
  for (let round = 0; round < 2; round++)
    for (const leg of legs) {
      if (leg.fetch || Math.hypot(leg.b.x - leg.a.x, leg.b.y - leg.a.y) < MOVES) continue;
      settle(leg.a.t, leg.a.who);
      // Kaleye ya da çizginin dışına giden topun sonunda buluşma aranmaz.
      if (leg.b.who && inPlay(leg.b)) settle(leg.b.t, leg.b.who);
    }
}

function fastest(r: Reach, at: (t: number) => PositionFrame, last: number) {
  const j = 2 * r.who.slot;
  let top = 0;
  let before: readonly [number, number] | undefined;
  const step = 0.12;
  for (let t = Math.max(0, r.t - r.rise); t <= Math.min(last, r.t + r.fall); t += step) {
    const team = at(t)[r.who.side];
    const w = weight(r, t);
    const now = [team[j]! + w * r.dx, team[j + 1]! + w * r.dy] as const;
    if (before) top = Math.max(top, Math.hypot(now[0] - before[0], now[1] - before[1]) / step);
    before = now;
  }
  return top;
}

const STRIKES = new Set<ClipAction["kind"]>(["kick", "kickLong"]);
/** Vuruş değil ama topu oynayan ya da çelen hareketler: üstlerine vuruş eklenmez. */
const IDLE = new Set<ClipAction["kind"]>(["concede", "celebrate"]);

/**
 * Topun ayaktan çıktığı her anda o oyuncu vuruş hareketi yapar. Olayın hareketi yakındaki çıkışa
 * kaydırılır; olayı olmayan çıkışa (uzaklaştırma, tek dokunuş, duran top) vuruş eklenir.
 */
export function completeKicks(
  actions: ClipAction[],
  legs: readonly Leg[],
  at: (t: number) => PositionFrame,
  start: number,
  end: number,
): ClipAction[] {
  const out = actions.slice();
  const contact = (a: ClipAction) => a.t + ACTION_LEAD[a.kind];
  const moves = legs.filter(
    (l) =>
      l.a.t >= start &&
      l.a.t <= end &&
      !l.fetch &&
      l.a.who &&
      Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y) >= 40,
  );
  for (const leg of moves) {
    const { side } = leg.a.who!;
    const t = leg.a.t;
    // O anda topu başkası (kapan rakip, kafa, kaleci) oynuyorsa vuruş ona aittir.
    if (out.some((a) => !IDLE.has(a.kind) && Math.abs(contact(a) - t) < 0.45)) continue;
    // Topun başında başka bir arkadaşı duruyorsa vuruş onundur.
    const f = at(t);
    const gap = (k: number) =>
      Math.hypot(f.ball[0] - f[side][2 * k]!, f.ball[1] - f[side][2 * k + 1]!);
    let slot = leg.a.who!.slot;
    for (let k = 1; k < 11; k++) if (gap(k) < gap(slot) - 2) slot = k;
    const late = out.findIndex(
      (a) =>
        a.side === side &&
        a.slot === slot &&
        STRIKES.has(a.kind) &&
        !a.target &&
        t > contact(a) &&
        t - contact(a) < 1.5 &&
        !moves.some((l) => Math.abs(l.a.t - contact(a)) < 0.45),
    );
    if (late >= 0) {
      const a = out[late]!;
      out[late] = { ...a, t: t - ACTION_LEAD[a.kind] };
      continue;
    }
    const length = Math.hypot(leg.b.x - leg.a.x, leg.b.y - leg.a.y);
    const kind = leg.loft || length > 280 ? "kickLong" : "kick";
    const mate = leg.b.who?.side === side && leg.b.who.slot !== slot ? leg.b.who.slot : undefined;
    out.push({
      kind,
      side,
      slot,
      t: t - ACTION_LEAD[kind],
      ...(kind === "kick" && mate !== undefined ? { passTarget: mate } : {}),
    });
  }
  return out;
}
