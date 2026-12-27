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
  const finish = distance(ball, [105, 34]);
  const clear = corridor(ball, [105, 34], rivals).lane > 1.65;
  // Yakında baskı varsa tek pas. Boş ve güçlü şutör için tekrar pas arama.
  if (c.zone.band >= 2) {
    w.dribble *= clamp(0.9 + touch * 0.35 - pressure * 0.72, 0.32, 1.25);
    w.pass *= 1 + pressure * read * 0.53;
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
  // Yayın önünde pası alan oyuncu ilk kontrolü ve şut koridorunu okur.
  // İsabet, xG ve kaleci hesabına girmez. Uzun topu doğrudan şuta dönüştürmez.
  if (!wide && last?.type === "pass" && finish >= 10 && finish <= 26) {
    const range = finish > 16.5;
    const quality = (p.technical.shooting + p.technical.firstTouch) / 40;
    const mode = a.ins.shooting;
    const ready = clear && pressure < (mode === "early" ? 0.68 : 0.6);
    if (range && ready && quality >= 0.625 && (mode !== "balanced" || streak >= 2)) {
      const timing = mode === "early" ? 2 : mode === "patient" ? 0.18 : 0.85;
      w.shot *= 1 + timing * quality;
      w.dribble *= 0.72;
    } else if (range && !ready && !direct && mode === "patient") {
      w.pass *= patient ? 1.44 : 1.17;
      w.shot *= 0.72;
    } else if (!range && clear && pressure < 0.32 && finish < 15 && streak >= 2) {
      w.shot *= 1.32;
      w.dribble *= 0.58;
    }
  }
  // İki bağlantıdan sonra ceza alanında boş koşucuya erken servis.
  if (wide && finish < 34 && streak >= 1) w.cross *= 1.54;
  if (streak >= 3) {
    w.pass *= 0.77;
    w.shot *= 1.23;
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
    // Çizgide sıkışan kanat, ceza yayı civarında yüzünü kaleye dönebilen
    // bağlantıyı görür. Kapalı pas hattına ve yetişemeyen oyuncuya prim yok.
    if (
      wide &&
      to.lane === 1 &&
      c.zone.band >= 3 &&
      reachable > 0.7 &&
      free > 0.45 &&
      (short || a.ins.width >= 4) &&
      target[0] > 79 &&
      target[0] < 95 &&
      Math.abs(target[1] - 34) < 11
    ) {
      const control = a.attrs[i]!.technical.firstTouch / 20;
      score *= 1 + read * control * (short ? 1.2 : 0.75);
    }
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
  for (let i = 0; i < 3; i++) weights[i]! *= 1 + (best[i]! - 0.45) * (0.45 + scan.read * 0.65);
}
