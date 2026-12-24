import type {
  ConditionSample,
  MatchEventType,
  MatchStats,
  Score,
  ShotKind as PublicShotKind,
  Side,
  TeamInstructions,
  Woodwork,
} from "@kagz/shared";
import { moraleDecay } from "./condition";
import type { ShotRecord } from "./difficulty";
import { MODEL } from "./model";
import { scale, type ChanceQuality } from "./modifiers";
import {
  toAbs,
  type BallPhase,
  type BeatenSpot,
  type CloseDown,
  type BrawlSpot,
  type DuelSpot,
  type Keyframe,
  type MarkDuty,
} from "./positions";
import type { PersonalStyle } from "./play-style";
import type { PressureLevel } from "./pressure";
import { Rng } from "./rng";
import { resolveMarking, type TeamShape, type TeamState } from "./team";
import type { EngineConfig, EnginePlayer, TacticSnapshot } from "./types";
import { outputZone, zoneKey, zonePoint, type Zone } from "./zones";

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
  /** Vuruş tipi (yalnızca şut olaylarında; GAME_DESIGN › Vuruş tipi). */
  shotKind?: PublicShotKind;
  /** Direğe çarpan şut (yalnızca `miss` olaylarında; GAME_DESIGN › Direk). */
  woodwork?: Woodwork;
  /** Olayın yazıldığı devre (maç saatine çevrilirken kullanılır). */
  period: number;
  /** Eklenen süre duyurusu (yalnızca `addedTime` olayında): dakika. */
  announced?: number;
}

/**
 * Bir devrenin saat bilgisi (sn): başladığı an (`start`, geçen süre), o andaki maç saati (`clock`),
 * normal sürenin bittiği maç saati (`regulationEnd`) ve devrenin bittiği an (`end`, geçen süre;
 * eklenen süre duyurulana kadar bilinmez: `Infinity`).
 */
export interface PeriodClock {
  start: number;
  clock: number;
  regulationEnd: number;
  end: number;
}

