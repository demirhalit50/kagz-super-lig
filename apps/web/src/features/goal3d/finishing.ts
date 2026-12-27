import type { PositionFrame, Side } from "@kagz/shared";
import type { StrikeContext } from "./shot-kinds";

// Kayıt yalnız mevkiyi ve hareketi taşıyor. Oyuncu puanı üretme.
export type Finish = "quick" | "power" | "guide" | "lift";
export function finishStyle(s: StrikeContext): Finish | undefined {
  const range = s.range ?? s.distance;
  if (
    s.penalty ||
    s.freeKick ||
    range < 2.4 ||
    range > 24 ||
    s.distance < range * 0.62 ||
    !s.position
  )
    return;
  const keeper = s.keeper;
  if (
    keeper &&
    keeper.off > 2.3 &&
    keeper.gap > 3 &&
    keeper.gap < 12 &&
    keeper.side < 2.2 &&
    s.height > 0.6 &&
    (s.duration ?? 0) > 0.56 &&
    range > 7 &&
    range < 18
  )
    return "lift";
  // Kapalı açıdaki kaleciye karşı kısa salınım. Açılan kaleciyi
  // geçen yeterince yüksek toplarda baskın ayakla kaldırma korunur.
  if (s.nearest >= 0.95 && s.nearest < 1.35 && range < 17 && s.height < 1.25) return "quick";
  if (keeper && keeper.side > 2.3 && s.angle > 0.24 && s.nearest > 1.55 && s.speed < 4.2)
    return "guide";
  if (
    (s.position === "ST" || s.position === "CF") &&
    range < 11 &&
    (s.nearest < 2.2 || s.speed > 2.8)
  )
    return "quick";
  if (
    s.power > 0.84 &&
    (s.speed > 4.2 ||
      s.height > 1.52 ||
      ((s.position === "CM" || s.position === "DM") && range > 16))
  )
    return "power";
  if (
    s.angle > 0.25 &&
    s.nearest > 1.2 &&
    ["LM", "RM", "LW", "RW", "AM", "CM"].includes(s.position)
  )
    return "guide";
}

// Sadece topun ayağa yerleştiği ve uçuş süresinde pay kaldığı durumda.
// Eldiven, çizgi ve olayın saati aynıdır. Kısa uçuşu yavaş bir pasa çevirme.
export function releaseLead(
  at: (t: number) => PositionFrame,
  side: Side,
  slot: number,
  release: number,
  end: number,
  role?: string,
) {
  if (release < 1 || end <= release) return 0;
  const f = at(release),
    goal = at(end);
  const distance = Math.hypot(goal.ball[0] - f.ball[0], goal.ball[1] - f.ball[1]) / 10;
  if (distance < 3 || distance > 24) return 0;
  const spare = distance / 15 - (end - release);
  if (spare < 0.045) return 0;
  let nearest = Infinity;
  const rivals = f[side === "home" ? "away" : "home"];
  for (let j = 2; j < rivals.length; j += 2)
    nearest = Math.min(nearest, Math.hypot(rivals[j]! - f.ball[0], rivals[j + 1]! - f.ball[1]));
  const lead = Math.min(spare, nearest < 29 ? 0.38 : role === "ST" || role === "CF" ? 0.26 : 0.16);
  for (const back of [0, lead, lead + 0.26, lead + 0.58]) {
    const frame = at(release - back),
      team = frame[side];
    const gap = Math.hypot(team[slot * 2]! - frame.ball[0], team[slot * 2 + 1]! - frame.ball[1]);
    if (
      !(gap <= 10.5) ||
      (frame.ballHeight ?? 0) > 1 ||
      Math.hypot(frame.ball[0] - f.ball[0], frame.ball[1] - f.ball[1]) > 5
    )
      return 0;
  }
  return lead;
}

// Uzun süre aynı noktada kontrol edilen toplarda, kalecinin boş bıraktığı
// omza kısa bir dokunuş. Top ve oyuncu vuruştan önce kayıtlı yere döner.
export interface CutInside {
  side: Side;
  slot: number;
  start: number;
  end: number;
  sign: number;
  space: number;
}
export function keeperCut(
  frames: PositionFrame[],
  interval: number,
  side: Side,
  slot: number,
  t: number,
): CutInside | undefined {
  const end = t - 1.12,
    start = end - 1.45;
  if (start < 0) return;
  const index = Math.round(((start + end) * 0.5) / interval);
  const middle = frames[index];
  if (!middle) return;
  const [x, y] = middle.ball;
  const rival = side === "home" ? "away" : "home";
  const keeper = middle[rival];
  const distance = Math.hypot(keeper[0]! - x, keeper[1]! - y);
  if (distance < 18 || distance > 112 || Math.abs(y - 340) > 128 || Math.abs(x - 525) < 380) return;
  const sign = Math.sign(y - keeper[1]!) || (side === "home" ? 1 : -1);
  let space = 16;
  for (let i = Math.floor(start / interval); i <= Math.ceil(end / interval); i++) {
    const f = frames[i];
    if (
      !f ||
      (f.ballHeight ?? 0) > 1 ||
      Math.hypot(f.ball[0] - x, f.ball[1] - y) > 6 ||
      Math.hypot(f.ball[0] - f[side][2 * slot]!, f.ball[1] - f[side][2 * slot + 1]!) > 10.5
    )
      return;
    for (const team of [side, rival] as const)
      for (let j = 0; j < 22; j += 2) {
        if (team === side && j === slot * 2) continue;
        const dx = Math.abs(f[team][j]! - x),
          dy = sign * (f[team][j + 1]! - y);
        if (dx < 11 && dy > 0) space = Math.min(space, dy - 10);
      }
  }
  return space < 6 ? undefined : { side, slot, start, end, sign, space };
}

export function showCut(c: CutInside, f: PositionFrame, t: number) {
  const u = (t - c.start) / (c.end - c.start);
  if (u <= 0 || u >= 1) return;
  const w = Math.sin(Math.PI * u) ** 2;
  const turn = c.sign * c.space * w;
  const j = c.slot * 2 + 1;
  f[c.side][j] = f[c.side][j]! + turn;
  f.ball = [f.ball[0], f.ball[1] + turn + 2.2 * c.sign * w * Math.cos(Math.PI * u)];
}
