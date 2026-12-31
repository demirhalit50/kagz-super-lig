import { finishWindow } from "./finish-plan";
import { attacking, defending, type MatchContext } from "./context";
import type { Action } from "./model";
import type { PositionFrame, Side } from "@kagz/shared";
import { zoneNearest, type Zone } from "./zones";

export type Point = readonly [number, number];
const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// Son tamamlanmış fizik adımı, iki takım için aynı an ve hücum yönü.
export function point(f: PositionFrame, side: Side, i: number, orientation: Side): Point {
  const x = f[side][2 * i]! / 10,
    y = f[side][2 * i + 1]! / 10;
  return orientation === "home" ? [x, y] : [105 - x, 68 - y];
}
export function sight(c: MatchContext) {
  const k = c.keyframes.at(-1),
    frame = c.lab?.frame;
  if (!frame || !k || k.phase !== "open" || c.holder === 0) return;
  const a = attacking(c),
    d = defending(c),
    home = c.pos === "home";
  const ball = point(frame, c.pos, c.holder, c.pos),
    rivals: Point[] = [];
  for (let i = 1; i <= 10; i++) {
    if (d.sentOffAt[i]! > c.t) rivals.push(point(frame, d.side, i, c.pos));
  }
  const teammate = (i: number) => point(frame, c.pos, i, c.pos);
  const player = a.attrs[c.holder]!;
  const read = clamp((player.mental.decisions + player.mental.vision - 2) / 38);
  let streak = 0;
  for (let i = c.pending.length - 1; i >= 0 && streak < 5; i--) {
    const p = c.pending[i]!;
    if (
      p.side !== c.pos ||
      p.type !== "pass" ||
      !p.targetPlayerId ||
      p.zone == null ||
      p.zone % 3 !== (home ? 2 : 0)
    )
      break;
    streak++;
  }
  return {
    ball,
    teammate,
    rivals,
    read,
    streak,
    pressure: clamp((7 - Math.min(...rivals.map((r) => distance(ball, r)))) / 5),
  };
}
export function corridor(ball: Point, target: Point, rivals: Point[]) {
  const dx = target[0] - ball[0],
    dy = target[1] - ball[1];
  let room = 12,
    lane = 12;
  for (const r of rivals) {
    room = Math.min(room, distance(target, r));
    const fraction =
      ((r[0] - ball[0]) * dx + (r[1] - ball[1]) * dy) / Math.max(1, dx * dx + dy * dy);
    if (fraction < 0.07 || fraction > 0.96) continue;
    lane = Math.min(
      lane,
      Math.hypot(r[0] - ball[0] - fraction * dx, r[1] - ball[1] - fraction * dy),
    );
  }
  return { room, lane };
}
// Pres talimatı tek başına baskı kurmaz. Çıkış açısı ve topa mesafe
// baskının ne kadarının gerçekleştiğini belirler.
export function localPress(c: MatchContext, intensity: number) {
  const scan = sight(c);
  if (!scan) return intensity;
  const { pressure, ball, rivals, teammate, read } = scan;
  const a = attacking(c);
  let support = 0;
  for (let i = 1; i <= 10; i++) {
    if (i === c.holder || a.sentOffAt[i]! <= c.t) continue;
    const target = teammate(i);
    const range = distance(ball, target);
    if (range < 4 || range > 18) continue;
    const { room, lane } = corridor(ball, target, rivals);
    if (room > 2.8 && lane > 1.6) support++;
    if (support === 2) break;
  }
  const escape = read * support * 0.22;
  if (intensity > 3) return 3 + (intensity - 3) * (0.32 + 0.68 * pressure) * (1 - escape);
  if (intensity < 3) return intensity + (3 - intensity) * pressure * 0.65;
  return intensity;
}

// Hızlı hücumun önü kapanınca pasörün görüşü ve boşluğu kadar
// yavaşla. Savunma yerleşmeden yapılan koşular hızını kaybetmez.
export function passTempo(c: MatchContext) {
  const tempo = attacking(c).ins.tempo;
  if (tempo <= 3 || c.onCounter || c.zone.band < 2) return tempo;
  const scan = sight(c);
  if (!scan) return tempo;
  const { ball, rivals, read, pressure } = scan;
  const back = rivals.filter((p) => p[0] > ball[0] && Math.abs(p[1] - 34) < 22);
  if (back.length < 4) return tempo;
  return tempo - (tempo - 3) * (1 - pressure) * read;
}