/** Şutun çekildiği yer: takıma göreli nokta (sonuca giren) ve görseldeki yeri (mutlak, desimetre). */
export interface ShotSpot {
  x: number;
  y: number;
  at: [number, number];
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
  /** Oyuncu durumunun en son güncellendiği maç dakikası (geçen süre; uzatma dakikaları dahil). */
  minute: number;
  /**
   * Devreler (GAME_DESIGN › Uzatma dakikaları): 0 ilk yarı, 1 ikinci yarı, 2 kupa uzatması. `t`
   * geçen süredir; maç saati devrenin başındaki saatten sayılır (`clockSeconds`).
   */
  periods: PeriodClock[];
  /** İlk yarının sonuna eklenen süre (dakika); ikinci yarıda emir dakikası bundan hesaplanır. */
  firstHalfAdded: number;
  /** Biriken, henüz işlenmemiş duraklama (sn): bir sonraki ölü topta saatten düşer (`settle`). */
  owed: number;
  /** Bu devrede işlenen duraklama (sn): devre sonunda eklenen süreyi belirler. */
  paused: number;
  /** Son dakika güncellemesinden beri işlenen duraklama (sn): duraklamada kondisyon düşmez. */
  pausedSinceTick: number;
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
  /** Sıradaki aksiyon serbest vuruşun kendisi: vuran topu sürmez, ayağından çıkarır. */
  deadBall: boolean;
  /** Son şutun kaydı (gol zorluk puanı için). */
  lastShot: ShotRecord | null;
  /**
   * Topun ayağa geldiği yer, son bantlarda: `rank` sıradaki aksiyonu seçen çekim (0–1). Ceza
   * sahasında kaleyi görme açısının sırasıdır (`zones.ts` › `boxSpot`); dışarıda büyükse oyuncu şut
   * adayıdır. `point`: şutun çekileceği yer (şut adayı değilse null): `x`, `y` takıma göreli (sonuca
   * giren: xG, gol zorluğu), `at` görseldeki yeri (mutlak, desimetre). `side` ve `holder` topun
   * kimin ayağında olduğu. Bir sonraki adım onu tüketir.
   */
  spot: {
    rank: number;
    point: ShotSpot | null;
    side: Side;
    holder: number;
    /** Topu alanın üstündeki baskı (`pressure.ts`). */
    pressure: PressureLevel;
  } | null;
  /** Şu anki aksiyon kontra atağın parçası mı (adım başında belirlenir, top kaybında biter). */
  onCounter: boolean;
  /** Top kazanıldıktan sonra "top kazanınca" talimatının geçerli olduğu kalan aksiyon sayısı. */
  regainWindow: number;
  /** Şu anki aksiyon o pencerenin içinde mi (adım başında belirlenir). */
  inTransition: boolean;
  /**
   * Açık oyunda top kaybından sonra, topu kaybeden takımın "top kaybedince" talimatının geçerli
   * olduğu kalan rakip aksiyon sayısı (duran topta ve kaleci topu tutunca 0).
   */
  lossWindow: number;
  /** Şu anki aksiyon o pencerenin içinde mi (adım başında belirlenir). */
  afterLoss: boolean;
  /** Savunanın presi kırıldı: boşluğun sürdüğü kalan aksiyon sayısı (`pressure.ts`). */
  beatenWindow: number;
  /** Şu anki aksiyon o pencerenin içinde mi (adım başında belirlenir). */
  pressBeaten: boolean;
  score: Score;
  stats: Required<MatchStats>;
  possessionTime: Record<Side, number>;
  keyframes: Keyframe[];
  /** Bir sonraki top kaydına vuruşla gidilecek (görsel): vuruş anı (yoksa varıştan geriye) ve hız. */
  pendingKick: { at?: number; speed: number } | null;
  /** Son şutun anı (görsel: top ağlara / kaleciye / auta bu andan uçar). */
  shotAt: number;
  /** Görsel hareket için zaman çizelgesi: talimat değişiklikleri ve oyuncu değişiklikleri. */
  insChanges: { t: number; side: Side; ins: TeamInstructions }[];
  subs: { t: number; side: Side; slot: number; player: EnginePlayer }[];
  /** Senaryoda formasyon değişiklikleri (paket 2). */
  shapeChanges: { t: number; side: Side; shape: TeamShape }[];
  /** Taktik geçmişi (`MatchResult.tactics`; `tactic-log.ts`). */
  tactics: TacticSnapshot[];
  /** Yakın ve çift markaj görevleri değiştikçe (görsel; `noteMarking`). */
  markDuties: MarkDuty[];
  /** Dakikası gelmiş ama henüz uygulanmamış canlı emri olan taraf mı (`live-orders.ts`). */
  orderDue: (side: Side) => boolean;
  /** Canlı taktikte oyuncu talimatı değişiklikleri: yuvaya göre yeni talimatlar (o an sahadakilerin). */
  personalChanges: { t: number; side: Side; personal: (PersonalStyle | undefined)[] }[];
  /**
   * Kornerde yerleşim ağırlıkları (görsel): hücumda hava topu hedefleri, savunmada kendi ceza
   * sahasının ağırlıkları. Değiştikçe kaydedilir; böylece bir değişiklik öncesindeki konumları etkilemez.
   */
  boxWeights: { t: number; side: Side; attack: number[]; defend: number[] }[];
  /** Maçtaki kavga (en çok bir; GAME_DESIGN › Derbiler › Kavga). Görsel hareket için yeri ve karışanlar. */
  brawls: BrawlSpot[];
  /** İkili mücadeleler (top kapma, faul, çalım; yalnızca görsel hareket için). */
  duels: DuelSpot[];
  /** Geçilen savunmacılar (yalnızca görsel hareket için; bkz. `BeatenSpot`). */
  beaten: BeatenSpot[];
  /** Şut yerindeki oyuncuya çıkışlar (yalnızca görsel; bkz. `CloseDown`). */
  closeDowns: CloseDown[];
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
    periods: [{ start: 0, clock: 0, regulationEnd: cfg.matchLengthSeconds / 2, end: Infinity }],
    firstHalfAdded: 0,
    owed: 0,
    paused: 0,
    pausedSinceTick: 0,
    condition: [],
    injuries: [],
    pos: "home",
    holder: 0,
    zone: { band: 2, lane: 1 },
    quality: 0,
    counter: 0,
    possessionDribbles: 0,
    deadBall: false,
    lastShot: null,
    spot: null,
    onCounter: false,
    regainWindow: 0,
    inTransition: false,
    lossWindow: 0,
    afterLoss: false,
    beatenWindow: 0,
    pressBeaten: false,
    score: { home: 0, away: 0 },
    stats: {
      possession: { home: 0, away: 0 },
      shots: { home: 0, away: 0 },
      shotsOnTarget: { home: 0, away: 0 },
      xg: { home: 0, away: 0 },
      fouls: { home: 0, away: 0 },
      corners: { home: 0, away: 0 },
      offsides: { home: 0, away: 0 },
    },
    possessionTime: { home: 0, away: 0 },
    keyframes: [],
    pendingKick: null,
    shotAt: 0,
    insChanges: [],
    subs: [],
    shapeChanges: [],
    tactics: [],
    personalChanges: [],
    markDuties: [],
    orderDue: () => false,
    boxWeights: [],
    brawls: [],
    duels: [],
    beaten: [],
    closeDowns: [],
    pending: [],
  };
}

