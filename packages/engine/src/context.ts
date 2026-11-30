import type { MatchEventType, MatchStats, Score, Side } from "@kagz/shared";
import { MODEL } from "./model";
import type { ChanceQuality } from "./modifiers";
import { toAbs, type Keyframe } from "./positions";
import { Rng } from "./rng";
import type { TeamState } from "./team";
import type { EngineConfig } from "./types";
import { outputZone, zonePoint, type Zone } from "./zones";

/** Çıktıya dönüşmeden önceki olay: oyuncular yuva indeksiyle tutulur (kimlikten bağımsız). */
export interface PendingEvent {
  t: number;
  type: MatchEventType;
  side: Side | null;
  player: number | null;
  target: number | null;
  /** Hedef oyuncunun takımı (ör. faulde rakip oyuncu). */
  targetSide: Side | null;
  zone: number | null;
  xg: number | null;
}

/** Maçın değişen durumu. Aksiyonlar (`actions.ts`) bunu günceller. */
export interface MatchContext {
  cfg: EngineConfig;
  /** Olay akışı: sonucu belirleyen tek rastgelelik kaynağı. */
  rng: Rng;
  /** Görsel akış (topun bölge içindeki noktası): sonucu etkilemez. */
  vis: Rng;
  teams: Record<Side, TeamState>;
  end: number;
  /** Saatin geçemeyeceği sınır: ilk yarıda devre arası, sonra maç sonu. */
  limit: number;
  t: number;
  /** Topa sahip takım ve topu taşıyan yuva. */
  pos: Side;
  holder: number;
  /** Topun bölgesi, topa sahip takımın bakışından. */
  zone: Zone;
  /** Pozisyon kalitesi: 0 normal, 1 iyi (geri çevrim, ara pas), 2 net (adam geçildi). */
  quality: ChanceQuality;
  score: Score;
  stats: MatchStats;
  possessionTime: Record<Side, number>;
  keyframes: Keyframe[];
  pending: PendingEvent[];
}

export const other = (s: Side): Side => (s === "home" ? "away" : "home");

export function createContext(
  cfg: EngineConfig,
  seed: string,
  teams: Record<Side, TeamState>,
): MatchContext {
  return {
    cfg,
    rng: new Rng(seed),
    vis: new Rng(`${seed}:visual`),
    teams,
    end: cfg.matchLengthSeconds,
    limit: cfg.matchLengthSeconds / 2,
    t: 0,
    pos: "home",
    holder: 0,
    zone: { band: 2, lane: 1 },
    quality: 0,
    score: { home: 0, away: 0 },
    stats: {
      possession: { home: 0, away: 0 },
      shots: { home: 0, away: 0 },
      shotsOnTarget: { home: 0, away: 0 },
      xg: { home: 0, away: 0 },
      fouls: { home: 0, away: 0 },
      corners: { home: 0, away: 0 },
    },
    possessionTime: { home: 0, away: 0 },
    keyframes: [],
    pending: [],
  };
}

export const attacking = (c: MatchContext): TeamState => c.teams[c.pos];
export const defending = (c: MatchContext): TeamState => c.teams[other(c.pos)];

/**
 * Ev sahibi avantajı, topa sahip takımın başarı oranlarına çarpan olarak: ev sahibi hücumda
 * (1 + 4·avantaj), deplasman hücumda (1 − 4·avantaj). Avantaj 0 ise etkisiz.
 */
export function homeOdds(c: MatchContext): number {
  const edge = c.pos === "home" ? c.cfg.homeAdvantage : -c.cfg.homeAdvantage;
  return 1 + MODEL.homeOdds * edge;
}

/** Topun şu anki konumunu kaydeder; nokta verilmezse bölge içinde görsel bir nokta seçilir. */
export function keyframe(c: MatchContext, point?: [number, number]): void {
  let xy = point;
  if (!xy) {
    const u = c.vis.next();
    const v = c.vis.next();
    xy = toAbs(c.pos, ...zonePoint(c.zone, u, v));
  }
  c.keyframes.push({ t: c.t, x: xy[0], y: xy[1], side: c.pos, holder: c.holder });
}

export function emit(
  c: MatchContext,
  type: MatchEventType,
  side: Side | null,
  player: number | null,
  extra: { target?: number; targetSide?: Side; xg?: number; at?: number } = {},
): void {
  c.pending.push({
    t: extra.at ?? c.t,
    type,
    side,
    player,
    target: extra.target ?? null,
    targetSide: extra.target !== undefined ? (extra.targetSide ?? side) : null,
    // Bölge her zaman topun o anki fiziksel yerinden hesaplanır (iki bakıştan da aynı sayı).
    zone: side ? outputZone(c.pos, c.zone) : null,
    xg: extra.xg ?? null,
  });
}

/** Saati ilerletir ve topa sahip olma süresini yazar. Saat `limit`i geçmez. */
export function advance(c: MatchContext, seconds: number): void {
  const until = Math.min(c.t + seconds, c.limit);
  c.possessionTime[c.pos] += until - c.t;
  c.t = until;
}

/** Bir aksiyonun süresi; tempo talimatı kısaltır. */
export function actionDuration(c: MatchContext): number {
  const [lo, hi] = MODEL.duration.action;
  return c.rng.range(lo, hi) * (1.12 - MODEL.duration.tempo * (attacking(c).ins.tempo - 3));
}
