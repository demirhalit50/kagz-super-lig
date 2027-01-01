import {
  HALF_SECONDS,
  PITCH_LENGTH,
  PITCH_WIDTH,
  matchClock,
  matchPeriods,
  type ConditionSample,
  type MatchPeriods,
  type MatchEvent,
  type MatchLineups,
  type PositionFrame,
  type Side,
} from "@kagz/shared";

// Süre ve gol duraklaması canlı yayınla ortak; tek kaynak shared (GAME_DESIGN > Maç izleme kuralları).
export { GOAL_PAUSE_MS, playbackRate } from "@kagz/shared";

export const SPEEDS = [1, 2] as const;
export type Speed = (typeof SPEEDS)[number];

/** Catmull-Rom eğrisi: p1 ile p2 arasında, p0 ve p3'ü komşu olarak kullanır. Örnek noktalardan geçer. */
function catmullRom(p0: number, p1: number, p2: number, p3: number, f: number): number {
  const f2 = f * f;
  const f3 = f2 * f;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * f +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * f2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * f3)
  );
}

/**
 * t anındaki konumu saniyede 2 örnek arasından yumuşak bir eğriyle hesaplar.
 * Doğrusal ara değerin aksine yön değişimleri köşeli değil, kavisli görünür.
 */
export function interpolateFrame(
  frames: PositionFrame[],
  t: number,
  interval = 0.5,
): PositionFrame | null {
  if (frames.length === 0) return null;
  const maxIndex = frames.length - 1;
  const exact = Math.max(0, Math.min(maxIndex, t / interval));
  const i = Math.floor(exact);
  const f = exact - i;
  const b = frames[i]!;
  if (f === 0 || i === maxIndex) return b;
  const a = frames[Math.max(0, i - 1)]!;
  const c = frames[i + 1]!;
  const d = frames[Math.min(maxIndex, i + 2)]!;
  const mix = (as: number[], bs: number[], cs: number[], ds: number[]) =>
    bs.map((bv, k) => catmullRom(as[k]!, bv, cs[k]!, ds[k]!, f));
  // Top yüksekliği doğrusal (eğri yerin altına taşmasın); yerdeyse alan yok.
  const height = (b.ballHeight ?? 0) + ((c.ballHeight ?? 0) - (b.ballHeight ?? 0)) * f;
  return {
    t,
    ball: [
      catmullRom(a.ball[0], b.ball[0], c.ball[0], d.ball[0], f),
      catmullRom(a.ball[1], b.ball[1], c.ball[1], d.ball[1], f),
    ],
    ...(height > 0 ? { ballHeight: height } : {}),
    home: mix(a.home, b.home, c.home, d.home),
    away: mix(a.away, b.away, c.away, d.away),
  };
}

/** Top izinin uzunluğu (maç saniyesi; 1x'te yaklaşık 1 sn) ve adım aralığı. */
export const BALL_TRAIL_SECONDS = 3;
const BALL_TRAIL_STEP = 0.5;
/** Bir adımda bundan uzun sıçrama (dm; ~40 m/sn) top hareketi değildir: iz orada kesilir. */
const BALL_TRAIL_JUMP = 200;

/**
 * Topun son birkaç saniyede geçtiği yol (en yeni nokta başta; yerdeki izdüşümü). 2D sahada pasın
 * ve şutun yönü okunsun diye ince, sönen bir iz olarak çizilir. Top ışınlandıysa (santra, devre
 * arası) iz orada kesilir; top duruyorsa boş döner.
 */
export function ballTrail(
  frames: PositionFrame[],
  t: number,
  interval = 0.5,
  seconds = BALL_TRAIL_SECONDS,
): [number, number][] {
  const now = interpolateFrame(frames, t, interval);
  if (!now) return [];
  const out: [number, number][] = [[now.ball[0], now.ball[1]]];
  for (let back = BALL_TRAIL_STEP; back <= seconds + 1e-9; back += BALL_TRAIL_STEP) {
    if (t - back < 0) break;
    const f = interpolateFrame(frames, t - back, interval);
    if (!f) break;
    const prev = out[out.length - 1]!;
    if (Math.hypot(f.ball[0] - prev[0], f.ball[1] - prev[1]) > BALL_TRAIL_JUMP) break;
    out.push([f.ball[0], f.ball[1]]);
  }
  const first = out[0]!;
  const last = out[out.length - 1]!;
  // Top yerinden oynamadıysa (ölü top) iz çizilmez.
  return Math.hypot(first[0] - last[0], first[1] - last[1]) < 10 ? [] : out;
}

