import type { ConditionSample, MatchEventType, MatchStats, Score, Side } from "@kagz/shared";
import { moraleDecay } from "./condition";
import type { ShotRecord } from "./difficulty";
import { MODEL } from "./model";
import { scale, type ChanceQuality } from "./modifiers";
import { toAbs, type Keyframe } from "./positions";
import { Rng } from "./rng";
import type { TeamState } from "./team";
import type { EngineConfig } from "./types";
import { outputZone, zonePoint, type Zone } from "./zones";

/**
 * Çıktıya dönüşmeden önceki olay. Oyuncu kimliği olay anında çözülür: oyuncu değişikliğinden sonra
 * aynı yuvada başka oyuncu olabilir. (Motor mantığı kimliğe bakmaz; kimlik yalnızca çıktıya yazılır.)
 */
export interface PendingEvent {
  t: number;
  type: MatchEventType;
  side: Side | null;
  playerId: string | null;
  targetPlayerId: string | null;
  zone: number | null;
  xg: number | null;
  /** Gol zorluk puanı (yalnızca gol olaylarında, kendi kalesine gol hariç). */
  difficulty?: number;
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
  /** Oyuncu durumunun en son güncellendiği maç dakikası. */
  minute: number;
  /** Dakika başına 11+11 oyuncunun kondisyonu (maç ekranının kondisyon çubukları). */
  condition: ConditionSample[];
  /** Maçta sakatlanan oyuncular (sunucu sonraki maçlarda kadro dışı bırakır). */
  injuries: { side: Side; playerId: string; minute: number; matches: number }[];
  /** Topa sahip takım ve topu taşıyan yuva. */
  pos: Side;
  holder: number;
  /** Topun bölgesi, topa sahip takımın bakışından. */
  zone: Zone;
  /** Pozisyon kalitesi: 0 normal, 1 iyi (geri çevrim, ara pas), 2 net (adam geçildi). */
  quality: ChanceQuality;
  /** Kontra atakta kalan aksiyon sayısı (0 = kontra yok). */
  counter: number;
  /** Bu atakta yapılan başarılı çalım sayısı (gol zorluk puanı için). */
  possessionDribbles: number;
  /** Son şutun kaydı (gol zorluk puanı için). */
  lastShot: ShotRecord | null;
  /** Şu anki aksiyon kontra atağın parçası mı (adım başında belirlenir, top kaybında biter). */
  onCounter: boolean;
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
    minute: 0,
    condition: [],
    injuries: [],
    pos: "home",
    holder: 0,
    zone: { band: 2, lane: 1 },
    quality: 0,
    counter: 0,
    possessionDribbles: 0,
    lastShot: null,
    onCounter: false,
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
 * Topa sahip takımın başarı oranlarına gelen ortak çarpan:
 * - ev sahibi avantajı: ev sahibi hücumda (1 + 4·avantaj), deplasman hücumda (1 − 4·avantaj);
 * - maç içi moral farkı (küçük);
 * - kırmızı kartla eksik kalan oyuncular.
 * Avantaj ve moral farkı 0 ise etkisiz.
 */
export function successOdds(c: MatchContext): number {
  const edge = c.pos === "home" ? c.cfg.homeAdvantage : -c.cfg.homeAdvantage;
  const A = c.teams[c.pos];
  const D = c.teams[other(c.pos)];
  let odds = (1 + MODEL.homeOdds * edge) * scale(A.morale - D.morale, MODEL.morale.effect);
  // Kırmızı kartla eksik kalan takım: her eksik oyuncu için çarpan (üs yerine çarpma: birebir aynı).
  for (let i = 0; i < A.missing; i++) odds *= MODEL.discipline.manDown;
  for (let i = 0; i < D.missing; i++) odds /= MODEL.discipline.manDown;
  return odds;
}

/** Dakika başına kondisyon örneği (yuva sırasında, tamsayı). */
export function recordCondition(c: MatchContext): void {
  c.condition.push({
    minute: c.minute,
    home: c.teams.home.condition.map((v) => Math.round(v)),
    away: c.teams.away.condition.map((v) => Math.round(v)),
  });
}

/**
 * Saat ilerledikçe geçen her maç dakikası için oyuncu durumunu günceller: kondisyon düşer, moral
 * dengeye döner, etkin özellikler yeniden hesaplanır ve kondisyon örneği yazılır.
 */
export function tickMinutes(c: MatchContext, refresh: (team: TeamState) => void): void {
  const now = Math.floor(c.t / 60);
  while (c.minute < now) {
    c.minute++;
    for (const team of [c.teams.home, c.teams.away]) {
      for (let i = 0; i < team.condition.length; i++) {
        team.condition[i] = Math.max(MODEL.condition.floor, team.condition[i]! - team.drain[i]!);
      }
      team.morale = moraleDecay(team.morale);
      refresh(team);
    }
    recordCondition(c);
  }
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
  extra: {
    target?: number;
    targetSide?: Side;
    xg?: number;
    at?: number;
    playerSide?: Side;
    difficulty?: number;
  } = {},
): void {
  const playerSide = extra.playerSide ?? side;
  const targetSide = extra.targetSide ?? side;
  emitIds(
    c,
    type,
    side,
    playerSide && player !== null ? c.teams[playerSide].players[player]!.id : null,
    targetSide && extra.target !== undefined ? c.teams[targetSide].players[extra.target]!.id : null,
    {
      ...(extra.xg !== undefined ? { xg: extra.xg } : {}),
      ...(extra.at !== undefined ? { at: extra.at } : {}),
      ...(extra.difficulty !== undefined ? { difficulty: extra.difficulty } : {}),
    },
  );
}

/** Olayı oyuncu kimlikleriyle yazar (oyuncu değişikliği gibi yuvası olmayan oyuncular için). */
export function emitIds(
  c: MatchContext,
  type: MatchEventType,
  side: Side | null,
  playerId: string | null,
  targetPlayerId: string | null,
  extra: { xg?: number; at?: number; difficulty?: number } = {},
): void {
  c.pending.push({
    ...(extra.difficulty !== undefined ? { difficulty: extra.difficulty } : {}),
    t: extra.at ?? c.t,
    type,
    side,
    playerId,
    targetPlayerId,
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
