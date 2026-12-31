import type { PositionFrame, Side } from "@kagz/shared";
import { advance, attacking, type MatchContext } from "./context";
import { PITCH_L, PITCH_W } from "./positions";
import { shotOpening, sight } from "./pitch-reading";
import { inBox } from "./zones";

// Saha kaydı desimetre. Çizgi ceza alanına dahildir.
export function insideArea(side: Side, x: number, y: number) {
  const depth = side === "home" ? PITCH_L - x : x;
  return depth >= 0 && depth <= 165 && Math.abs(y - PITCH_W / 2) <= 201;
}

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
    const aerial = c.cfg.trialBalance && c.lab?.contact && team.ps.crossType !== "lowCross";
    if (!aerial && i === preferred) return i;
    const score = (depth - 112) ** 2 + width ** 2 - (i === preferred ? 2500 : 0);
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

// Hedefe yazılan oyuncu topa henüz ulaşmamış olabilir. Aynı fizik akışını
// ilerlet; sahipsiz top ve tamamlanmamış uçuş şut izni vermez.
function ownsBall(c: MatchContext) {
  const contact = c.lab?.contact;
  return !contact || contact.owner === c.holder + (c.pos === "home" ? 0 : 11);
}

export function meetDelivery(c: MatchContext, height: number, restart: boolean) {
  const contact = c.lab?.contact;
  if (!contact) return true;
  const k = c.keyframes.at(-1)!;
  if (!restart) k.finishHeight = height;
  if (c.cfg.trialBalance && height > 0) {
    const f = c.lab!.frame!;
    const x = f[c.pos][2 * c.holder]!;
    const y = f[c.pos][2 * c.holder + 1]!;
    const gx = c.pos === "home" ? PITCH_L : 0;
    const depth = Math.min(158, Math.max(85, Math.abs(x - gx) - 48));
    k.x = c.pos === "home" ? gx - depth : depth;
    k.y = Math.round(y * 0.65 + (PITCH_W / 2) * 0.35);
  }
  // Duran topta vuranın yerini almasını, ortada uçuşun bitmesini bekle.
  const deadline = Math.min(c.limit, c.t + (restart ? 8 : 1.5));
  for (;;) {
    contact.sync();
    const f = c.lab!.frame!;
    if (c.t >= c.limit) return false;
    if (ownsBall(c)) {
      if (!restart && (f.ballHeight ?? 0) !== Math.round(height * 10)) return false;
      const dx = f.ball[0] - f[c.pos][2 * c.holder]!;
      const dy = f.ball[1] - f[c.pos][2 * c.holder + 1]!;
      if (dx * dx + dy * dy <= (height ? 10 : 14) ** 2)
        return restart || shotReady(f, c.pos, c.holder, inBox(c.zone));
      if (height) return false;
    }
    if (c.t >= deadline) return false;
    advance(c, Math.min(0.5, deadline - c.t));
  }
}

export function settlePass(c: MatchContext) {
  const contact = c.lab?.contact;
  if (!contact || !inBox(c.zone)) return;
  const last = c.pending.at(-1)?.type;
  // Boş alan varsa çalımın son adımında topu önüne al. Baskıda rakibi bekletme.
  const carry = c.cfg.trialBalance && last === "dribble" && (sight(c)?.pressure ?? 1) < 0.5;
  if (!carry && last !== "pass" && !(c.cfg.trialBalance && last === "longBall")) return;
  const steps = carry ? 1 : 3;
  for (let i = 0; i < steps && c.t + 0.5 < c.limit; i++) {
    if (ownsBall(c) && shotReady(c.lab!.frame!, c.pos, c.holder, true)) break;
    advance(c, 0.5);
    contact.sync();
  }
}

export function checkRange(
  c: MatchContext,
  weights: { shot: number; cross: number; pass: number; dribble: number },
) {
  const f = c.lab?.frame;
  if (!f || !c.cfg.trialShotControl) return;
  if (
    weights.shot &&
    (!ownsBall(c) ||
      entering(c, c.holder) ||
      (c.lab?.contact && (f.ballHeight ?? 0) > 4) ||
      !shotReady(f, c.pos, c.holder, inBox(c.zone)))
  )
    weights.shot = 0;
  if (weights.cross) {
    const target = runner(c, -1);
    if (target < 0) weights.cross = 0;
    else if (c.zone.band >= 3) {
      // Taç çizgisinden ceza alanına zamanında koşan oyuncuya erken servis.
      const gx = c.pos === "home" ? PITCH_L : 0;
      const depth = Math.abs(gx - f[c.pos][2 * target]!);
      if (depth < 245 && Math.abs(gx - f.ball[0]) < 360) {
        const high = c.cfg.trialBalance && c.lab?.contact && depth < 235;
        const team = attacking(c);
        const early = c.cfg.trialCover && c.lab?.contact && team.ins.crossType === "early";
        const short = c.cfg.trialCover && high && team.ins.tempo > 3;
        const scan = short ? sight(c) : undefined;
        const packed = scan && scan.rivals.filter(([x, y]) => x > 86 && Math.abs(y - 34) < 16);
        const open = early ? sight(c) : undefined;
        const receiver = open?.teammate(target);
        // Erken ortada hedefin omzunda savunmacı varsa bindiren
        // oyuncuyla tekrar açı ara. Boş koşucuya ilk fırsatta servis yap.
        const marked =
          open &&
          receiver &&
          open.rivals.some(([x, y]) => Math.hypot(x - receiver[0], y - receiver[1]) < 2.5);
        if (marked && open.pressure < 0.68) {
          weights.cross *= 0.48;
          weights.pass *= 1.65;
        } else if (packed && packed.length >= 4 && team.ins.finalThird !== "cross") {
          weights.pass *= 1.8;
          weights.cross *= 2;
        } else {
          weights.cross *= high ? 6.5 : 2.8;
          weights.pass *= 0.75;
        }
      }
    }
  }
  if (!weights.shot) return;
  const scan = sight(c);
  if (!scan) return;
  const { ball, rivals, pressure } = scan;
  const [x, y] = ball;
  if (c.cfg.trialBalance && c.lab?.contact) {
    const gx = c.pos === "home" ? PITCH_L : 0;
    const near = (gx - f.ball[0]) ** 2 + (340 - f.ball[1]) ** 2 <= 60 ** 2;
    if (near && pressure > 0.6) {
      weights.pass *= 3;
      weights.shot *= 0.4;
    } else if (inBox(c.zone) && c.quality > 0 && x >= 83 && x <= 98) {
      weights.shot *= 2;
    }
  }
  if (x > 99 || x < 79 || Math.abs(y - 34) > 12) return;
  if (c.lab?.contact && inBox(c.zone) && c.quality > 0 && Math.abs(y - 34) <= 11) {
    // Kontrol sonrası ikinci bir çalımla açıyı kapatma.
    weights.shot *= 2;
    weights.dribble *= 0.5;
  }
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
