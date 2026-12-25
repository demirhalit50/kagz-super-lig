import type { Cheer } from "./cheer";
import type { MatchEvent, PositionFrame, Side } from "@kagz/shared";
import { ballCarrier, eventCountAt } from "../match/replay";
import { ongoing, trackOf } from "./play-track";
import type { Movement } from "./spacing";

export type Signal = {
  kind:
    | "offer"
    | "point"
    | "appeal"
    | "miss"
    | "organize"
    | "regret"
    | "slam"
    | "kneel"
    | "tend"
    | "shake"
    | "raise";
  weight: number;
  hand: number;
  /** `slam`: yere vuruşun evresi (0–1; 0,5 yerde). */
  beat?: number;
  /** `raise` yerine oynayan sevinç ve saniyesi (cheer.ts). */
  cheer?: { kind: Cheer; time: number; seed: number };
};
const ease = (x: number) => {
  const u = Math.max(0, Math.min(1, x));
  return u * u * (3 - 2 * u);
};
const pulse = (age: number, length: number) => ease(age / 0.32) * ease((length - age) / 0.42);
const open = new Set<MatchEvent["type"]>([
  "pass",
  "dribble",
  "interception",
  "longBall",
  "tackle",
  "cross",
]);

// Hakem düdüğünden sonra eski top sahibinin sürüşünü taşıma.
export function playingCarrier(
  m: Movement | undefined,
  t: number,
  live?: { side: Side; slot: number } | null,
) {
  if (!m?.events?.length) return live;
  const n = eventCountAt(m.events, t),
    e = m.events[n - 1];
  if (!e || !open.has(e.type)) return null;
  // Müdahale olayı topa değmeden yazılır: ayak topa gelene kadar top rakibindedir.
  if (e.type === "tackle") {
    const duel = ongoing(trackOf(m.frames, m.interval).encounters, t).find((d) => d.seq === e.seq);
    if (duel) return t < duel.t ? duel.attacker : duel.defender;
  }
  return live === undefined ? ballCarrier(m.events, n, m.lineups ?? null) : live;
}

