import type { MatchEvent, MatchLineups, PositionFrame, Side } from "@kagz/shared";
import type { PlayFrame, Track } from "./play-track";
import { lineupsAt } from "../match/replay";

type Stage = (f: PlayFrame, t: number) => void;
const mix = (a: number, b: number, u: number) => a + (b - a) * u;
const smooth = (n: number) => {
  const v = Math.max(0, Math.min(1, n));
  return v * v * (3 - 2 * v);
};
function place(f: PlayFrame, side: Side, j: number, x: number, y: number, w: number) {
  const row = f[side];
  row[j] = mix(row[j]!, x, w);
  row[j + 1] = mix(row[j + 1]!, y, w);
}
// Kayıt kareleri salt okunur. Yalnızca görüntünün kopyasına, ilgili saniyede uygula.
export function continuity(
  track: Track,
  frames: PositionFrame[],
  dt: number,
  events: readonly MatchEvent[],
  initial: MatchLineups,
) {
  const touches: {
    kind: "kick" | "tackle";
    side: Side;
    slot: number;
    at: number;
    x: number;
    z: number;
  }[] = [];
  const buckets = new Map<number, Stage[]>();
  function add(start: number, end: number, stage: Stage) {
    const run: Stage = (f, t) => {
      if (t >= start && t <= end) stage(f, t);
    };
    for (let i = Math.floor(start); i <= end; i++) {
      let list = buckets.get(i);
      if (!list) buckets.set(i, (list = []));
      list.push(run);
    }
  }
  let cursor = 0;
  for (const [idx, e] of events.entries()) {
    const side = e.side;
    if (!side) continue;
    const dir = side === "home" ? 1 : -1;
    const next = events[idx + 1];
    if (e.type === "kickoff") {
      const at = frames[Math.round(e.t / dt)];
      if (!at || Math.hypot(at.ball[0] - 525, at.ball[1] - 340) > 12) continue;
      const j = at[side].findIndex(
        (x, i) => i % 2 === 0 && Math.hypot(x - 525, at[side][i + 1]! - 340) < 9,
      );
      if (j < 0) continue;
      const end = Math.min(e.t + 1.9, next?.t ?? e.t + 1.9);
      if (end - e.t < 0.65) continue;
      const hit = Math.min(1, (end - e.t) * 0.55);
      touches.push({ kind: "kick", side, slot: j / 2, at: e.t + hit, x: dir * 2, z: 0 });
      add(e.t, end, (f, t) => {
        const age = t - e.t,
          tap = smooth((age - hit) / 0.35),
          w = 1 - smooth((age - hit) / (end - e.t - hit));
        const x = 525 + 6 * dir * tap;
        place(f, side, j, x - dir * (6 + 5 * (1 - smooth(age / hit))), 340, w);
        f.ball = [mix(f.ball[0], x, w), mix(f.ball[1], 340, w)];
        f.locked = age <= hit;
      });
    }
    if (e.type !== "tackle" && e.type !== "goalKick") continue;
    while (cursor < track.legs.length && track.legs[cursor]!.a.t < e.t - 0.25) cursor++;
    if (e.type === "goalKick") {
      const leg = track.legs
        .slice(cursor, cursor + 5)
        .find(
          (l) =>
            l.a.who?.slot === 0 &&
            l.a.who.side === side &&
            !l.fetch &&
            l.a.t >= e.t + 0.6 &&
            l.a.t <= (next?.t ?? e.t) + 1.5 &&
            Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y) > 30,
        );
      if (!leg) continue;
      const { a, b } = leg;
      const len = Math.hypot(b.x - a.x, b.y - a.y),
        dx = (b.x - a.x) / len,
        dy = (b.y - a.y) / len;
      add(e.t, a.t + 0.55, (f, t) => {
        const settle = smooth((t - e.t) / 0.35);
        const w = settle * (1 - smooth((t - a.t) / 0.55));
        const back = 5 + 13 * smooth((a.t - t) / 0.93);
        place(f, side, 0, a.x - back * dx, a.y - back * dy, w);
        if (t <= a.t) {
          f.ball = [mix(f.ball[0], a.x, settle), mix(f.ball[1], a.y, settle)];
          f.locked = settle === 1;
        }
      });
    } else if (next?.type === "throwIn" && next.side !== side) {
      const leg = track.legs[cursor];
      if (
        !leg ||
        leg.fetch ||
        leg.a.t > e.t + 1.6 ||
        leg.b.t > next.t ||
        Math.min(leg.b.y, 680 - leg.b.y) > 5
      )
        continue;
      const slot = lineupsAt(initial, events as MatchEvent[], idx)?.[side].find(
        (p) => p.playerId === e.playerId,
      )?.slot;
      if (!slot) continue;
      const j = slot * 2,
        { a, b } = leg,
        at = frames[Math.round(a.t / dt)];
      if (!at || Math.hypot(at[side][j]! - a.x, at[side][j + 1]! - a.y) > 48) continue;
      const len = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
      touches.push({ kind: "tackle", side, slot, at: a.t, x: a.x / 10 - 52.5, z: a.y / 10 - 34 });
      add(a.t - 1.05, a.t + 1, (f, t) => {
        const w = smooth(1 - Math.abs(t - a.t) / (t < a.t ? 1.05 : 1));
        place(f, side, j, a.x - (6 * (b.x - a.x)) / len, a.y - (6 * (b.y - a.y)) / len, w);
      });
    }
  }
  // Kısa pas öncesi koşu hedefi aşılmışsa geriye sprint yerine boş yana frenle.
  for (const [index, l] of track.legs.entries()) {
    const { a, b } = l,
      who = a.who;
    if (
      !who ||
      !who.slot ||
      l.fetch ||
      b.who?.side !== who.side ||
      b.who.slot === who.slot ||
      l.loft
    )
      continue;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 12 || len > 80) continue;
    const side = who.side,
      dir = side === "home" ? 1 : -1,
      j = 2 * who.slot;
    const from = Math.ceil(Math.max(track.legs[index - 1]?.b.t ?? 0, a.t - 3) / dt);
    const start = from * dt,
      span = a.t - start;
    if (span < 2 || dir * (b.x - a.x) < 10) continue;
    const first = frames[from]!,
      x = first[side][j]!,
      y = first[side][j + 1]!;
    if (dir * (a.x - x) < 28 || Math.abs(a.y - y) > 32) continue;
    let past = 0,
      free = true;
    for (let k = from; k * dt < a.t; k++) {
      if (track.holder[k] !== who.slot + (side === "home" ? 0 : 11)) free = false;
      past = Math.max(past, dir * (frames[k]![side][j]! - a.x));
    }
    if (!free || past < 12 || past > 55) continue;
    const dx = (b.x - a.x) / len,
      dy = (b.y - a.y) / len;
    const mid = frames[Math.round((start + 0.58 * span) / dt)]!;
    const rivals = side === "home" ? mid.away : mid.home;
    const space = (z: number) => {
      let m = Math.min(z, 680 - z, 65);
      for (let n = 0; n < 22; n += 2)
        m = Math.min(m, Math.hypot(rivals[n]! - a.x, rivals[n + 1]! - z));
      return m;
    };
    const sign = space(a.y + 19) > space(a.y - 19) ? 1 : -1;
    const shift =
      sign *
      Math.min(
        19,
        space(a.y + 19 * sign) * 0.6,
        Math.max(0, Math.min(y, a.y, 680 - y, 680 - a.y) - 8),
      );
    // Duvar pasının alıcısı, baskı altında dar bir daire çizmek yerine
    // açık omza kontrol edip sonraki pas için vücudunu açar.
    const outlet = track.legs[index + 1],
      r = 2 * b.who.slot;
    if (
      outlet &&
      !outlet.fetch &&
      outlet.a.who?.side === side &&
      outlet.a.who.slot === b.who.slot
    ) {
      const stop = outlet.a,
        wait = stop.t - b.t;
      const endLen = Math.hypot(outlet.b.x - stop.x, outlet.b.y - stop.y);
      const near = frames[Math.round(((b.t + stop.t) * 0.5) / dt)]!;
      if (
        wait >= 1.2 &&
        wait <= 3.5 &&
        Math.hypot(stop.x - b.x, stop.y - b.y) < 22 &&
        endLen > 20
      ) {
        const other = side === "home" ? near.away : near.home;
        let gap = 42,
          away = 0;
        for (let i = 0; i < 22; i += 2) {
          const d = Math.hypot(other[i]! - b.x, other[i + 1]! - b.y);
          if (d < gap) {
            gap = d;
            away = Math.sign(b.y - other[i + 1]!);
          }
        }
        const drift =
          away *
          Math.min(
            14,
            (42 - gap) * 0.6,
            Math.max(0, Math.min(b.y, 680 - b.y, stop.y, 680 - stop.y) - 7),
          );
        const ex = (outlet.b.x - stop.x) / endLen,
          ey = (outlet.b.y - stop.y) / endLen;
        add(b.t, stop.t, (f, t) => {
          const u = (t - b.t) / wait,
            w = smooth(u * 5) * smooth((1 - u) * 6);
          const bx = mix(b.x, stop.x, smooth(u)),
            by = mix(b.y, stop.y, smooth(u)) + drift * Math.sin(Math.PI * u) ** 2;
          const turn = smooth(u);
          place(f, side, r, bx - 6 * mix(dir, ex, turn), by - 6 * ey * turn, w);
          f.ball = [mix(f.ball[0], bx, w), mix(f.ball[1], by, w)];
        });
      }
    }
    add(start, a.t + 0.85, (f, t) => {
      const u = Math.min(1, (t - start) / span),
        w = smooth((t - start) / 0.38) * (1 - smooth((t - a.t) / 0.85));
      const px = mix(x, a.x - 6 * dx, 1 - (1 - u) ** 2.4);
      const py = mix(y, a.y - 6 * dy, smooth(u)) + shift * Math.sin(Math.PI * u) ** 2;
      place(f, side, j, px, py, w);
      if (t <= a.t) {
        const reach = 6 + 2 * (1 - u);
        f.ball = [
          mix(f.ball[0], px + reach * mix(dir, dx, u), w),
          mix(f.ball[1], py + reach * dy * u, w),
        ];
      }
    });
  }
  return {
    touches,
    apply(f: PlayFrame, t: number) {
      for (const apply of buckets.get(Math.floor(t)) ?? []) apply(f, t);
    },
  };
}