/** İzin noktalarını sahanın ortasına göre 180° çevirir (ikinci yarı; `mirrorFrame` ile aynı). */
export function mirrorTrail(points: [number, number][]): [number, number][] {
  return points.map(([x, y]) => [PITCH_LENGTH - x, PITCH_WIDTH - y]);
}

/**
 * İkinci yarıda takımlar yer değiştirir (kullanıcı isteği, 2026-12-17): ekran sahayı 180° çevirir,
 * ev sahibi sağdan sola hücum eder. Kupa uzatmasında takımlar yeniden yer değiştirir (ilk yarıdaki
 * yerleri). Yalnızca görüntü: motorun koordinatlarında ev sahibi hep +x yönüne hücum eder.
 */
export function sidesSwapped(t: number, periods: MatchPeriods): boolean {
  const { firstHalfEnd, secondHalfEnd } = periods;
  if (firstHalfEnd === null || t <= firstHalfEnd) return false;
  return secondHalfEnd === null || t <= secondHalfEnd;
}

/**
 * Çizilecek konum örneğinin anı: devre sınırını (yer değiştirme) izleyen ilk aralıkta ara kare
 * çizilmez, doğrudan sonraki örnek (santra dizilişi) gösterilir. Önceden ilk yarının son konumları
 * ile ikinci yarının santrası arasında oyuncular ters yönde bir an kayıyordu.
 */
export function frameTime(t: number, periods: MatchPeriods, interval = 0.5): number {
  for (const b of [periods.firstHalfEnd, periods.secondHalfEnd]) {
    if (b !== null && t > b && t < b + interval) return b + interval;
  }
  return t;
}

/** Maskotun kapladığı köşe (sol alt, desimetre): korner bayrağının çevresi. */
const MASCOT_CORNER = { x: 140, y: PITCH_WIDTH - 120 };

/**
 * Sol alt köşede (ev sahibi tribününün önündeki maskotun altında) top ya da oyuncu var mı: varsa
 * maskot şeffaflaşır. Önceden korner, taç ve gol sevinci maskotun arkasında kalıyordu.
 */
export function cornerBusy(f: PositionFrame | null): boolean {
  if (!f) return false;
  const inCorner = (x: number, y: number) => x <= MASCOT_CORNER.x && y >= MASCOT_CORNER.y;
  if (inCorner(f.ball[0], f.ball[1])) return true;
  for (const c of [f.home, f.away]) {
    for (let i = 0; i + 1 < c.length; i += 2) if (inCorner(c[i]!, c[i + 1]!)) return true;
  }
  return false;
}

/** Konum örneğini sahanın ortasına göre 180° çevirir (x ve y aynalanır). */
export function mirrorFrame(f: PositionFrame): PositionFrame {
  const flip = (c: number[]) => c.map((v, i) => (i % 2 ? PITCH_WIDTH - v : PITCH_LENGTH - v));
  return {
    ...f,
    ball: [PITCH_LENGTH - f.ball[0], PITCH_WIDTH - f.ball[1]],
    home: flip(f.home),
    away: flip(f.away),
  };
}

/** Devre arası yazısının ikinci yarının başında kalacağı süre (maç saniyesi; 1x'te 3 sn). */
export const HALF_TIME_BANNER_SECONDS = 9;

/** İlk `count` olaya kadar sarı kart görenler (id). */
export function bookedIds(events: MatchEvent[], count: number): ReadonlySet<string> {
  const out = new Set<string>();
  for (let i = 0; i < count; i++) {
    const e = events[i]!;
    if (e.type === "yellowCard" && e.playerId) out.add(e.playerId);
  }
  return out;
}

/** t anına kadar (t dahil) gerçekleşmiş olay sayısı. Olaylar zamana göre sıralıdır (ikili arama). */
export function eventCountAt(events: MatchEvent[], t: number): number {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid]!.t <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Gollerin maç saatleri (zaman çubuğu işaretleri ve gol duraklaması için). */
export function goalTimes(events: MatchEvent[]): { t: number; side: Side | null }[] {
  return events.filter((e) => e.type === "goal").map((e) => ({ t: e.t, side: e.side }));
}