export const attacking = (c: MatchContext): TeamState => c.teams[c.pos];
export const defending = (c: MatchContext): TeamState => c.teams[other(c.pos)];

/**
 * Topa sahip takımın başarı oranlarına gelen ortak çarpan:
 * - ev sahibi avantajı: ev sahibi hücumda (1 + 4·avantaj), deplasman hücumda (1 − 4·avantaj);
 * - maç içi moral farkı (küçük);
 * - kırmızı kartla eksik kalan oyuncular;
 * - taktik uyumu: yeni formasyonuna alışmamış takım hücumda da savunmada da verim kaybeder.
 * Avantaj ve moral farkı 0, takımlar formasyonlarına alışkınsa etkisiz.
 */
export function successOdds(c: MatchContext): number {
  const edge = c.pos === "home" ? c.cfg.homeAdvantage : -c.cfg.homeAdvantage;
  const A = c.teams[c.pos];
  const D = c.teams[other(c.pos)];
  let odds = (1 + MODEL.homeOdds * edge) * scale(A.morale - D.morale, MODEL.morale.effect);
  // Kırmızı kartla eksik kalan takım: her eksik oyuncu için çarpan (üs yerine çarpma: birebir aynı).
  for (let i = 0; i < A.missing; i++) odds *= MODEL.discipline.manDown;
  for (let i = 0; i < D.missing; i++) odds /= MODEL.discipline.manDown;
  // Tam uyumda çarpan tam 1'dir: sonuç birebir aynı kalır.
  odds *= A.familiarity;
  odds /= D.familiarity;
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
    // Duraklamada (gol sevinci, oyuncu değişikliği, kart…) oyun durur: o süre kadar kondisyon düşmez.
    const rest = Math.min(60, c.pausedSinceTick);
    c.pausedSinceTick -= rest;
    const active = (60 - rest) / 60;
    // Tembel oyuncu (GAME_DESIGN › Kişilik maçta): maç saati 75:00'ı geçince kondisyonu daha hızlı
    // düşer. Biten dakikanın başındaki maç saatine bakılır.
    const lateDrain =
      clockAt(c, (c.minute - 1) * 60) >= MODEL.personality.lazyFromMinute * 60
        ? 1 + Math.max(0, c.cfg.personality.lazyLateDrain)
        : 1;
    for (const team of [c.teams.home, c.teams.away]) {
      for (let i = 0; i < team.condition.length; i++) {
        const drain =
          lateDrain !== 1 && team.players[i]!.personality === "lazy"
            ? team.drain[i]! * lateDrain
            : team.drain[i]!;
        team.condition[i] = Math.max(MODEL.condition.floor, team.condition[i]! - drain * active);
      }
      team.morale = moraleDecay(team.morale);
      refresh(team);
    }
    recordCondition(c);
  }
}

/** Bir sonraki top kaydına top vuruşla gider (görsel). `at` verilmezse varış anından geriye. */
export function kickTo(c: MatchContext, speed: number, at?: number): void {
  c.pendingKick = at === undefined ? { speed } : { at, speed };
}

