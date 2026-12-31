import type { PositionFrame, Side } from "@kagz/shared";
import { attacking, type MatchContext } from "./context";
import { PITCH_L, PITCH_W } from "./positions";
import { shotOpening, sight } from "./pitch-reading";
import { inBox } from "./zones";

// Mesafeler desimetre. Gerçek top ve oyuncu aynı anda şut mesafesine girmeli.
// Hedef bölgeye koşu başlaması, pasın oraya ulaştığı anlamına gelmez.
export function shotReady(frame: PositionFrame, side: Side, slot: number, box: boolean) {
  const x = frame[side][2 * slot]!,
    y = frame[side][2 * slot + 1]!;
  const [bx, by] = frame.ball;
  const goal = side === "home" ? PITCH_L : 0;
  const limit = box ? 225 : 345;
  // Hareket katmanındaki 1,5 m kontrol yarıçapına yuvarlama payı bırak.
  const contact = 14;
  return (
    (bx - goal) ** 2 + (by - PITCH_W / 2) ** 2 <= limit ** 2 &&
    (x - goal) ** 2 + (y - PITCH_W / 2) ** 2 <= (limit + 10) ** 2 &&
    (x - bx) ** 2 + (y - by) ** 2 <= contact ** 2
  );
}

// Değişiklik fizik adımından sonra uygulanır. Yedek henüz kenar çizgisindedir.
function entering(c: MatchContext, slot: number) {
  return c.subs.some((s) => s.t === c.t && s.side === c.pos && s.slot === slot);
}

// Ortada seçilen oyuncu ceza alanına yetişemeyecekse koşuya başlamış
// takım arkadaşını ara. Servis öncesinde kaleci ve pasör aday değildir.
export function runner(c: MatchContext, preferred: number) {
  const frame = c.lab?.frame;
  if (!c.cfg.trialShotControl || !frame) return preferred;
  const team = attacking(c);
  const own = frame[c.pos];
  const gx = c.pos === "home" ? PITCH_L : 0;
  let best = -1;
  // Yerden kesilen top geriden gelen koşucuya, havadan orta ön direğe de gidebilir.
  const minDepth = team.ps.crossType === "lowCross" ? 120 : 75;
  let cost = Infinity;
  for (let i = 1; i < 11; i++) {
    if (i === c.holder || team.sentOffAt[i]! <= c.t || entering(c, i)) continue;
    const x = own[2 * i]!,
      y = own[2 * i + 1]!;
    const depth = Math.abs(x - gx),
      width = Math.abs(y - PITCH_W / 2);
    if (
      depth < minDepth ||
      depth > 270 ||
      width > 178 ||
      x < 0 ||
      x > PITCH_L ||
      y < 0 ||
      y > PITCH_W
    )
      continue;
    if (i === preferred) return i;
    const score = (depth - 112) ** 2 + width ** 2;
    if (score < cost) {
      cost = score;
      best = i;
    }
  }
  return best;
}

// Duran top için hazırlık sürerken son açık oyun karesi eskimiş olabilir.
// Bu durumda ceza alanına en yakın aktif oyuncunun koşusunu izle.
export function restartRunner(c: MatchContext, preferred: number) {
  const candidate = runner(c, preferred);
  const f = c.lab?.frame;
  if (candidate >= 0 || !f) return candidate;
  const team = attacking(c);
  const own = f[c.pos];
  const gx = c.pos === "home" ? PITCH_L : 0;
  let best = preferred,
    nearest = Infinity;
  for (let i = 1; i < 11; i++) {
    if (i === c.holder || team.sentOffAt[i]! <= c.t || entering(c, i)) continue;
    const x = own[2 * i]!,
      y = own[2 * i + 1]!;
    const score = (Math.abs(gx - x) - 110) ** 2 + (y - PITCH_W / 2) ** 2;
    if (score < nearest) {
      nearest = score;
      best = i;
    }
  }
  return best;
}

export function checkRange(
  c: MatchContext,
  weights: { shot: number; cross: number; pass: number; dribble: number },
) {
  const f = c.lab?.frame;
  if (!f || !c.cfg.trialShotControl) return;
  if (weights.shot && (entering(c, c.holder) || !shotReady(f, c.pos, c.holder, inBox(c.zone))))
    weights.shot = 0;
  if (weights.cross) {
    const target = runner(c, -1);
    if (target < 0) weights.cross = 0;
    else if (c.zone.band >= 3) {
      // Taç çizgisinden ceza alanına zamanında koşan oyuncuya erken servis.
      const gx = c.pos === "home" ? PITCH_L : 0;
      const depth = Math.abs(gx - f[c.pos][2 * target]!);
      if (depth < 245 && Math.abs(gx - f.ball[0]) < 360) {
        weights.cross *= 2.8;
        weights.pass *= 0.75;
      }
    }
  }
  if (!weights.shot) return;
  const scan = sight(c);
  if (!scan) return;
  const { ball, rivals, pressure } = scan;
  const [x, y] = ball;
  if (x > 99 || x < 79 || Math.abs(y - 34) > 12) return;
  const clear = shotOpening(ball, rivals, pressure);
  const afterControl = c.pending.at(-1)?.type !== "longBall";
  if (!afterControl) return;
  // Ara pasla ceza sahasına giren oyuncu dengedeyken bitirir. Baskı varsa
  // zorlamaz. Uzaktan ve yüksek toplarda bu tercih devreye girmez.
  if (
    inBox(c.zone) &&
    c.quality > 0 &&
    x >= 86 &&
    Math.abs(y - 34) < 10 &&
    (clear || pressure < 0.82)
  ) {
    weights.shot *= 3;
    weights.pass *= 0.36;
    weights.dribble *= 0.35;
    return;
  }
  // İlk kontrol tamamlanmışsa merkezde ikinci bir çalım yerine bitirişi ara.
  const central = x > 82 && Math.abs(y - 34) < 11;
  if (central && (clear || pressure < 0.85)) {
    weights.shot *= clear ? 2.2 : 1.65;
    weights.pass *= 0.5;
    weights.dribble *= 0.48;
  } else if (clear) {
    weights.pass *= 0.55;
    weights.dribble *= 0.48;
    weights.shot *= 1.45;
  }
}