// Yüksek baskı ilk bağlantıyla kırıldığında ikinci hattın toparlanmasını bekleme.
export function exploitSpace(c: MatchContext) {
  const d = defending(c).ins;
  return attacking(c).ins.passingStyle <= 2 && d.defensiveLine >= 4 && d.pressing >= 4;
}
export function decide(c: MatchContext, w: Record<Action, number>) {
  const scan = sight(c);
  if (!scan) return;
  const { pressure, read, ball, streak, rivals } = scan;
  const a = attacking(c),
    p = a.attrs[c.holder]!;
  const touch = (p.technical.firstTouch + p.technical.dribbling) / 40;
  const direct = c.onCounter || (a.ins.transition === "direct" && c.inTransition);
  const patient = a.ins.passingStyle <= 2 || a.ins.finalThird === "workIntoBox";
  const wide = c.zone.lane !== 1;
  const ahead = rivals.filter((r) => r[0] > ball[0] && Math.abs(r[1] - ball[1]) < 14).length;
  const broken = (exploitSpace(c) || ahead <= 2) && pressure < 0.65;
  const early = a.ins.finalThird === "cross" || a.ins.crossType === "early";
  const last = c.pending.at(-1);
  if (last?.type === "longBall" && last.side === c.pos) {
    // Önce yüksek topu kontrol et. Kaleciyle baş başa kalmış koşucu vurabilir.
    const clearRun = !ahead && pressure < 0.25 && !wide && ball[0] > 82;
    w.shot *= clearRun ? 0.65 : 0.07;
    w.pass *= 1 + pressure;
  }
  if (c.zone.band <= 2 && a.ins.buildUp === "short" && pressure < 0.55) w.longBall *= 0.62;
  // Uzun oyun ilk pastan sonra yeniden yüksek top aramasın.
  // Derinde baskı yokken bağlantı kur, ön hat yüklendiğinde arkayı kullan.
  const vertical = a.ins.transition === "direct" || a.ins.buildUp === "long";
  if (c.zone.band < 3) {
    const high = defending(c).ins.defensiveLine >= 4;
    if (vertical) {
      w.longBall *= last?.type === "longBall" ? 0.12 : high && pressure > 0.45 ? 1.2 : 0.34;
      w.pass *= 1.42;
      w.dribble *= 0.56;
    } else if (pressure > 0.5) {
      w.dribble *= 0.62;
      w.pass *= 1.24;
    }
  }
  if (direct && ahead <= 2 && pressure < 0.5) w.dribble *= 1.28;
  if (early && wide && c.zone.band >= 3) w.cross *= 1.45;
  if (c.cfg.trialCover && c.lab?.contact && ahead >= 4 && ball[0] > 64) {
    // Geçiş hücumunda blok yerleşmişse kapalı hattan erken şut yerine
    // yön değiştir. Açık şut koridorunda karar değişmez.
    if (corridor(ball, [105, 34], rivals).lane < 1.3) {
      w.shot *= 1 - 0.64 * read;
      w.dribble *= 1 - 0.35 * pressure;
      w.pass *= 1 + 0.55 * read;
    }
  }
  const finish = distance(ball, [105, 34]);
  const clear = corridor(ball, [105, 34], rivals).lane > 1.65;
  // Yakında baskı varsa tek pas. Boş ve güçlü şutör için tekrar pas arama.
  if (c.zone.band >= 2) {
    w.dribble *= clamp(0.9 + touch * 0.35 - pressure * 0.72, 0.32, 1.25);
    w.pass *= 1 + pressure * read * 0.53;
  }
  if (
    c.cfg.trialFinishing &&
    c.zone.band >= 1 &&
    c.zone.band <= 3 &&
    pressure < 0.52 &&
    finish > 22
  ) {
    const runway = corridor(ball, [ball[0] + 9, ball[1]], rivals);
    if (runway.room > 3 && runway.lane > 2) {
      w.dribble *= 1.6 + touch;
      w.pass *= patient ? 0.9 : 0.72;
    }
  }
  if (c.zone.band < 3) return;
  if (wide) {
    // Boş ceza sahasına otomatik orta yerine geriden gelen desteği bekle.
    let runners = 0;
    for (let i = 1; i <= 10; i++) {
      if (i === c.holder || a.sentOffAt[i]! <= c.t) continue;
      const [u, v] = scan.teammate(i);
      if (u > 74 && Math.abs(v - 34) < 17) runners++;
    }
    if (c.cfg.trialFinishing && !runners) w.cross *= 0.24;
    if (!runners || (!early && patient && !broken && streak < 2)) {
      w.cross *= 0.4;
      w.pass *= 1.65;
    } else if (runners >= 2 && a.ins.width >= 4) w.cross *= 1.2;
    w.shot *= 0.54;
  } else if (clear && finish < 25 && pressure < 0.58 && c.pending.at(-1)?.type !== "longBall") {
    w.shot *= 1 + read * (0.45 + p.technical.shooting / 20);
  } else if (!clear && finish > 15) {
    w.shot *= 1 - 0.48 * read;
  }
  if (!direct && !broken && c.zone.band === 3 && streak < 2) {
    w.pass *= patient ? 1.42 : 1.12;
    if (patient) w.longBall *= 0.55;
  }
  if (broken && clear && !wide && finish < 26) {
    w.shot *= 1 + read * 0.55;
    w.dribble *= 1 + touch * 0.5;
  }
  // Ceza yayı ile penaltı noktası arasında kontrol edilmiş topu erken kullan.
  if (!wide && finish > 9 && finish < 22 && last?.type !== "longBall") {
    w.shot *= clear ? 1.7 : 1.25;
    w.dribble *= 0.58;
  }
  if (!wide) {
    const plan = finishWindow(finish, clear, touch, p.technical.shooting / 20);
    w.dribble *= plan.carry;
    if (last?.type !== "longBall") w.shot *= plan.shot;
    if (finish < 15 && last?.type !== "longBall") w.pass *= clear ? 0.38 : 0.62;
    if (finish > 28) w.shot *= 0.25;
  } else if (rivals.length && finish < 30 && a.ins.width >= 3) w.cross *= 1.15;
  if (finish > 32 && c.zone.band >= 3) w.shot *= 0.24;
  if (c.zone.band === 3) {
    // Üçüncü adam ve duvar pası: blok önünde rakibi kaydır.
    w.longBall *= 0.28;
    // Kısa pas takımı, boş şut yoksa duvar veya üçüncü oyuncuyla açıyı değiştirir.
    if (a.ins.passingStyle <= 2 && !exploitSpace(c) && (!clear || finish > 23) && streak < 3) {
      w.pass *= 1.65;
      w.dribble *= 0.64;
      w.longBall *= 0.35;
    }
    if (!broken && (finish > 21 || !clear) && streak < 3) {
      w.pass *= patient ? 1.84 : 1.48;
      w.dribble *= 0.56;
    }
    if (wide && early && streak > 0) w.cross *= 1.45;
  }
  if (!wide && finish < 27 && last?.type === "pass") {
    w.shot *= clear ? 2.55 : 1.75;
    if (finish < 17) w.pass *= 0.58;
  }
  // İki bağlantıdan sonra ceza alanında boş koşucuya erken servis.
  if (wide && finish < 34 && streak >= 1) w.cross *= 1.54;
  if (streak >= 3) {
    w.pass *= 0.77;
    w.shot *= 1.23;
  }

  if (!c.cfg.trialFinishing || last?.type === "longBall") return;
  if (w.shot > 0 && shotOpening(ball, rivals, pressure)) {
    w.pass *= patient ? 0.52 : 0.32;
    w.shot *= 1.65 + read + p.technical.shooting / 20;
  } else if (
    !wide &&
    finish >= 7 &&
    finish <= 19 &&
    Math.abs(ball[1] - 34) < 9 &&
    pressure < 0.94
  ) {
    // Ceza alanında dar bir vuruş aralığı bile yeterli olabilir.
    if (corridor(ball, [105, 34], rivals).lane > 0.9) {
      w.shot *= 1.8;
      w.pass *= 0.6;
    }
  }
  if (!wide && finish > 24 && finish < 31 && pressure < 0.6 && ahead < 4) {
    // Uzak şut yerine boş yaya kontrollü yaklaş.
    w.dribble *= 2.1;
    w.pass *= 0.74;
  }
}

