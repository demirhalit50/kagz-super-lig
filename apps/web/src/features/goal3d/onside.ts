import {
  PITCH_LENGTH,
  type MatchEvent,
  type MatchLineups,
  type PositionFrame,
  type Side,
} from "@kagz/shared";
import { lineupsAt } from "../match/replay";
import type { Leg, Track } from "./play-track";

/**
 * Ofsayt görüntüsü (Burak, 2026-12-25: "ofsayt olan oyuncular bazen ofsayta düşmüyor"). Motor ofsaytı
 * olasılıkla verir, konumu çizgiye göre denetlemez; ekranda alıcı pas çıkarken savunmanın metrelerce
 * arkasında durduğu halde bayrak kalkmıyordu. Burada pasın çıktığı an düzeltilir: alıcı çizgide
 * bekleyip pasla koşar, yetişemeyeceği kadarını son savunmacı geri çekilerek kapatır. Bayrak kalkan
 * pozisyonda tersi: oyuncu çizginin arkasındadır. Kayıt, olaylar ve skor değişmez. Desimetre, maç sn.
 */
export interface Shade {
  side: Side;
  slot: number;
  /** Pasın çıktığı an; kayma o anda tamdır. */
  at: number;
  before: number;
  after: number;
  dx: number;
}

/** Alıcı çizginin bu kadar gerisinde, bayrak kalkan oyuncu bu kadar ilerisinde görünür. */
const LEVEL = 5;
const CLEAR = 9;
/** Koşarak kapatılabilen yol (dm/sn) ve geri çekilmenin temposu. */
const RUN = 82;
const DRIFT = 42;
const DROP = 150;

const smooth = (a: number, b: number, v: number) => {
  const u = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

export function applyShades(shades: readonly Shade[], f: PositionFrame, t: number) {
  for (const s of shades) {
    if (t <= s.at - s.before || t >= s.at + s.after) continue;
    const w = t < s.at ? smooth(s.at - s.before, s.at, t) : 1 - smooth(s.at, s.at + s.after, t);
    const team = f[s.side];
    team[s.slot * 2] = Math.max(2, Math.min(PITCH_LENGTH - 2, team[s.slot * 2]! + s.dx * w));
  }
}

/** Ofsayt çizgisinin alıcıya göre durumu: ne kadar ileride (dm) ve çizgiyi kuran savunmacı. */
export function offsideGap(f: PositionFrame, side: Side, slot: number) {
  const ahead = (x: number) => (side === "home" ? x : PITCH_LENGTH - x);
  const rivals = f[side === "home" ? "away" : "home"];
  const line = Array.from({ length: rivals.length / 2 }, (_, k) => ({
    slot: k,
    x: ahead(rivals[2 * k]!),
  })).sort((a, b) => b.x - a.x)[1];
  if (!line) return { over: -Infinity, line: { slot: 0, x: 0 } };
  const level = Math.max(line.x, ahead(f.ball[0]), PITCH_LENGTH / 2);
  return { over: ahead(f[side][2 * slot]!) - level, line };
}

/** Taç, korner ve kale vuruşunda ofsayt aranmaz. */
const FREE = new Set<MatchEvent["type"]>(["throwIn", "longThrow", "corner", "goalKick"]);

export function planOnside(
  track: Track,
  events: readonly MatchEvent[],
  lineups: MatchLineups | null,
  frame: (t: number) => PositionFrame,
) {
  let index = 0;
  const flagged = new Set<Leg>();
  events.forEach((e, k) => {
    if (e.type !== "offside" || !e.side) return;
    const slot = lineupsAt(lineups, events as MatchEvent[], k)?.[e.side].find(
      (p) => p.playerId === e.playerId,
    )?.slot;
    const leg = track.legs.filter((l) => !l.fetch && l.a.t < e.t + 0.8 && l.a.t > e.t - 4).at(-1);
    if (!slot || !leg) return;
    flagged.add(leg);
    const { over } = offsideGap(frame(leg.a.t), e.side, slot);
    if (over >= CLEAR || over === -Infinity) return;
    const dx = Math.min(DROP, CLEAR - over) * (e.side === "home" ? 1 : -1);
    const calm = Math.max(1.3, (1.5 * Math.abs(dx)) / DRIFT);
    track.shades.push({ side: e.side, slot, at: leg.a.t, before: calm, after: calm, dx });
  });
  for (const leg of track.legs) {
    const { a, b } = leg;
    if (!a.who?.side || b.who?.side !== a.who.side || b.who.slot === a.who.slot) continue;
    if (!b.who.slot || leg.fetch || flagged.has(leg)) continue;
    while (index + 1 < events.length && events[index + 1]!.t <= a.t + 0.3) index++;
    if (
      FREE.has(events[index]?.type ?? "pass") ||
      track.throws.some((s) => a.t > s.start && a.t < s.end)
    )
      continue;
    // Baraj kurulan vuruşta savunma yerinden oynatılmaz.
    if (track.walls.some((w) => Math.abs(w.kick - a.t) < 1)) continue;
    const { side, slot } = b.who;
    const f = frame(a.t);
    const { over, line } = offsideGap(f, side, slot);
    if (over <= 0) continue;
    const sign = side === "home" ? 1 : -1;
    const time = Math.max(0.3, b.t - a.t);
    const need = over + LEVEL;
    const reach = Math.hypot(b.x - f[side][2 * slot]!, b.y - f[side][2 * slot + 1]!);
    // Alıcı pasla birlikte koşarak yetişebileceği kadar geride bekler.
    const mine = Math.min(need, 95, Math.max(0, RUN * time - reach) / 1.25);
    if (mine > 1)
      track.shades.push({
        side,
        slot,
        at: a.t,
        before: Math.max(1.1, (1.5 * mine) / DRIFT),
        after: time,
        dx: -mine * sign,
      });
    // Kalanı: çizgiyi kuran savunmacı onu ofsayttan kurtaracak kadar geridedir.
    const rest = Math.min(DROP, need - mine);
    if (rest > 1 && line.slot)
      track.shades.push({
        side: side === "home" ? "away" : "home",
        slot: line.slot,
        at: a.t,
        before: Math.max(1.4, (1.5 * rest) / DRIFT),
        after: Math.max(1.4, (1.5 * rest) / DRIFT),
        dx: rest * sign,
      });
  }
}
