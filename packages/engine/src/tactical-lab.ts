import { exploitSpace, outletLanes, sight } from "./pitch-reading";
import type { PositionFrame, Side } from "@kagz/shared";
import type { MatchContext } from "./context";
import type { Action } from "./model";
import { attacking, defending } from "./context";

import { type Band, type Zone } from "./zones";

export interface Review {
  frame?: PositionFrame;
  contact?: { owner: number; sync: () => void };
  skipped: Set<number>;
  calls: Set<number>;
  recycle: Set<number>;
  probes: { margin: number; seq: number; side: Side; slot: number; absent: number[] }[];
}
export function beyond(
  f: PositionFrame,
  side: Side,
  slot: number,
  absent: readonly number[],
  margin = 0,
) {
  const dir = side === "home" ? 1 : -1,
    rivals = f[side === "home" ? "away" : "home"];
  let first = -Infinity,
    second = -Infinity;
  for (let i = 0; i < 11; i++) {
    if (absent.includes(i)) continue;
    const v = rivals[2 * i]!;
    if (!(v >= 0 && v <= 1050)) continue;
    const x = dir * v;
    if (x > first) {
      second = first;
      first = x;
    } else if (x > second) second = x;
  }
  const x = f[side][2 * slot]!;
  return (
    Number.isFinite(second) &&
    x >= 0 &&
    x <= 1050 &&
    dir * x > Math.max(second, dir * 525, dir * f.ball[0]) + margin
  );
}

export function reviewRun(c: MatchContext, slot: number) {
  const phase = c.keyframes.at(-1)?.phase;
  if (!c.lab || (phase !== "open" && phase !== "freeKick" && phase !== "kickoff")) return false;
  const seq = c.pending.length;
  const absent: number[] = [];
  defending(c).sentOffAt.forEach((t, i) => {
    if (t <= c.t) absent.push(i);
  });
  const a = attacking(c);
  // Pas verenin karar ve görüş becerisi yükseldikçe daha küçük ihlali fark eder.
  const mental = a.attrs[c.holder]!.mental;
  const margin = Math.max(
    20,
    124 - 2 * (mental.decisions + mental.vision) + (a.ins.passingStyle - 3) * 8,
  );
  c.lab.probes.push({ seq, side: c.pos, slot, absent, margin });
  // Son fizik karesinden başla. Olay anına ara değerleme sonrasında
  // inspect, gerekirse doğrulanmış karar ile yeniden çalıştırır.
  if (
    c.lab.frame &&
    !c.lab.skipped.has(seq) &&
    beyond(c.lab.frame, c.pos, slot, absent) &&
    !beyond(c.lab.frame, c.pos, slot, absent, margin)
  )
    c.lab.calls.add(seq);
  return c.lab.calls.has(seq);
}