// Koşu yolunu, araya girebilecek oyuncuları ve hedefteki baskıyı birlikte değerlendir.
// Yalnız alıcı seçimini etkiler, pasın başarı olasılığını değiştirmez.
export function rankOutlets(
  c: MatchContext,
  to: Zone,
  weights: number[],
  previous: number,
  seconds: number,
) {
  const scan = sight(c);
  if (!scan) return;
  const { ball, read, pressure, rivals } = scan,
    a = attacking(c);
  const short = a.ins.passingStyle <= 2;
  const wide = c.zone.lane !== 1;
  for (let i = 1; i <= 10; i++) {
    if (i === c.holder || !weights[i]) continue;
    const [sx, sy] = scan.teammate(i);
    const u = sx / 105,
      v = sy / 68;
    const [x, y] = zoneNearest(to, u, v);
    const target: Point = [x * 105, y * 68];
    const { room, lane } = corridor(ball, target, rivals);
    const run = Math.hypot((u - x) * 105, (v - y) * 68);
    const reachable = clamp((seconds * (4.3 + 0.19 * a.attrs[i]!.physical.pace) + 4 - run) / 6);
    const length = distance(ball, target);
    const close = clamp((30 - length) / 16);
    const free = clamp(lane / 3) * clamp(room / 4);
    let score = 0.18 + reachable * (0.24 + free * 1.65);
    if (previous > 0 && i !== previous && free > 0.32 && reachable > 0.55) {
      score *= short ? 1.95 : 1.48;
      if (to.band >= 2 && sx > ball[0] && length < 24) score *= 1.25;
    }
    if (wide && to.lane === 1 && c.zone.band >= 3 && target[0] < ball[0] && room > 3) score *= 1.65;
    score *= 1 + (short ? 0.57 : 0.2) * close + pressure * close * 0.55;
    // Görüşü iyi pasör bariz erken koşuyu görür, başka destek arar.
    if (sx > ball[0] && sx > 52.5 && rivals.every((r) => r[0] < sx - 0.6))
      weights[i]! *= 0.16 - 0.14 * read;
    if (
      to.band >= 3 &&
      Math.abs(sy - ball[1]) > 4 &&
      sx > ball[0] + 2 &&
      reachable > 0.45 &&
      free > 0.28
    )
      score *= 1.65;
    if (
      c.cfg.trialFinishing &&
      previous > 0 &&
      i === previous &&
      pressure < 0.55 &&
      target[0] <= ball[0] + 1 &&
      c.zone.band < 4
    )
      score *= 0.32;
    if (c.cfg.trialShotControl && to.band >= 3 && to.lane === 1) {
      // Şut pası için hedef bölgeye ilk dokunuşta yetişen koşucuyu ara.
      // Yalnızca alıcı tercihi değişir. Kapalı hat ve ofsayt cezaları korunur.
      const finish = distance(target, [105, 34]);
      if (reachable < 0.3) score *= 0.22;
      else if (finish >= 9 && finish <= 23 && lane > 1.2 && room > 1.5) {
        const skill = a.attrs[i]!.technical.shooting / 20;
        score *= 1 + reachable * free * (1 + skill);
      }
    }
    if (length > 35 && !c.onCounter) score *= 0.36;
    weights[i]! *= 1 + (0.36 + 0.6 * read) * (clamp(score, 0.06, 4) - 1);
  }
}