/** Topa sahip takımı belirten olay türleri (aksiyonu yapan takım topa sahiptir). */
const POSSESSION_EVENTS = new Set([
  "kickoff",
  "pass",
  "longBall",
  "dribble",
  "cross",
  "shot",
  "corner",
  "freeKick",
  "interception",
  "tackle",
  "throwIn",
  "longThrow",
  "goalKick",
]);
/**
 * İlk `count` olaydaki oyuncu değişikliklerine göre sahadaki dizilim. Motor değişiklikte giren
 * oyuncuyu çıkanın yuvasına koyar (konum örnekleri yuva sırasıyla). Yedekler yoksa aynen döner.
 */
export function lineupsAt(
  lineups: MatchLineups | null,
  events: MatchEvent[],
  count: number,
): MatchLineups | null {
  if (!lineups?.bench) return lineups;
  let cur: Pick<MatchLineups, "home" | "away"> | null = null;
  for (let i = 0; i < count; i++) {
    const e = events[i]!;
    if (e.type !== "substitution" || !e.side) continue;
    cur ??= { home: [...lineups.home], away: [...lineups.away] };
    const list = cur[e.side];
    const idx = list.findIndex((p) => p.playerId === e.targetPlayerId);
    const sub = lineups.bench[e.side].find((p) => p.playerId === e.playerId);
    if (idx >= 0 && sub) list[idx] = { ...sub, slot: list[idx]!.slot };
  }
  return cur ? { ...lineups, ...cur } : lineups;
}

/** İlk `count` olaya kadar kırmızı kart görüp oyundan atılan oyuncular (id). */
export function sentOffIds(events: MatchEvent[], count: number): ReadonlySet<string> {
  const out = new Set<string>();
  for (let i = 0; i < count; i++) {
    const e = events[i]!;
    if (e.type === "redCard" && e.playerId) out.add(e.playerId);
  }
  return out;
}

/** Sahadakiler listesinden atılan oyuncuları çıkarır (Kadrolar ve Diziliş panelleri için). */
export function withoutSentOff(
  lineups: MatchLineups | null,
  sentOff: ReadonlySet<string>,
): MatchLineups | null {
  if (!lineups || sentOff.size === 0) return lineups;
  return {
    ...lineups,
    home: lineups.home.filter((p) => !sentOff.has(p.playerId)),
    away: lineups.away.filter((p) => !sentOff.has(p.playerId)),
  };
}

/** Topu bir arkadaşına gönderen olaylar: top alıcıya gider. */
const DELIVERY_EVENTS = new Set(["pass", "longBall", "cross", "longThrow"]);

/** İlk `count` olaya göre topun kimde olduğu (yan ve dizilim yuvası). Bilinmiyorsa null. */
export function ballCarrier(
  events: MatchEvent[],
  count: number,
  lineups: MatchLineups | null,
): { side: Side; slot: number } | null {
  if (!lineups) return null;
  for (let i = count - 1; i >= 0; i--) {
    const e = events[i]!;
    if (e.type === "goal" || e.type === "halfTime" || e.type === "fullTime") return null;
    if (!e.side || !POSSESSION_EVENTS.has(e.type)) continue;
    const id = DELIVERY_EVENTS.has(e.type) ? (e.targetPlayerId ?? e.playerId) : e.playerId;
    if (!id) return null;
    const entry = lineups[e.side].find((p) => p.playerId === id);
    return entry ? { side: e.side, slot: entry.slot } : null;
  }
  return null;
}

export interface LiveStats {
  score: Record<Side, number>;
  possession: Record<Side, number>;
  xg: Record<Side, number>;
  shots: Record<Side, number>;
  corners: Record<Side, number>;
  /** Ofsayta düşen takıma göre (maç raporundaki `MatchStats.offsides` gibi). */
  offsides: Record<Side, number>;
}

/** Olay listesinden t anına kadarki skor, topa sahip olma, xG, şut, korner ve ofsayt sayısı. */
export function computeLiveStats(events: MatchEvent[], t: number): LiveStats {
  const score = { home: 0, away: 0 };
  const xg = { home: 0, away: 0 };
  const shots = { home: 0, away: 0 };
  const corners = { home: 0, away: 0 };
  const offsides = { home: 0, away: 0 };
  const time = { home: 0, away: 0 };
  let lastSide: Side | null = null;
  let lastT = 0;
  for (const e of events) {
    if (e.t > t) break;
    if (lastSide) time[lastSide] += e.t - lastT;
    if (e.side && POSSESSION_EVENTS.has(e.type)) {
      lastSide = e.side;
      lastT = e.t;
    } else if (lastSide) {
      lastT = e.t;
    }
    if (e.type === "goal" && e.side) score[e.side]++;
    if (e.type === "shot" && e.side) {
      shots[e.side]++;
      xg[e.side] += e.xg ?? 0;
    }
    if (e.type === "corner" && e.side) corners[e.side]++;
    if (e.type === "offside" && e.side) offsides[e.side]++;
  }
  if (lastSide) time[lastSide] += Math.max(0, t - lastT);
  const total = time.home + time.away;
  const home = total > 0 ? Math.round((100 * time.home) / total) : 50;
  return {
    score,
    possession: { home, away: 100 - home },
    xg: { home: Math.round(xg.home * 100) / 100, away: Math.round(xg.away * 100) / 100 },
    shots,
    corners,
    offsides,
  };
}