// Tek bir alıcı ve tek bir savunmacı seç. Alıcıyı pas sonucundan öğrenme.
// Aynı işaret sürerken en yakın oyuncunun değişmesi eli birinden diğerine taşımasın.
export function signals(
  m: Movement | undefined,
  t: number,
  carrier?: { side: Side; slot: number } | null,
) {
  const events = m?.events,
    lineups = m?.lineups;
  if (!events?.length || !lineups) return;
  let k = eventCountAt(events, t) - 1;
  const players = new Map<number, Signal>();
  const active = (s: Side, j: number) => {
    const p = lineups[s].find((p) => p.slot === j);
    return p && !m.sentOff?.has(p.playerId);
  };
  function put(side: Side, slot: number, kind: Signal["kind"], weight: number, hand: number) {
    if (weight > 0.005 && active(side, slot))
      players.set((side === "home" ? 0 : 11) + slot, { kind, weight, hand });
  }
  while (k >= 0 && ["yellowCard", "redCard"].includes(events[k]!.type)) k--;
  const e = events[k];
  if (!e?.side) return;
  const age = t - e.t;
  // Sıradaki olay (kart hariç) başlarken tepki söner: oyuncu elleri başında oyuna dönmez.
  const next = events.slice(k + 1, k + 8).find((v) => !/Card|substitution|addedTime/.test(v.type));
  const fade = next ? ease((next.t - t) / 0.6) : 1;
  const other = e.side === "home" ? "away" : "home";
  const shot = events[k - 1];
  if (e.type === "save" && next?.type === "corner" && shot?.type === "shot" && shot.side) {
    // Çelinen büyük fırsat: vuran, topu kornere çelen kaleciye bakıp başını tutar.
    const slot = lineups[shot.side].find((p) => p.playerId === shot.playerId)?.slot;
    if (slot && (shot.xg ?? 0) >= 0.12)
      put(shot.side, slot, "miss", pulse(age - 0.5, 5.6), slot % 2 ? 1 : -1);
  } else if (e.type === "corner" && shot?.type === "save") {
    const kick = events[k - 2];
    const slot = kick?.side
      ? lineups[kick.side].find((p) => p.playerId === kick.playerId)?.slot
      : undefined;
    if (kick?.side && slot && kick.type === "shot" && (kick.xg ?? 0) >= 0.12)
      put(kick.side, slot, "miss", pulse(t - shot.t - 0.5, 5.6), slot % 2 ? 1 : -1);
  } else if (e.type === "miss" || e.type === "foul") {
    const kick = events[k - 1];
    const id = e.type === "miss" && kick?.type === "shot" ? kick.playerId : e.playerId;
    const slot = lineups[e.side].find((p) => p.playerId === id)?.slot;
    if (slot)
      put(
        e.side,
        slot,
        e.type === "miss" ? "miss" : "appeal",
        // Kaçan fırsatta top auta çıkmıştır, faulde oyun durmuştur: tepki yakın planda da sürer.
        fade * (e.type === "miss" ? pulse(age - 0.18, 6.4) : pulse(age - 1.02, 4.6)),
        slot % 2 ? 1 : -1,
      );
  } else if (e.type === "goal") {
    // Kaleci önce çöküp çimi yumruklar, sonra başı önde kalır; sevinç arasındaki kısa planda yine çöker.
    const slam = Math.max(pulse(age - 3.2, 7), pulse(age - 23.5, 7.5));
    if (slam > 0.02) {
      put(other, 0, "slam", fade * slam, 1);
      const p = players.get(other === "home" ? 0 : 11);
      if (p) p.beat = (age / 2.2) % 1;
    } else put(other, 0, "regret", fade * pulse(age - 1.1, 34), 1);
    // Savunma da başı önde kalır; her biri biraz arayla.
    for (let j = 1; j < 11; j++)
      if (j % 3 !== 2) put(other, j, "regret", fade * 0.8 * pulse(age - 1.6 - 0.35 * j, 14 + j), 1);
  } else if (carrier && open.has(e.type) && carrier.side === e.side) {
    const period = Math.floor((age - 0.1) / 2.8);
    const start = e.t + 0.1 + period * 2.8;
    if (period < 0) return;
    // Seçimi hareket başındaki kayıttan yap, devre yönü yerel kolu değiştirmez.
    const f = m.frames[Math.floor(start / m.interval)];
    if (!f || !inside(f)) return;
    const sign = e.side === "home" ? 1 : -1;
    const [x, z] = f.ball;
    const attack = f[e.side],
      defense = f[other];
    let best = -Infinity,
      offer = 0,
      marker = 0,
      closest = Infinity;
    for (let j = 2; j < attack.length; j += 2) {
      const dx = attack[j]! - x,
        dz = attack[j + 1]! - z;
      const d = Math.hypot(dx, dz);
      if (d > 49 && d < 275 && sign * dx > -45 && carrier.slot !== j / 2 && active(e.side, j / 2)) {
        let clear = 45;
        for (let i = 2; i < defense.length; i += 2) {
          if (!active(other, i / 2)) continue;
          const u = Math.min(
            1,
            Math.max(0.12, ((defense[i]! - x) * dx + (defense[i + 1]! - z) * dz) / (d * d)),
          );
          clear = Math.min(
            clear,
            Math.hypot(defense[i]! - x - u * dx, defense[i + 1]! - z - u * dz),
          );
        }
        const score = clear + sign * dx * 0.1 - Math.abs(d - 144) * 0.12;
        if (clear > 10 && score > best) {
          best = score;
          offer = j / 2;
        }
      }
      const gap = Math.hypot(defense[j]! - x, defense[j + 1]! - z);
      if (
        gap > 65 &&
        gap < 235 &&
        gap < closest &&
        active(other, j / 2) &&
        sign * (defense[j]! - x) > 22
      ) {
        closest = gap;
        marker = j / 2;
      }
    }
    if (offer)
      put(
        e.side,
        offer,
        "offer",
        pulse(t - start, 1.32),
        sign * (attack[2 * offer + 1]! - z) > 0 ? 1 : -1,
      );
    if (marker)
      put(
        other,
        marker,
        "point",
        pulse(t - start - 0.82, 1.27),
        sign * (defense[2 * marker + 1]! - z) > 0 ? 1 : -1,
      );
    const depth = sign > 0 ? 1050 - x : x;
    if (depth > 186 && depth < 362)
      put(other, 0, "organize", pulse(t - start - 0.15, 1.38), sign * (z - 340) > 0 ? 1 : -1);
  }
  return players.size ? players : undefined;
}
function inside(f: PositionFrame) {
  return f.ball[0] > 0 && f.ball[0] < 1050 && f.ball[1] > 0 && f.ball[1] < 680;
}