/**
 * Topun şu anki konumunu kaydeder (görsel); nokta verilmezse bölge içinde görsel bir nokta seçilir.
 * Bekleyen vuruş varsa (ve duran top değilse) top buraya o vuruşla gelir.
 */
export function keyframe(
  c: MatchContext,
  point?: [number, number],
  opts: {
    phase?: BallPhase;
    place?: boolean;
    holder?: number;
    side?: Side;
    at?: number;
    /** Top buraya bir yere (direk) çarpıp gelir: `[x, y]` desimetre, `z` metre. */
    via?: Keyframe["via"];
    /** Bloklanan şut (bkz. `Keyframe.block`). */
    block?: Keyframe["block"];
    /** Kaçan pas (bkz. `Keyframe.stray`). */
    stray?: boolean;
  } = {},
): void {
  let xy = point;
  if (!xy) {
    const u = c.vis.next();
    const v = c.vis.next();
    xy = toAbs(c.pos, ...zonePoint(c.zone, u, v));
  }
  const kick = !opts.place ? c.pendingKick : null;
  c.pendingKick = null;
  c.keyframes.push({
    // `at`: geçmişe tarihli kayıt (ör. autta top, vuruştan birkaç saniye önce yerine konur).
    t: opts.at ?? c.t,
    x: xy[0],
    y: xy[1],
    side: opts.side ?? c.pos,
    holder: opts.holder ?? c.holder,
    ...(kick ? { speed: kick.speed, ...(kick.at !== undefined ? { kickAt: kick.at } : {}) } : {}),
    ...(opts.place ? { place: true } : {}),
    ...(kick && opts.via ? { via: opts.via } : {}),
    ...(kick && opts.block ? { block: opts.block } : {}),
    ...(kick && opts.stray ? { stray: true } : {}),
    phase: opts.phase ?? "open",
  });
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
    shotKind?: PublicShotKind;
    woodwork?: Woodwork;
    announced?: number;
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
      ...(extra.shotKind !== undefined ? { shotKind: extra.shotKind } : {}),
      ...(extra.woodwork !== undefined ? { woodwork: extra.woodwork } : {}),
      ...(extra.announced !== undefined ? { announced: extra.announced } : {}),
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
  extra: {
    xg?: number;
    at?: number;
    difficulty?: number;
    shotKind?: PublicShotKind;
    woodwork?: Woodwork;
    announced?: number;
  } = {},
): void {
  c.pending.push({
    ...(extra.difficulty !== undefined ? { difficulty: extra.difficulty } : {}),
    ...(extra.shotKind !== undefined ? { shotKind: extra.shotKind } : {}),
    ...(extra.woodwork !== undefined ? { woodwork: extra.woodwork } : {}),
    ...(extra.announced !== undefined ? { announced: extra.announced } : {}),
    period: c.periods.length - 1,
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

/**
 * Olayın maç dakikası; eklenen sürede dakika devrenin son dakikasında kalır ve `added` eklenen
 * sürenin kaçıncı dakikası olduğunu söyler ("45+2" → 45 ve 2). Devrenin bittiği andaki olaylarda
 * (devre düdüğü, süre dolarken kullanılan duran top) dakika dolmuştur: `added` eklenen toplam süre.
 */
export function eventMinute(p: PeriodClock, t: number): { minute: number; added?: number } {
  const clock = p.clock + (t - p.start);
  const last = p.regulationEnd / 60;
  const over = clock - p.regulationEnd;
  const atEnd = t >= p.end;
  if (over > 0) {
    const whole = Math.floor(over / 60);
    return { minute: last, added: atEnd && whole * 60 === over ? whole : whole + 1 };
  }
  return { minute: Math.min(last, Math.floor(clock / 60) + (atEnd ? 0 : 1)) };
}

/** Maç saati (sn): devrenin başındaki saat + devrede geçen süre; eklenen sürede 45:00 / 90:00'ı geçer. */
export function clockSeconds(c: MatchContext): number {
  const p = c.periods[c.periods.length - 1]!;
  return p.clock + (c.t - p.start);
}

/** Geçen sürenin `t` anındaki (sn) maç saati: o anı içeren devreye göre (`clockSeconds` gibi). */
export function clockAt(c: MatchContext, t: number): number {
  let p = c.periods[0]!;
  for (const period of c.periods) if (period.start <= t) p = period;
  return p.clock + (t - p.start);
}

/**
 * Senaryoların ve planlı oyuncu değişikliklerinin saati: ilk yarının eklenen süresi 45. dakikadan
 * sayılmaz (saat 44:59'da bekler, devre düdüğüyle 45:00 olur). Böylece "45. dakikaya kadar" süren
 * senaryo devre arasına kadar sürer, 46. dakikanın değişikliği ikinci yarıda yapılır.
 */
export function scenarioSeconds(c: MatchContext): number {
  const clock = clockSeconds(c);
  const p = c.periods[c.periods.length - 1]!;
  if (c.periods.length > 1 || clock < p.regulationEnd) return clock;
  return c.t >= p.end ? p.regulationEnd : p.regulationEnd - 1;
}

/** Devre arasında uygulanan emirlerin dakikası (shared `HALF_TIME_MINUTE` ile aynı; test eder). */
export const HALF_TIME_ORDER_MINUTE = 45;

/**
 * Canlı emirlerin dakikası (shared `liveOrderTime`): maç saatinin geçen tam dakikası. İlk yarının
 * eklenen süresinde 44'te kalır (45 = devre arası); sonrasında ilk yarının eklenen süresi düşülür.
 */
export function orderMinute(c: MatchContext, minute = c.minute): number {
  return c.periods.length === 1
    ? Math.min(minute, HALF_TIME_ORDER_MINUTE - 1)
    : minute - c.firstHalfAdded;
}

/** Markaj görevlerini yeniden seçer (`team.ts` › `resolveMarking`) ve ekran için kaydeder. */
export function refreshMarking(c: MatchContext): void {
  resolveMarking(c.teams.home, c.teams.away);
  for (const side of ["home", "away"] as const) {
    const team = c.teams[side];
    const rival = c.teams[other(side)];
    const pairs: [number, number][] = [];
    if (team.markerSlot >= 0) pairs.push([team.markerSlot, rival.markedSlot]);
    for (const marker of team.doubleMarkers) pairs.push([marker, rival.doubleMarkedSlot]);
    const last = c.markDuties.filter((d) => d.side === side).at(-1)?.pairs ?? [];
    if (pairs.join() !== last.join()) c.markDuties.push({ t: c.t, side, pairs });
  }
}

/** Duraklama borcu (sn; `MODEL.stoppage.pause`): bir sonraki ölü topta saatten düşer. */
export function owe(c: MatchContext, seconds: number): void {
  c.owed += seconds;
}

/**
 * Ölü top: biriken duraklama saatten düşer. Top oyunda değildir (topa sahip olma süresine yazılmaz,
 * kondisyon düşmez); devrenin sonunda aynı süre eklenir (GAME_DESIGN › Uzatma dakikaları).
 */
export function settle(c: MatchContext): void {
  if (c.owed <= 0) return;
  const until = Math.min(c.t + c.owed, c.limit);
  c.paused += until - c.t;
  c.pausedSinceTick += until - c.t;
  c.t = until;
  c.owed = 0;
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

const OWN_BOX = zoneKey({ band: 0, lane: 1 });

/** Kornerde yerleşim ağırlıkları değiştiyse kaydeder (görsel; bkz. `boxWeights`). */
export function recordBoxWeights(c: MatchContext): void {
  for (const team of [c.teams.home, c.teams.away]) {
    const attack = team.aerialTargets;
    const defend = team.defendWeights[OWN_BOX]!;
    let last: MatchContext["boxWeights"][number] | undefined;
    for (let i = c.boxWeights.length - 1; i >= 0; i--) {
      if (c.boxWeights[i]!.side === team.side) {
        last = c.boxWeights[i];
        break;
      }
    }
    const same = (a: readonly number[], b: readonly number[]) =>
      a.length === b.length && a.every((v, i) => v === b[i]);
    if (last && same(last.attack, attack) && same(last.defend, defend)) continue;
    c.boxWeights.push({ t: c.t, side: team.side, attack: [...attack], defend: [...defend] });
  }
}