// Geçmiş koridor yoğunluğu: yalnız tamamlanmış olayları kullan. Eski baskı unutulur.
function memory(c: MatchContext, side: Side) {
  const lanes = [0, 0, 0];
  let losses = 0;
  for (let i = c.pending.length - 1; i >= 0; i--) {
    const e = c.pending[i]!;
    if (c.t - e.t > 180 || e.type === "halfTime") break;
    if (e.side !== side) {
      if (e.type === "interception" || e.type === "tackle") losses++;
      continue;
    }
    if (e.zone == null || !(e.type === "pass" || e.type === "cross" || e.type === "longBall"))
      continue;
    const lane = Math.floor(e.zone / 3);
    const j = side === "home" ? lane : 2 - lane;
    lanes[j]! += 1 - (c.t - e.t) / 180;
  }
  return { lanes, losses };
}
export function adaptChoices(c: MatchContext, w: Record<Action, number>) {
  const A = attacking(c),
    D = defending(c),
    last = c.pending.at(-1);
  const press = D.ins.pressing >= 4 && c.zone.band <= 2;
  const { losses } = memory(c, c.pos);
  const short = A.ins.passingStyle <= 2;
  const direct = A.ins.passingStyle >= 4 || A.opt.buildUp === "long";
  const wide = c.zone.lane !== 1;
  // Baskı altında teknik ekip yakına çıkar, sık kayıpta uzak çıkışı da dener.
  w.longBall *= c.zone.band >= 2 ? 0.67 : press ? (direct ? 1.08 : short ? 0.69 : 0.91) : 0.67;
  if (press && short && D.ins.defensiveLine >= 4) {
    // Rakibin ilk hattını verkaçla aştıktan sonra ikinci pası öne taşı.
    const scan = sight(c);
    if (scan && scan.pressure < 0.62 && last?.side === c.pos && last.type === "pass") {
      w.dribble *= 0.45;
      w.pass *= 1.65;
      w.longBall *= 0.33;
    }
  }
  if (press) {
    // Çıkışta iki kayıp sonrası baskı hattını kanattan aş. İleri hedef yoksa zorlama.
    if (losses >= 2 && D.ins.defensiveLine >= 4 && c.zone.band <= 1)
      w.longBall *= short ? 2.6 : 1.6;
    w.dribble *= 0.65;
    if (losses >= 4) w.longBall *= 1.28;
    else if (short) w.pass *= 1.14;
  }
  if (c.zone.band === 3 && short) {
    w.pass *= 1.18;
    w.dribble *= 0.86;
  }
  if (c.zone.band === 2 && D.ins.defensiveLine >= 4 && losses >= 2) w.longBall *= 1.85;
  if (c.zone.band === 3 && D.ins.defensiveLine >= 4 && c.inTransition) w.dribble *= 1.5;
  if (wide && c.zone.band >= 3 && A.ins.width >= 4) w.pass *= 1.22;
  if (
    last?.side === c.pos &&
    last.type === "longBall" &&
    last.targetPlayerId === A.players[c.holder]!.id
  ) {
    // Uzak topu göğüsle indir veya destek ara. Boşta kalan hızlı koşucu istisna.
    const gap = A.attrs[c.holder]!.physical.pace - D.defPace[0]!;
    const clean = c.quality === 2 && gap > 1 && D.ins.defensiveLine >= 4;
    w.shot *= clean ? 0.8 : 0.32;
    w.longBall *= 0.08;
    w.pass *= 1.12;
  }
}
export function adjustLanes(c: MatchContext, w: number[]) {
  const A = attacking(c),
    D = defending(c);
  outletLanes(c, w);
  if (c.lab?.contact && c.zone.band >= 2) {
    const scan = sight(c);
    if (scan) {
      for (let i = 1; i <= 10; i++) {
        if (i === c.holder || A.sentOffAt[i]! <= c.t) continue;
        const [x, y] = scan.teammate(i);
        if (x < 69 || x < scan.ball[0] - 4 || Math.abs(y - 34) > 12) continue;
        if (scan.rivals.some(([u, v]) => (x - u) ** 2 + (y - v) ** 2 < 4)) continue;
        w[1]! *= c.zone.band === 3 ? 3.5 : 1.8;
        break;
      }
    }
  }
  const { lanes } = memory(c, c.pos);
  const total = lanes[0]! + lanes[1]! + lanes[2]!;
  if (total > 3)
    for (let j = 0; j < 3; j++) {
      // Tekrarlanan kanadı rakip kapatınca ters tarafa çık.
      const share = lanes[j]! / total;
      w[j]! *= 1 + Math.min(0.32, (1 / 3 - share) * (0.55 + 0.11 * D.ins.pressing));
    }
  if (c.zone.band < 3 && D.ins.pressing >= 4 && c.zone.lane === 1) {
    w[0]! *= 1.55;
    w[2]! *= 1.55;
  }
  if (c.zone.band >= 2 && A.ins.width >= 4) {
    if (c.zone.lane === 1) {
      w[0]! *= 1.45;
      w[2]! *= 1.45;
    } else w[1]! *= 1.6;
  }
}
export function supportBand(c: MatchContext, band: Band): Band {
  const a = attacking(c),
    d = defending(c),
    from = c.zone.band;
  if (
    from === 3 &&
    band !== 3 &&
    !exploitSpace(c) &&
    !c.onCounter &&
    c.pending.at(-1)?.type === "pass" &&
    a.ins.passingStyle <= 2 &&
    c.rng.chance(0.4)
  )
    return 3;
  if (
    from === 3 &&
    band === 3 &&
    c.zone.lane === 1 &&
    c.pending.at(-1)?.type === "pass" &&
    c.rng.chance(a.ins.passingStyle <= 2 && !exploitSpace(c) ? 0.09 : 0.31)
  )
    return 4;
  if (
    from === 2 &&
    band === 2 &&
    a.ins.transition === "direct" &&
    c.pending.at(-1)?.type === "pass" &&
    d.ins.defensiveLine >= 3
  )
    return 3;
  if (
    from === 3 &&
    band === 2 &&
    c.pending.at(-1)?.type === "pass" &&
    !c.onCounter &&
    c.rng.chance(0.58)
  )
    return 3;
  if (from > 0 && from <= 2 && exploitSpace(c) && band <= from) {
    const last = c.pending.at(-1);
    if (last?.type === "pass" && last.side === c.pos) {
      const scan = sight(c);
      if (scan && scan.pressure < 0.65) {
        for (let j = 1; j <= 10; j++) {
          if (j === c.holder || a.sentOffAt[j]! <= c.t) continue;
          const [x, y] = scan.teammate(j);
          const dist = Math.hypot(x - scan.ball[0], y - scan.ball[1]);
          if (
            x > scan.ball[0] + 4 &&
            dist < 21 &&
            scan.rivals.every((r) => Math.hypot(r[0] - x, r[1] - y) > 2.4)
          )
            return from === 1 ? 2 : 3;
        }
      }
    }
  }
  if (from > 0 && from <= 2 && d.ins.pressing >= 4 && band > from) {
    const r = c.rng.next();
    if (r < 0.035 && from === 2) return 1;
    if (r < (a.ins.passingStyle <= 2 ? 0.065 : 0.1)) return from;
  }
  if (
    from === 3 &&
    band === 4 &&
    a.ins.passingStyle <= 2 &&
    d.ins.defensiveLine <= 3 &&
    c.rng.chance(0.18)
  )
    return 3;
  if (from === 2 && band === from && d.ins.defensiveLine >= 4 && c.rng.chance(0.46)) return 3;
  return band;
}
function directBuild(c: MatchContext) {
  return defending(c).ins.defensiveLine >= 4 ? 0.85 : 0.29;
}
export function targetBand(c: MatchContext, band: Band): Band {
  const from = c.zone.band;
  // Kendi üçte birinden ceza alanına tek pas yerine orta saha bağlantısı.
  if (from <= 1) return from === 1 && band >= 3 && c.rng.chance(directBuild(c)) ? 3 : 2;
  if (band !== 4) return band;
  const d = defending(c);
  const direct = attacking(c).ins.passingStyle >= 4;
  const chance = d.ins.defensiveLine >= 4 ? (direct ? 0.86 : 0.67) : 0.19;
  return c.rng.chance(chance) ? 4 : 3;
}
export function thirdMan(c: MatchContext, to: Zone, previous: number, weights: number[]) {
  const a = attacking(c);
  if (
    previous <= 0 ||
    c.zone.band < 2 ||
    to.band === 4 ||
    !(a.ins.passingStyle <= 2 || a.ins.width >= 4)
  )
    return;
  const scan = sight(c);
  if (!scan) return;
  const [x, y] = scan.ball,
    [ax, ay] = scan.teammate(previous);
  for (let i = 1; i <= 10; i++) {
    if (i === previous || i === c.holder || !weights[i] || a.sentOffAt[i]! <= c.t) continue;
    const [u, v] = scan.teammate(i);
    const len = Math.hypot(u - x, v - y);
    if (len < 4 || len > 26 || Math.abs((ax - x) * (v - y) - (ay - y) * (u - x)) < 36) continue;
    if (scan.rivals.every(([dx, dy]) => Math.hypot(dx - u, dy - v) > 4)) weights[i]! *= 1.95;
  }
}

