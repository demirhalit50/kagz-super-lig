import type { Leg } from "./play-track";
import {
  PITCH_LENGTH,
  PITCH_WIDTH,
  type PositionFrame,
  type MatchEvent,
  type MatchLineups,
  type Side,
} from "@kagz/shared";

// Başarısız pasın hedefi yok. Yalnızca kayıtta hemen araya giren rakibi tanı.
// En yakın oyuncuyu seçmek hatalı pası başarılı bir pasa çevirebilir.
export function reception(pass: MatchEvent, next: MatchEvent | undefined, players: MatchLineups) {
  if (pass.type !== "pass" || !pass.side) return;
  const cut =
    !pass.targetPlayerId &&
    next?.type === "interception" &&
    next.side &&
    next.side !== pass.side &&
    next.t > pass.t &&
    next.t <= pass.t + 6
      ? next
      : undefined;
  const side: Side = cut?.side ?? pass.side;
  const id = cut?.playerId ?? pass.targetPlayerId;
  if (!id) return;
  const slot = players[side].find((p) => p.playerId === id)?.slot;
  if (!slot) return;
  return { side, slot, id, cut: !!cut };
}

// Uzun yer pası boş noktada durup koşucuyu bekliyorsa, kalan süreyi
// ilk erişime kadar yuvarlanmaya yay. Doğrultu ve vuruş anları sabit.
export function rollIntoSpace(
  leg: Leg,
  next: Leg,
  frames: PositionFrame[],
  interval: number,
  receiver: { side: Side; slot: number },
) {
  const { a, b } = leg;
  if (
    !a.who ||
    b.who ||
    leg.fetch ||
    leg.loft ||
    next.a.t - b.t < 0.6 ||
    next.a.t - b.t > 3 ||
    Math.hypot(next.a.x - b.x, next.a.y - b.y) > 1.5 ||
    Math.min(b.x, PITCH_LENGTH - b.x, b.y, PITCH_WIDTH - b.y) < 10
  )
    return;
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length < 100) return;
  let end = next.a.t;
  const j = receiver.slot * 2;
  let distance = Infinity;
  for (let i = Math.ceil(a.t / interval); i * interval < next.a.t; i++) {
    const f = frames[i];
    if (!f || (f.ballHeight ?? 0) > 2.5) return;
    // Koşucu pas çizgisini çoktan kesmişse topu geriden ikinci kez geçirme.
    const pos = f[receiver.side];
    const gap = Math.hypot(pos[j]! - b.x, pos[j + 1]! - b.y);
    if (!Number.isFinite(gap) || gap < 16 || gap > distance + 1.5) return;
    distance = gap;
    if (i * interval < b.t) continue;
    if (Math.hypot(f.ball[0] - b.x, f.ball[1] - b.y) > 1.5) return;
    for (const team of [f.home, f.away])
      for (let j = 0; j < team.length; j += 2)
        if (Math.hypot(team[j]! - b.x, team[j + 1]! - b.y) < 16) end = Math.min(end, i * interval);
  }
  // Ortalama hız 5 m/sn altına inmesin, yaklaşırken top yavaşlasın.
  end = Math.min(end, a.t + length / 50);
  if (end - b.t < 0.4) return;
  leg.b = { ...b, t: end };
  leg.travel = end - a.t;
  leg.drag = Math.min(0.88, Math.max(0.5, 1 - (10 * leg.travel) / length));
}