/** Baskı grafiğinin dilim uzunluğu (dakika). GAME_DESIGN: "5 dakikalık dilimlerle baskı grafiği". */
export const PRESSURE_SLICE_MINUTES = 5;
/**
 * Baskı puanı: takımın rakip yarı sahada yaptığı hücum hareketleri. Şut 3, diğerleri 1 sayar.
 * (Halit'in onayıyla, 2026-11-30.)
 */
const PRESSURE_WEIGHTS: Partial<Record<MatchEvent["type"], number>> = {
  shot: 3,
  pass: 1,
  longBall: 1,
  dribble: 1,
  cross: 1,
  corner: 1,
  freeKick: 1,
  longThrow: 1,
};

export interface PressureSlice {
  /** Dilimin başladığı dakika (0, 5, 10, …). */
  startMinute: number;
  home: number;
  away: number;
  goals: Record<Side, number>;
}

/** Olayın rakip yarı sahada olup olmadığı (ev sahibi +x yönüne hücum eder). */
function inOpponentHalf(e: MatchEvent): boolean {
  const x = e.snapshot.ball[0];
  return e.side === "home" ? x > PITCH_LENGTH / 2 : x < PITCH_LENGTH / 2;
}

/**
 * Olayın baskı grafiğindeki dilimi: maç saatine göre (ikinci yarı 45'ten başlar). Devrenin eklenen
 * süresi devrenin son dilimine yazılır; önceden geçen süreye göre bölündüğü için ilk yarının
 * eklenen süresi ikinci yarının ilk dakikalarıyla aynı dilime düşüyordu.
 */
function pressureSlice(t: number, periods: MatchPeriods, sliceSeconds: number): number {
  const clock = matchClock(t, periods).seconds;
  const { firstHalfEnd, secondHalfEnd } = periods;
  let s = clock;
  if (firstHalfEnd === null || t <= firstHalfEnd) s = Math.min(clock, HALF_SECONDS - 1);
  else if (secondHalfEnd === null || t <= secondHalfEnd) s = Math.min(clock, 2 * HALF_SECONDS - 1);
  return Math.floor(Math.max(0, s) / sliceSeconds);
}

/** t anına kadar (t dahil) oynanan 5 dakikalık dilimlerin baskı puanları. */
export function computePressure(events: MatchEvent[], t = Infinity): PressureSlice[] {
  const sliceSeconds = PRESSURE_SLICE_MINUTES * 60;
  const periods = matchPeriods(events.filter((e) => e.t <= t));
  const slices: PressureSlice[] = [];
  const slice = (i: number) => {
    while (slices.length <= i) {
      slices.push({
        startMinute: slices.length * PRESSURE_SLICE_MINUTES,
        home: 0,
        away: 0,
        goals: { home: 0, away: 0 },
      });
    }
    return slices[i]!;
  };
  if (t >= 0 && Number.isFinite(t)) slice(pressureSlice(t, periods, sliceSeconds));
  for (const e of events) {
    if (e.t > t) break;
    if (!e.side) continue;
    const s = slice(pressureSlice(e.t, periods, sliceSeconds));
    if (e.type === "goal") s.goals[e.side]++;
    const w = PRESSURE_WEIGHTS[e.type];
    if (w && inOpponentHalf(e)) s[e.side] += w;
  }
  return slices;
}

/** t anındaki dakikanın kondisyon örneği (örnekler dakikaya göre sıralı). Yoksa null. */
export function conditionAt(
  samples: ConditionSample[] | undefined,
  t: number,
): ConditionSample | null {
  if (!samples || samples.length === 0) return null;
  const minute = Math.floor(t / 60);
  let found = samples[0]!;
  for (const s of samples) {
    if (s.minute > minute) break;
    found = s;
  }
  return found;
}