// İleri hat karşısında erken çıkan oyuncu yerine aynı kanaldaki ikinci koşuyu ara.
// Başarı formülü ve kura sabit. Dar ofsaytlar normal karar denetimine gider.
export function timedReceiver(c: MatchContext, selected: number) {
  const f = c.lab?.frame,
    phase = c.keyframes.at(-1)?.phase;
  // Düdük ve devam senaryoları çizgiyi farklı tarafa taşıyorsa aynı
  // koşuyu yeniden zorlamak yerine topun gerisindeki desteği seç.
  if (f && c.lab?.skipped.has(c.pending.length)) {
    const own = f[c.pos],
      sign = c.pos === "home" ? 1 : -1;
    let best = selected,
      cost = Infinity;
    for (let i = 1; i < 11; i++) {
      if (i === c.holder || attacking(c).sentOffAt[i]! <= c.t) continue;
      const dx = (f.ball[0] - own[2 * i]!) * sign;
      if (dx < 35) continue;
      const d = Math.hypot(dx, own[2 * i + 1]! - f.ball[1]);
      if (d < cost) {
        cost = d;
        best = i;
      }
    }
    return best;
  }
  if (!f || defending(c).ins.defensiveLine < 4 || !(phase === "open" || phase === "freeKick"))
    return selected;
  const a = attacking(c),
    absent: number[] = [];
  defending(c).sentOffAt.forEach((t, i) => {
    if (t <= c.t) absent.push(i);
  });
  const read = a.attrs[c.holder]!.mental;
  const tolerance = Math.max(3, 21 - 0.55 * (read.vision + read.decisions));
  if (!beyond(f, c.pos, selected, absent, tolerance)) return selected;
  const own = f[c.pos];
  let best = selected,
    cost = 230;
  for (let i = 1; i < 11; i++) {
    if (i === selected || i === c.holder || a.sentOffAt[i]! <= c.t || beyond(f, c.pos, i, absent))
      continue;
    const dx = own[2 * i]! - own[2 * selected]!,
      dy = own[2 * i + 1]! - own[2 * selected + 1]!;
    const d = Math.hypot(dx, dy * 1.3);
    if (d < cost) {
      cost = d;
      best = i;
    }
  }
  return best;
}