// Koridorda gerçekten pas verilebilecek bir takım arkadaşı var mı?
export function outletLanes(c: MatchContext, weights: number[]) {
  const scan = sight(c);
  if (!scan) return;
  const a = attacking(c),
    best = [0, 0, 0];
  for (let i = 1; i <= 10; i++) {
    if (i === c.holder || a.sentOffAt[i]! <= c.t) continue;
    const t = scan.teammate(i),
      length = distance(scan.ball, t);
    if (length < 3 || length > 46) continue;
    const { room, lane } = corridor(scan.ball, t, scan.rivals);
    const j = t[1] < 20 ? 0 : t[1] > 48 ? 2 : 1;
    const range = a.ins.passingStyle <= 2 ? 24 : 38;
    const score = clamp(room / 5) * clamp(lane / 2.7) * clamp((range + 14 - length) / 14);
    best[j] = Math.max(best[j]!, score);
  }
  // Merkezdeki serbest bağlantıyı kaçırma.
  // Orta talimatında çizgiye çıkış hâlâ öncelikli.
  if (c.cfg.trialFinishing && c.zone.band >= 2 && best[1]! > 0.35) {
    const inside = a.ins.finalThird === "cross" || a.ins.transition === "direct" ? 0.65 : 1.25;
    weights[1]! *= 1 + inside * best[1]!;
  }
  for (let i = 0; i < 3; i++) weights[i]! *= 1 + (best[i]! - 0.45) * (0.45 + scan.read * 0.65);
}
// Kaleciyi saha oyuncusu gibi blok sayma. Merkez kapalıysa iki direğin
// içindeki hedefleri de kontrol et. Kontrol edilmemiş uzun topu zorlama.
export function shotOpening(ball: Point, rivals: Point[], pressure: number) {
  const depth = 105 - ball[0];
  if (
    depth < 6 ||
    Math.abs(ball[1] - 34) > Math.min(13, depth * 0.86) ||
    distance(ball, [105, 34]) > 24 ||
    pressure > 0.7
  )
    return false;
  return [34, 31.5, 36.5].some((y) => corridor(ball, [105, y], rivals).lane > 1.55);
}

