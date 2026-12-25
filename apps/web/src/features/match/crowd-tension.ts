import {
  HALF_SECONDS,
  PITCH_LENGTH,
  PITCH_WIDTH,
  matchClock,
  matchPeriods,
  type MatchEvent,
  type PositionFrame,
  type Side,
} from "@kagz/shared";

/**
 * Tribünün gerilimi (Burak isteği, 2026-12-24): top kaleye yaklaştıkça artar, tehlike geçince iner.
 * Yalnızca o ana kadar açılmış olaylardan ve konum kaydından hesaplanır (sonucu önceden belli
 * etmez). Ses uğultusu bunu kullanır; 3D seyircinin ayağa kalkması `goalDanger`'ı paylaşır.
 */
export interface CrowdTension {
  /** Ev sahibinin / deplasmanın atağının tehlikesi (0–1); aynı anda yalnızca biri sıfırdan büyüktür. */
  home: number;
  away: number;
  /** Şut çekildi, sonucu belli değil: tribün nefesini tutar. */
  hush: boolean;
}

export const CALM: CrowdTension = { home: 0, away: 0, hush: false };

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
export const smooth = (a: number, b: number, v: number) => {
  const u = clamp01((v - a) / (b - a));
  return u * u * (3 - 2 * u);
};

/** Top kalenin önünde mi (0–1); saha ortasından uzaklık (m): `along` boyuna, `across` enine. */
export function goalDanger(along: number, across: number): number {
  return smooth(33, 42, Math.abs(along)) * (1 - smooth(13, 21, Math.abs(across)));
}

/** Topun sahibini belirten olaylar: `side` topa sahiptir. */
const BALL_EVENTS = new Set<MatchEvent["type"]>([
  "pass",
  "longBall",
  "dribble",
  "cross",
  "interception",
  "tackle",
  "throwIn",
  "longThrow",
  "corner",
  "freeKick",
  "penalty",
  "shot",
]);
/** Tehlikeyi bitiren olaylar: sonraki aksiyona kadar tribün gevşer. */
const RELIEF_EVENTS = new Set<MatchEvent["type"]>([
  "save",
  "miss",
  "goalKick",
  "offside",
  "goal",
  "ownGoal",
  "kickoff",
  "halfTime",
  "fullTime",
]);
/** Topun oynanışını değiştirmeyen olaylar: durum bir önceki olaydan okunur. */
const SIDE_NOTES = new Set<MatchEvent["type"]>([
  "yellowCard",
  "redCard",
  "injury",
  "substitution",
  "tacticChange",
  "addedTime",
  "brawl",
]);
/** Şutun sonucu en geç bu kadar sonra gelir (maç sn); gelmezse tribün nefesini bırakır. */
const HUSH_SECONDS = 4;
/** Bir örnekte bundan hızlı giden top (m/sn) ışınlanmıştır (santra, duran top). */
const TELEPORT_SPEED = 45;

/** Konum kaydında `t` anının örneği. */
const sampleAt = (frames: readonly PositionFrame[], t: number, interval: number) =>
  frames[Math.max(0, Math.min(frames.length - 1, Math.floor(t / interval)))];

/** Top ayağında olan hücumcunun önünde kaleciden başka savunmacı yok. */
function throughOnGoal(frame: PositionFrame, attacker: Side, bx: number, by: number): boolean {
  const defenders = attacker === "home" ? frame.away : frame.home;
  // Yuva 0 kalecidir.
  for (let i = 2; i + 1 < defenders.length; i += 2) {
    const ahead = attacker === "home" ? defenders[i]! - bx : bx - defenders[i]!;
    if (ahead > -5 && Math.abs(defenders[i + 1]! - by) < 120) return false;
  }
  return true;
}

/**
 * `t` anında tribünün gerilimi. Konumlar motorun koordinatlarındadır (ev sahibi hep +x yönüne
 * hücum eder; ekrandaki yer değiştirme uygulanmaz). `count` açılmış olay sayısıdır.
 */
export function crowdTension(
  frames: readonly PositionFrame[],
  interval: number,
  events: readonly MatchEvent[],
  count: number,
  t: number,
): CrowdTension {
  const frame = sampleAt(frames, t, interval);
  if (!frame) return CALM;
  let i = count - 1;
  while (i >= 0 && SIDE_NOTES.has(events[i]!.type)) i--;
  const last = i >= 0 ? events[i] : undefined;
  if (last && ["goal", "halfTime", "fullTime"].includes(last.type)) return CALM;

  const [bx, by] = frame.ball;
  const attacker: Side = bx > PITCH_LENGTH / 2 ? "home" : "away";
  const along = Math.abs(bx - PITCH_LENGTH / 2) / 10;
  const across = Math.abs(by - PITCH_WIDTH / 2) / 10;
  const distance = Math.hypot(PITCH_LENGTH / 20 - along, across);

  // Yakınlık: 42 metreden başlar, altıpasta tam. Kalenin karşısında ek (ceza sahası).
  const near = 1 - smooth(7, 42, distance);
  let level = 0.55 * near + 0.25 * goalDanger(along, across);

  // Kaleye doğru hızlanan top.
  const before = sampleAt(frames, t - 1, interval);
  if (before && t >= 1) {
    const dir = attacker === "home" ? 1 : -1;
    const speed = Math.hypot(bx - before.ball[0], by - before.ball[1]) / 10;
    const toward = ((bx - before.ball[0]) * dir) / 10;
    if (speed < TELEPORT_SPEED) level += 0.2 * smooth(3, 16, toward) * smooth(0, 0.3, near);
  }

  // Top kimde: savunma aldıysa tehlike geçer; hücumcu ceza sahasındaysa artar.
  const owner = last?.side && BALL_EVENTS.has(last.type) ? last.side : null;
  if (owner === attacker) {
    if (distance < 20) level += 0.12;
    if (distance < 32 && last!.type !== "corner" && throughOnGoal(frame, attacker, bx, by))
      level += 0.25;
  } else if (owner) level *= 0.35;

  if (last) {
    const age = t - last.t;
    if (last.type === "penalty") level = Math.max(level, 0.9);
    else if (last.type === "corner" && owner === attacker) level = Math.max(level, 0.55);
    else if (last.type === "freeKick" && owner === attacker && distance < 32)
      level = Math.max(level, 0.6);
    else if (last.type === "shot" && age < HUSH_SECONDS) level = Math.max(level, 0.85);
    else if (RELIEF_EVENTS.has(last.type)) level *= 0.2;
    else if (last.type === "foul") level *= 0.7;
    // Oyun durdu (sakatlık, uzayan duran top): kalabalık uzun süre yüksekte takılı kalmaz.
    if (last.type !== "penalty") level *= 1 - 0.75 * smooth(12, 40, age);
  }

  // Son çeyrekte, skor yakınsa her atak daha gergin.
  const diff = Math.abs(
    events.slice(0, count).reduce((n, e) => {
      return e.type === "goal" ? n + (e.side === "home" ? 1 : -1) : n;
    }, 0),
  );
  const clock = matchClock(t, matchPeriods(events.slice(0, count) as MatchEvent[])).seconds;
  const close = diff <= 1 ? 1 : diff === 2 ? 0.3 : 0;
  level *= 1 + 0.3 * close * smooth(1.6 * HALF_SECONDS, 1.95 * HALF_SECONDS, clock);

  level = clamp01(level);
  return {
    home: attacker === "home" ? level : 0,
    away: attacker === "away" ? level : 0,
    hush: last?.type === "shot" && t - last.t < HUSH_SECONDS,
  };
}