// Yatay pas kararı verildiğinde bir sonraki hatta ulaşılabilir, boş
// bir alıcı varsa onun koridorunu kullan. Başarı ve ofsayt kontrolü aynen işler.
export function advanceOutlet(c: MatchContext, to: Zone): Zone {
  const from = c.zone.band;
  const finalPass = from >= 3 && (to.band <= from || to.lane !== 1);
  if (
    from === 0 ||
    (from === 4 && c.zone.lane === 1) ||
    (!finalPass && (to.band !== from || c.pending.at(-1)?.type !== "pass"))
  )
    return to;
  const scan = sight(c);
  if (!scan || scan.pressure > (finalPass ? 0.9 : 0.72)) return to;
  const { ball, rivals, teammate } = scan,
    a = attacking(c);
  let best = 0;
  let next = to;
  for (let i = 1; i <= 10; i++) {
    if (i === c.holder || a.sentOffAt[i]! <= c.t) continue;
    const t = teammate(i);
    if (t[0] < ball[0] + (finalPass ? -5 : 4) || (t[0] > 52.5 && rivals.every((r) => r[0] < t[0])))
      continue;
    const zone: Zone = {
      band: from === 1 ? 2 : from === 2 ? 3 : 4,
      lane: t[1] < 22.67 ? 0 : t[1] > 45.33 ? 2 : 1,
    };
    if (finalPass && zone.lane !== 1) continue;
    const [u, v] = zoneNearest(zone, t[0] / 105, t[1] / 68);
    const target: Point = [u * 105, v * 68];
    const gap = distance(t, target),
      length = distance(ball, target);
    if (
      gap > (finalPass ? 8 : 6) ||
      length < 5 ||
      length > (a.ins.passingStyle <= 2 ? 21 : 29) ||
      target[0] < ball[0] + (finalPass ? -5 : 4)
    )
      continue;
    const { room, lane } = corridor(ball, target, rivals);
    // Savunma ile arada alan varken koşu yoluna oyna. Daralan koridorda bekle.
    const running = c.cfg.trialShotControl && finalPass && gap < 4 && t[0] > ball[0] + 2;
    if (
      room < (running ? 1.6 : finalPass ? 2 : 2.8) ||
      lane < (running ? 1.2 : finalPass ? 1.4 : 1.75)
    )
      continue;
    const score =
      Math.min(lane, 5) + Math.min(room, 6) - gap * 0.55 + (zone.lane === to.lane ? 2 : 0);
    if (score > best) {
      best = score;
      next = zone;
    }
  }
  return next;
}
