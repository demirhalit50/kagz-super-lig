import { goalReaction } from "./goal-reaction";
import { releaseLead } from "./finishing";
import type { Cheer } from "./cheer";
import { planIntervention, openFinish, type KeeperPlan } from "./keeper-plan";
import {
  variation,
  finishHeight,
  missTarget,
  finishTarget,
  saveStep,
  stepOffset,
  type SideStep,
} from "./placement";
import { fullDive, riseTime } from "./keeper-rise";
import { inOffFrame, type FramePart } from "./off-frame";
import type { PassPlan } from "./pass-kinds";
import { passSpot, type GroundPass, type Crossing } from "./ground-pass";
import { recoverHeader, markAir, planAir, reception, type AirPlay, type Delivery } from "./aerial";
import { approachPlan, type ApproachPlan } from "./shot-steps";
import { clearLane, fairBend, runOff, shotSeed } from "./shot-kinds";
import { readStrike, strikePlan, type StrikePlan } from "./technique";
import {
  prepareBall,
  type Preparation,
  drivePath,
  driveHeight,
  drivePosition,
  type DrivenShot,
  sendOut,
} from "./strike";
import {
  PITCH_LENGTH,
  PITCH_WIDTH,
  type MatchEvent,
  type MatchLineups,
  type PositionFrame,
  type ShotKind,
  type Side,
} from "@kagz/shared";
import { interpolateFrame, lineupsAt, sentOffIds } from "@/features/match/replay";
import { departure, playFrame, saveTime, releaseAfter, spillsOf, trackOf } from "./play-track";
import { FOUL_LEAD } from "./staging";
import { crossPlan, loftYaw, type Loft } from "./cross-kinds";

/**
 * 3D gol tekrarının zamanlaması (Halit kararı, 2026-12-01): golden 12 sn önce başlar (duran topta
 * vuruştan 2,5 sn önce; 2026-12-03), 2 sn sonra
 * biter; golden önceki son 3 sn yarım hızda (ağır çekim) oynar.
 */
export const CLIP_BEFORE_SECONDS = 12;
export const CLIP_AFTER_SECONDS = 2;
export const SLOW_WINDOW_SECONDS = 3;
export const SLOW_RATE = 0.5;
/** Duran toptan gelen golde tekrar, vuruştan bu kadar önce başlar (Halit kararı, 2026-12-03). */
export const SET_PIECE_LEAD_SECONDS = 2.5;
/**
 * Gol tekrarı ağır çekimden sonra sevinçle sürer (Burak, 2026-12-21): golcü sevinir, takım
 * arkadaşları koşup toplanır. Bu bölüm normal hızda oynar.
 */
export const CELEBRATION_TAIL_SECONDS = 3;

export interface GoalClip {
  /** Tekrarın odağı: gol olayı (fırsatta şut, kavgada kavga olayı). */
  goal: MatchEvent;
  /** Tekrarın başı ve sonu (maç saati, sn). */
  start: number;
  end: number;
  /** Ağır çekimin başladığı maç saati. */
  slowFrom: number;
  /** Ağır çekimin bittiği maç saati (sonrası sevinç, normal hızda); yoksa sona kadar. */
  slowTo?: number;
  /** Golü atan takım (kendi kalesine golde yararlanan takım). */
  side: Side;
  /** Hücum edilen kale: ev sahibi x = PITCH_LENGTH yönüne hücum eder. */
  goalX: number;
}

/** `t` anındaki (ya da ona en yakın) gol olayından tekrar aralığını çıkarır. */
export function goalClip(events: MatchEvent[], t: number): GoalClip | null {
  let goal: MatchEvent | null = null;
  for (const e of events) {
    if (e.type !== "goal" || !e.side) continue;
    if (!goal || Math.abs(e.t - t) < Math.abs(goal.t - t)) goal = e;
  }
  if (!goal?.side) return null;
  const clip = momentClip(events, goal, goal.t, goal.side);
  return { ...clip, slowTo: clip.end, end: clip.end + CELEBRATION_TAIL_SECONDS };
}

/**
 * Büyük fırsat tekrarı (3D maç özeti; Hamıbıra kararı, 2026-12-05): `t` anındaki (ya da ona en
 * yakın) şut, golle aynı zamanlamayla oynar; an, şutun sonucudur (kurtarış, engelleme ya da auta).
 * `goal` alanı şut olayıdır: altında sarı halka şutu çekende olur, sevinç yoktur.
 */
export function chanceClip(events: MatchEvent[], t: number): GoalClip | null {
  let index = -1;
  events.forEach((e, k) => {
    if (e.type !== "shot" || !e.side) return;
    if (index < 0 || Math.abs(e.t - t) < Math.abs(events[index]!.t - t)) index = k;
  });
  const shot = events[index];
  if (!shot?.side) return null;
  const outcome = events.slice(index + 1, index + 4).find((e) => SHOT_OUTCOMES.has(e.type));
  return momentClip(events, shot, Math.max(shot.t, outcome?.t ?? shot.t), shot.side);
}

/** Şutun sonucu olan olaylar. */
const SHOT_OUTCOMES = new Set<MatchEvent["type"]>(["goal", "save", "block", "miss"]);

/**
 * Tekrar aralığı: an (`at`) öncesi 12 sn, sonrası 2 sn, son 3 sn ağır çekim. Önceki başlama
 * vuruşundan önceye gitmez; pencerede duran top bekleyişi varsa vuruştan biraz önce başlar.
 */
function momentClip(events: MatchEvent[], focus: MatchEvent, at: number, side: Side): GoalClip {
  // Tekrar, andan önceki son başlama vuruşundan (devre başı ya da önceki gol) önceye gitmez.
  let floor = 0;
  for (const e of events) {
    if (e.t >= at) break;
    if (e.type === "kickoff") floor = e.t;
  }
  let start = Math.max(floor, at - CLIP_BEFORE_SECONDS);
  // Pencerede korner ya da serbest vuruş bekleyişi varsa tekrar vuruştan biraz önce başlar
  // (Halit kararı, 2026-12-03): yoksa tekrarın çoğu oyuncuların beklemesiyle geçer.
  for (let k = 0; k < events.length; k++) {
    const e = events[k]!;
    if (e.t >= at) break;
    const kick = events[k + 1];
    // Bekleyiş pencereye taşıyorsa (vuruş pencerenin içinde).
    if (!WAITS.has(e.type) || !kick || kick.t <= start) continue;
    start = Math.max(start, Math.min(at, kick.t) - SET_PIECE_LEAD_SECONDS);
  }
  return {
    goal: focus,
    start,
    end: at + CLIP_AFTER_SECONDS,
    slowFrom: Math.max(start, at - SLOW_WINDOW_SECONDS),
    side,
    goalX: side === "home" ? PITCH_LENGTH : 0,
  };
}

/** Tekrarın zaman aralığı (gol ya da kavga). */
export type ClipWindow = Pick<GoalClip, "start" | "end" | "slowFrom" | "slowTo">;

/** Tekrarın gerçek süresi (sn, 1x hızda). */
export function clipRealDuration(c: ClipWindow): number {
  const slowTo = c.slowTo ?? c.end;
  return c.slowFrom - c.start + (slowTo - c.slowFrom) / SLOW_RATE + (c.end - slowTo);
}

/** Gerçek süre (sn) → maç saati. Ağır çekim bölümünde saat yarım hızda ilerler. */
export function clipMatchTime(c: ClipWindow, real: number): number {
  const normal = c.slowFrom - c.start;
  if (real <= normal) return c.start + Math.max(0, real);
  const slowTo = c.slowTo ?? c.end;
  const slowReal = (slowTo - c.slowFrom) / SLOW_RATE;
  if (real <= normal + slowReal) return c.slowFrom + (real - normal) * SLOW_RATE;
  return Math.min(c.end, slowTo + (real - normal - slowReal));
}

/** Golü atanın konum dizisindeki yeri (taraf + yuva). Bulunamazsa null. */
export function scorerSlot(
  lineups: MatchLineups | null,
  events: MatchEvent[],
  goal: MatchEvent,
): { side: Side; slot: number } | null {
  const count = events.findIndex((e) => e.seq === goal.seq);
  const now = lineupsAt(lineups, events, count < 0 ? events.length : count);
  if (!now || !goal.playerId) return null;
  for (const side of ["home", "away"] as const) {
    const entry = now[side].find((p) => p.playerId === goal.playerId);
    if (entry) return { side, slot: entry.slot };
  }
  return null;
}

/** Havada giden toplar ve tepe yükseklikleri (metre). */
const ARC_PEAK: Partial<Record<MatchEvent["type"], number>> = {
  longBall: 7,
  cross: 4,
  corner: 5,
  freeKick: 2.5,
};
/** Kale yüksekliği 2,44 m; top direğin altından girer. */
const MAX_GOAL_HEIGHT = 2.2;

/** Şutun karelerdeki uçuşu (maç saati, sn): topun ayaktan çıktığı ve kaleciye / kaleye vardığı an. */
type ShotTiming = readonly [number, number, DrivenShot?, number?];
export type ShotFlights = ReadonlyMap<number, ShotTiming>;

/**
 * Topun yüksekliği (metre). Uzun top, orta, korner ve serbest vuruşta motorun kaydettiği yükseklik
 * (`recorded`, o andaki karenin yüksekliği; yükseklik kaydı olmayan eski maçlarda `undefined`):
 * top 2D'deki uçuşuyla aynı anda iner. Kayıt yoksa olay türünden tahmin edilir (Halit kararı,
 * 2026-12-01): orta, uzun top, korner ve serbest vuruş yay çizer. Şut kaleye zorluğuna göre
 * yüksekte girer (zor gol köşeye); yayı `flights`'taki gerçek uçuş süresinde çizilir (yoksa şut
 * olayından sonucuna). Ötekiler yerde. Rastgelelik yoktur.
 */
export function ballHeight(
  events: MatchEvent[],
  t: number,
  recorded?: number,
  flights?: ShotFlights,
): number {
  // Kurtarıştan sonraki olay erken yazılsa bile topun aradaki
  // son karelerini çime düşürme.
  if (flights)
    for (const [start, end, path] of flights.values()) {
      if (path && t >= (path.cross?.start ?? start) && t <= end) return driveHeight(path, t);
      const off = path?.missed ? runOff(path, t - end) : null;
      if (off) return off.height;
    }
  let i = -1;
  for (let k = 0; k < events.length; k++) {
    if (events[k]!.t > t) break;
    i = k;
  }
  // Karelerde vuruş olaydan erken gelebilir. Önceki pasın yayı şutu bastırmasın.
  const upcoming = events[i + 1];
  if (upcoming?.type === "shot" && t >= (flights?.get(upcoming.seq)?.[0] ?? Infinity)) i++;
  // Şutun sonucu (gol, kurtarış) karelerde top varmadan yazılmışsa top hâlâ şutun yayında.
  const before = events[i - 1];
  const late = before?.type === "shot" ? flights?.get(before.seq) : undefined;
  if (late && t < late[1]) i--;
  else if (late && (events[i]?.type === "goal" || events[i]?.type === "save")) {
    // Ağlara giren top, girdiği yükseklikten yere düşer.
    const fall = t - late[1];
    // Yakın ikinci şutta topu vuruş anına kadar yere indir. Çelme
    // yüksekliği ve ikinci şutun çıkış saati aynı yayda birleşir.
    if (events[i]?.type === "save" && upcoming?.type === "shot" && upcoming.shotKind === "foot") {
      const dt = (flights?.get(upcoming.seq)?.[0] ?? upcoming.t) - late[1];
      if (dt > 0 && dt <= 2 && fall <= dt) {
        const y = late[2]?.height ?? late[3] ?? shotEnd(before!, events[i]!);
        const u = fall / dt;
        return (1 - u) * (y + Math.min(1.6, (GRAVITY / 2) * dt * dt) * u);
      }
    }
    return Math.max(
      0,
      (late[2]?.height ?? late[3] ?? shotEnd(before!, events[i]!)) - (GRAVITY / 2) * fall * fall,
    );
  }
  const e = events[i];
  const next = events[i + 1];
  if (!e || !next || next.t <= e.t) return 0;
  // Direğe çarpan şut: yüksekliği motor kaydeder (top direğe çarptığı yükseklikte varır, sonra
  // yere iner).
  if ((e.type === "shot" && next.woodwork) || e.woodwork) return recorded ?? 0;
  if (e.type === "shot" && next.type === "block" && t >= (flights?.get(e.seq)?.[1] ?? Infinity))
    return recorded ?? 0;
  const [t0, t1] = (e.type === "shot" ? flights?.get(e.seq) : undefined) ?? [e.t, next.t];
  const s = t1 > t0 ? Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : 1;
  const arc = (peak: number) => peak * 4 * s * (1 - s);
  // Taç: top atanın elinde göğüs hizasında, atıştan önce başının üstüne kalkar; atış oradan
  // alçalarak yay çizer.
  if (e.type === "throwIn") {
    const raise = Math.min(1, Math.max(0, (t - (next.t - THROW_IN_RAISE_SECONDS)) / 0.4));
    return 1.1 + (THROW_IN_HEIGHT - 1.1) * raise;
  }
  if (e.type === "pass" && events[i - 1]?.type === "throwIn") {
    return THROW_IN_HEIGHT * (1 - s) + arc(1.2);
  }
  // Uzun taç: top ceza sahasına orta gibi yüksek yay çizer.
  if (e.type === "longThrow") return THROW_IN_HEIGHT * (1 - s) + arc(LONG_THROW_PEAK);
  if (e.type === "shot") {
    if (t < t0) return recorded ?? 0;
    // Kayıttaki kurtarış ya da gol olayı temastan sonra da gelebilir.
    // Aradaki karelerde eski şut yüksekliğine bir anlığına sıçrama.
    const flight = flights?.get(e.seq);
    if ((next.type === "save" || next.type === "goal") && flight?.[2] && t >= t1) {
      return Math.max(0, flight[2].height - (GRAVITY / 2) * (t - t1) ** 2);
    }
    return shotArc(e.shotKind, flight?.[3] ?? shotEnd(e, next), t1 - t0, s);
  }
  const peak = ARC_PEAK[e.type];
  if (!peak) return 0;
  if (recorded !== undefined) return recorded;
  if (SET_PIECES.has(e.type)) {
    // Korner ve serbest vuruş olayı top yerine konunca gelir; vuruş sıradaki olaydan hemen önce.
    // Bekleyişte top yerde durur, yay yalnızca son uçuş süresinde çizilir.
    const from = Math.max(e.t, next.t - SET_PIECE_FLIGHT_SECONDS);
    if (t <= from) return 0;
    const f = Math.min(1, (t - from) / (next.t - from));
    return peak * 4 * f * (1 - f);
  }
  return arc(peak);
}

// Yolu doğrudan örneklenmeyen eski vuruşlarda da kaleci ve top aynı yayı kullanır.
function shotArc(kind: ShotKind | null | undefined, end: number, seconds: number, s: number) {
  const start = kind === "header" ? 1.65 : kind === "volley" ? 0.65 : kind === "bicycle" ? 1.35 : 0;
  const duration = Math.min(2, Math.max(0, seconds));
  return start * (1 - s) + end * s + (GRAVITY / 2) * duration ** 2 * s * (1 - s);
}

/** Şutun kaleye vardığı yükseklik (m): golde zorluk yüksekse köşeye; kaçanda olay sırasından. */
function shotEnd(shot: MatchEvent, outcome: MatchEvent): number {
  if (outcome.type === "save") {
    const xg = shot.xg ?? 0.2;
    if (xg < CATCH_MAX_XG) return 1.18;
    if (xg >= BLOCK_MIN_XG) return 0.68;
    // Uzak şutlarda üst köşe, yakın vuruşlarda alçak refleks kurtarışı.
    return 2.18 - (1.78 * (xg - CATCH_MAX_XG)) / (BLOCK_MIN_XG - CATCH_MAX_XG);
  }
  // Kısa uçuşlarda finishHeight korunan başlangıç yüksekliğini kullanır.
  // Yalnız açık oyunda ve direğe değmeyen ayak gollerinde görsel hedefi çeşitlendir.
  if (
    outcome.type === "goal" &&
    !outcome.woodwork &&
    shot.shotKind === "foot" &&
    shot.snapshot &&
    shot.side
  ) {
    const [x, y] = shot.snapshot.ball;
    const range =
      Math.hypot((shot.side === "home" ? PITCH_LENGTH : 0) - x, y - PITCH_WIDTH / 2) / 10;
    if (range >= 3 && range < 9) {
      const r = shotSeed(x, y, shot.t);
      const height =
        r < 0.26 ? 0.14 + 1.1 * r : r < 0.62 ? 0.55 + (r - 0.26) * 1.95 : 1.43 + (r - 0.62) * 1.76;
      return Math.min(height, range * 0.39, MAX_GOAL_HEIGHT);
    }
  }
  return outcome.type === "goal"
    ? 0.3 + ((outcome.difficulty ?? 40) / 100) * (MAX_GOAL_HEIGHT - 0.3)
    : 1 + (shot.seq % 3) * 0.4;
}
/** Yerçekimi (m/sn²): ağa giren topun düşüşü. */
const GRAVITY = 9.81;
/** Top yerine konup beklenen olaylar (vuruş sıradaki olayla gelir). */
const SET_PIECES = new Set<MatchEvent["type"]>(["corner", "freeKick"]);
/** Tekrarı kısaltan bekleyişler: duran toplar, taç ve aut. */
const WAITS = new Set<MatchEvent["type"]>([...SET_PIECES, "throwIn", "goalKick"]);
/** Taçta topun atan oyuncunun başının üstündeki yüksekliği (m). */
const THROW_IN_HEIGHT = 2.2;
/** Uzun taçta yayın tepesi (m). */
const LONG_THROW_PEAK = 4;
/** Taçta atandan önce topun başın üstüne kalktığı süre (sn). */
const THROW_IN_RAISE_SECONDS = 1;
/** Duran topta topun havada kaldığı süre (sn). */
const SET_PIECE_FLIGHT_SECONDS = 1.5;

/** Desimetre (motor) → metre, saha ortası sıfır. Three.js'te x uzunluk, z en, y yukarı. */
export const toWorld = (x: number, y: number): [number, number] => [
  (x - PITCH_LENGTH / 2) / 10,
  (y - PITCH_WIDTH / 2) / 10,
];

/**
 * Oyuncu hareketleri. Futbol hareketleri Mixamo'nun Soccer Game Pack'inden (Halit kararı,
 * 2026-12-04 ve 2026-12-05; dosya yoksa yedek hareketler, `players.ts` › ONE_SHOT).
 */
export type ActionKind =
  /** Kısa pas: elle bacak salınımı. */
  | "kick"
  /** Ayakla şut: koşarak vuruş. */
  | "strike"
  /** Uzun top, orta, korner ve serbest vuruş. */
  | "kickLong"
  | "penaltyKick"
  /** Pası karşılama (top ayağa gelince sürüş başlar). */
  | "receive"
  | "header"
  | "volley"
  | "bicycle"
  | "dive"
  /** Gol yerken kalecinin uçup kaçırması. */
  | "concede"
  | "catch"
  /** Yakından şutu kalecinin vücutla engellemesi. */
  | "keeperBlock"
  /** Kalecinin topu elle atması (tuttuktan sonra). */
  | "keeperThrow"
  /** Kalecinin ayakla pası. */
  | "keeperPass"
  /** Aut sonrası kalecinin topu yere koyması. */
  | "keeperPlace"
  /** Taç atışı. */
  | "throwIn"
  /** Rakibin duran topunda kalecinin savunmaya talimat vermesi. */
  | "keeperDirect"
  | "tackle"
  /** Faule uğrayanın çelme yiyip düşmesi, yatması ve kalkması. */
  | "trip"
  /** Kavgada itilenin düşmesi. */
  | "fall"
  | "celebrate"
  | "shove"
  | "punch"
  | "knockdown"
  /** Barajdaki oyuncunun vuruşta zıplaması. */
  | "wallJump"
  /** Sakatlanan oyuncu: düşer, sağlık ekibi gelene ve kalkana dek yatar (care.ts). */
  | "injured";

/**
 * Kavgada yumruk yiyenin yere yığılması (sn): yığılma (`Death01`), yerde yatma, kalkma
 * (`LayToIdle`). Toplamı `knockdown` hareketinin süresidir.
 */
export const KNOCKDOWN = { fall: 2.4, lie: 1.2, getUp: 1.53 } as const;
export const KNOCKDOWN_SECONDS = KNOCKDOWN.fall + KNOCKDOWN.lie + KNOCKDOWN.getUp;
/** Yumruğun hareketin başından kaç sn sonra yüze değdiği (`Melee_Hook`). */
export const PUNCH_HIT_SECONDS = 0.3;
export interface ClipAction {
  /** Hareketin başladığı maç saati (sn). */
  t: number;
  side: Side;
  slot: number;
  kind: ActionKind;
  /**
   * Birden çok hareketi olan türde (ör. üç kayış, beş tutuş) hangisi: olayın sırasından (`seq`),
   * rastgele değil. Yoksa ilki.
   */
  variant?: number;
  signature?: number;
  /** Sevinçte hangi duruş (cheer.ts); yoksa golcünün sırası `variant`'tan. */
  cheer?: Cheer;
  /** Hareketin bu sefer sürdüğü süre (sn); yoksa kendi süresi. Kısaysa animasyon hızlanır. */
  duration?: number;
  /**
   * Vuruş yönü için hedef ya da kalecinin uçtuğu yer (dünya, m): topun kaleciye en çok yaklaştığı ya da çizgiyi geçtiği an
   * (`alignActions`). Yoksa hareketin başında topun olduğu yer.
   */
  toward?: { x: number; z: number };
  /** Vuruş ayağı (+1 sol), topun çıkış hızından güç ve temas yüksekliği (m). */
  /** Başarılı yerden pasın alıcısı. Seken topu yanlışlıkla yeni pas sayma. */
  passTarget?: number;
  passLane?: GroundPass;
  crossing?: Crossing;
  /** Yerden pasın türü ve gövdesi (pass-kinds.ts). */
  pass?: PassPlan;
  /** Vuruş ayağı (+1 sol), topun çıkış yönü ve hızından güç ve temas yüksekliği (m). */
  kick?: { foot: number; power: number; height: number; pass?: "first" | "open" | "return" };
  /** Golde top kaleciyi geçtikten sonra da ağlara doğru yol alır. */
  lineAt?: number;
  /** Gol direkten girdi (off-frame.ts). */
  frame?: FramePart;
  /** Vuruş anında top kaleciyi zaten geçmiş. Çizgiyi izle, dalış üretme. */
  passedKeeper?: boolean;
  /** Temasta kaleciye göre yanal mesafe ve topun yerden yüksekliği (m). */
  reach?: { lateral: number; height: number; side?: number; interceptHeight?: number };
  /** Kurtarışın bağlı olduğu şut ve kalecinin itişe başladığı maç saniyesi. */
  shotSeq?: number;
  reactAt?: number;
  read?: ReturnType<typeof readStrike>["read"];
  position?: string;
  delivery?: Delivery;
  air?: AirPlay;
  technique?: StrikePlan;
  /** Açık oyunda havadan orta ya da uzun top. */
  loft?: Loft;
  approachPlan?: ApproachPlan;
  nearMiss?: boolean;
  missMove?: "jump" | "reach" | "stretch" | "low";
  parry?: boolean;
  /** Tutulamayan top savunmacının önüne seker: topun alındığı an (spill.ts). */
  spill?: number;
  /** Aynı hücumda çelinen topa vurulan ikinci şutun olay sırası. */
  reboundShot?: number;
  /** Dalışın başladığı kaleci konumu. Duran topa geçerken kayıt erken yer değiştirebilir. */
  saveOrigin?: { x: number; z: number };
  /** Uçan kaleci temastan bu kadar sonra ayaktadır (keeper-rise.ts); boşsa hemen kalkar. */
  riseBy?: number;
  followUp?: boolean;
  regrip?: boolean;
  /** Vuruşta temas noktası ve ilk 400 ms için kayıtlı yer değiştirme. */
  launch?: { x: number; z: number; dx: number; dz: number };
  /** Rakibin ayağından çıkıştan önce açı kapatma adımı. */
  closeDown?: { release: number; step: number; hold?: number; lead?: number };
  /** Yana uzanıp tek eldivenin ucuyla çeldiği şut. */
  fingertip?: boolean;
  flight?: ShotPath;
  sideStep?: SideStep;
  keeperPlan?: KeeperPlan;
  penaltySet?: { release: number };
  /** Sadece doğrudan ayakla şutlarda. Duran toptan orta ayrı kalır. */
  target?: { time: number; height: number; block?: boolean; woodwork?: boolean; miss?: boolean };
  drive?: DrivenShot;
  preparation?: Preparation;
  stance?: { x: number; z: number; yaw: number; approach: number };
}

/** Hareketin vuruş anından ne kadar önce başladığı (sn): vuruş, kafa ve uçuşun tepesi olaya denk gelir. */
export const ACTION_LEAD: Record<ActionKind, number> = {
  kick: 0.25,
  strike: 0.56,
  kickLong: 0.3,
  penaltyKick: 0.6,
  receive: 0.4,
  header: 0.45,
  volley: 0.33,
  bicycle: 0.6,
  dive: 0.35,
  concede: 0.35,
  catch: 0.35,
  keeperBlock: 0.35,
  keeperThrow: 0.8,
  keeperPass: 0.6,
  keeperPlace: 0,
  throwIn: 0.9,
  keeperDirect: 0,
  tackle: 0.3,
  trip: 0.3,
  fall: 0,
  celebrate: -0.5,
  shove: 0,
  punch: 0,
  knockdown: 0,
  wallJump: 0,
  injured: 0,
};
/** Bu xG'nin altındaki şutu kaleci uçmadan tutar (görsel seçim; GAME_DESIGN'da yok). */
export const CATCH_MAX_XG = 0.1;
/** Bu xG'den yüksek (yakından) şutu kaleci vücuduyla engeller (görsel seçim; GAME_DESIGN'da yok). */
export const BLOCK_MIN_XG = 0.35;
/** Kalecinin aut sonrası topu yere koyması (sn; `players.ts` › ONE_SHOT ile aynı). */
export const KEEPER_PLACE_SECONDS = 3.4;
/**
 * Topu koymaya en az bu kadar süre kalmalı (sn); motor auttan en çok 3 sn sonra vurur, hareket
 * o süreye sığacak kadar hızlanır (en çok 2 kat).
 */
export const KEEPER_PLACE_MIN_SECONDS = 1.7;
/** Aut ile kalecinin vuruşu arasında olabilen, autu bozmayan olaylar. */
const BETWEEN_GOAL_KICK = new Set<MatchEvent["type"]>([
  "substitution",
  "tacticChange",
  "yellowCard",
  "redCard",
  "injury",
]);
/** Motorun yazdığı vuruş tipi → hareket. */
const SHOT_ACTION: Record<ShotKind, ActionKind> = {
  foot: "strike",
  header: "header",
  volley: "volley",
  bicycle: "bicycle",
  freeKick: "kickLong",
  penalty: "penaltyKick",
};
const PASSES = new Set<MatchEvent["type"]>(["pass", "longBall", "cross"]);
const AERIAL = new Set<MatchEvent["type"]>([
  "cross",
  "corner",
  "freeKick",
  "longBall",
  "longThrow",
]);

/**
 * Tekrar penceresindeki olaylardan oyuncu hareketleri: pasta vuruş (kısa pas elle, uzun top ve
 * orta tam vuruş), şutta vuruş tipine göre hareket (eski maçta havadan gelen topa kafa), pası
 * karşılayıp sürme; kurtarışta kalecinin tutuşu (kolay şut), uçuşu ya da vücutla engellemesi
 * (yakından şut), golde kaçırması, tuttuktan sonra elle atışı, aut sonrası topu koyması, rakibin
 * duran topunda talimatı; müdahalede kayma, faulde çelme yiyip düşme; golü atanın sevinci. Olaylardan
 * çıkarılır, rastgelelik yoktur (birden çok hareketi olan türde hangisi olay sırasından).
 */
export function clipActions(
  events: MatchEvent[],
  lineups: MatchLineups | null,
  clip: Pick<GoalClip, "start" | "end"> & { goal?: MatchEvent },
): ClipAction[] {
  const out: ClipAction[] = [];
  const from = clip.start - 1;
  for (let k = 0; k < events.length; k++) {
    const e = events[k]!;
    if (e.t > clip.end) break;
    // Duran topun vuruşu sıradaki olayla gelir: olay pencereden önce olsa da vuruş içeride olabilir.
    const kickAt = WAITS.has(e.type) ? (events[k + 1]?.t ?? e.t) : e.t;
    if (kickAt < from || !e.side) continue;
    const now = lineupsAt(lineups, events, k);
    const slotOf = (id: string | null, side: Side) =>
      id ? (now?.[side].find((p) => p.playerId === id)?.slot ?? null) : null;
    const other: Side = e.side === "home" ? "away" : "home";
    const add = (t: number, side: Side, slot: number | null, kind: ActionKind) => {
      if (slot === null) return;
      const action: ClipAction = { t: t - ACTION_LEAD[kind], side, slot, kind, variant: e.seq };
      if (kind === "celebrate") {
        action.cheer = goalReaction(events, k);
        if (action.cheer === "rally") action.toward = { x: 0, z: 0 };
      }
      if (
        e.type === "shot" &&
        next &&
        SHOT_OUTCOMES.has(next.type) &&
        (kind === "strike" || kind === "penaltyKick" || kind === "kickLong")
      )
        action.target = {
          time: next.t,
          block: next.type === "block",
          woodwork: !!next.woodwork,
          height: next.type === "block" ? 0.28 : shotEnd(e, next),
          miss: next.type === "miss",
        };
      if (kind === "header" || (kind === "volley" && next && SHOT_OUTCOMES.has(next.type))) {
        const off = sentOffIds(events, k);
        action.delivery = {
          shot: t,
          servedAt:
            prev?.type === "cross" &&
            prev.side === side &&
            prev.targetPlayerId &&
            prev.targetPlayerId === e.playerId
              ? prev.t
              : undefined,
          end: next?.t ?? t,
          block: next?.type === "block",
          miss: next?.type === "miss",
          // Direkte ve araya kaleci hatası gibi bir olay girdiğinde de rakip eşleşir.
          preserveFlight: !next || !!next.woodwork || !SHOT_OUTCOMES.has(next.type),
          height: !next || next.type === "block" ? 0.48 : shotEnd(e, next),
          cross: prev?.type === "cross" && prev.side === side,
          longThrow: prev?.type === "longThrow" && prev.side === side,
          markers: (now?.[other] ?? [])
            .filter((p) => p.slot > 0 && p.position !== "GK" && !off.has(p.playerId))
            .map(({ slot, position }) => ({ slot, position })),
        };
      }
      if (action.target && kind === "strike" && e.playerId) {
        let id = 0;
        for (const c of e.playerId) id = (Math.imul(id, 31) + c.charCodeAt(0)) >>> 0;
        action.signature = (Math.imul(id, 2654435761) >>> 0) / 4294967296;
      }
      if (action.target || action.delivery)
        action.position = now?.[side].find((p) => p.slot === slot)?.position;
      if (KEEPER_SAVES.has(kind) && prev?.type === "shot") {
        action.reach = { height: shotEnd(prev, e), lateral: 0 };
        action.shotSeq = prev.seq;
        if (e.type === "save" && next?.type === "shot" && next.side === other && next.t - e.t <= 2)
          action.reboundShot = next.seq;
        action.parry =
          e.type === "save" && (next?.type === "corner" || action.reboundShot !== undefined);
      }
      if (kind === "kick" && e.type === "pass") {
        const target = slotOf(e.targetPlayerId, side);
        if (target !== null) action.passTarget = target;
      }
      out.push(action);
    };
    const me = slotOf(e.playerId, e.side);
    const prev = events[k - 1];
    const next = events[k + 1];
    if (e.type === "shot") {
      // Eski maçlar (vuruş tipi yok): havadan gelen topa şut kafa sayılır.
      const kind = e.shotKind
        ? SHOT_ACTION[e.shotKind]
        : prev && AERIAL.has(prev.type)
          ? "header"
          : "strike";
      add(e.t, e.side, me, kind);
    } else if (
      e.type === "throwIn" &&
      (next?.type === "pass" || next?.type === "longThrow") &&
      next.playerId === e.playerId
    ) {
      // Taç: atış sıradaki pas (uzun taçta `longThrow`) olayıyla gelir; hareket atış anına göre.
      add(next.t, e.side, me, "throwIn");
    } else if (PASSES.has(e.type)) {
      // Taçtaki atış taç hareketiyle, korner ve serbest vuruştan orta duran topun vuruşuyla oynar
      // (aynı vuruş iki kez oynamasın).
      if (prev?.type === "throwIn" && prev.playerId === e.playerId) continue;
      if (prev && SET_PIECES.has(prev.type) && prev.playerId === e.playerId) continue;
      const keeperHands = me === 0 && prev?.type === "save" && prev.side === e.side;
      const kind: ActionKind =
        e.type !== "pass"
          ? "kickLong"
          : keeperHands
            ? "keeperThrow"
            : me === 0
              ? "keeperPass"
              : "kick";
      // Aut: motor `goalKick` yazıyorsa ondan, eski maçlarda rakibin auta giden şutundan. Arada
      // oyuncu değişikliği, taktik ya da kart olabilir (zaman geçirme): onlar atlanır.
      let j = k - 1;
      while (j >= 0 && BETWEEN_GOAL_KICK.has(events[j]!.type)) j--;
      const out0 = events[j];
      const goalKick = out0?.type === "goalKick" || (out0?.type === "miss" && out0.side !== e.side);
      if (me === 0 && out0 && goalKick) {
        // Kaleci önce topu yere koyar: auttan vuruşa kadar; süre kısaysa hareket hızlanır.
        const kickStart = e.t - ACTION_LEAD[kind];
        const place = Math.max(out0.t, kickStart - KEEPER_PLACE_SECONDS);
        const duration = kickStart - place;
        if (duration >= KEEPER_PLACE_MIN_SECONDS) {
          out.push({
            t: place,
            side: e.side,
            slot: 0,
            kind: "keeperPlace",
            ...(duration < KEEPER_PLACE_SECONDS ? { duration } : {}),
          });
        }
      }
      add(e.t, e.side, me, kind);
    } else if (SET_PIECES.has(e.type) && next) {
      // Doğrudan şut, şutun kendi hareketiyle oynar (şutun uçuşu ona göre).
      const direct = next.type === "shot" && next.playerId === e.playerId;
      if (!direct) add(Math.max(e.t, next.t - SET_PIECE_FLIGHT_SECONDS), e.side, me, "kickLong");
      // Bekleyişte savunan kaleci talimat verir.
      if (next.t - e.t >= 2) add(e.t, other, 0, "keeperDirect");
    } else if (e.type === "dribble" && prev && PASSES.has(prev.type) && prev.side === e.side) {
      add(e.t, e.side, me, "receive");
    } else if (e.type === "save") {
      // Kolay şutu kaleci tutar, yakından şutu vücuduyla keser, ötekini uçarak çıkarır.
      const xg = prev?.type === "shot" ? prev.xg : null;
      add(
        e.t,
        e.side,
        me,
        xg !== null && xg < CATCH_MAX_XG
          ? "catch"
          : xg !== null && xg >= BLOCK_MIN_XG
            ? "keeperBlock"
            : "dive",
      );
    } else if (e.type === "foul") {
      // Temiz müdahaleyi top mesafesine göre planDuels canlandırır.
      // Temas düdükten az önce (staging.ts), düşüş onunla birlikte başlar.
      add(e.t - FOUL_LEAD, e.side, me, "tackle");
      add(e.t - FOUL_LEAD, other, slotOf(e.targetPlayerId, other), "trip");
    } else if (e.type === "goal") {
      // Kaleci topun ağa girmesinden az önce uçar ve kaçırır.
      add(e.t, other, 0, "concede");
      if (!clip.goal || e.seq === clip.goal.seq) add(e.t, e.side, me, "celebrate");
    }
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Topun vuruşla çıktığı sayılan hız (m/sn): sürüşte top bundan yavaş gider. */
const KICK_SPEED = 9;
/**
 * Vuruşun aranacağı pencere (sn): olaydan önce ve sonra. Motor, vuran topa yetişene kadar vuruşu
 * 2,5 sn'ye kadar bekletir (yalnızca görsel).
 */
const KICK_SEARCH = { before: 1, after: 2.5 } as const;
/** Vuran, vuruştan hemen önce topa en fazla bu kadar uzak (m). */
const KICK_REACH = 3;
/** Kalecinin topa değdiği an olaydan önce ve sonra bu pencerede aranır (sn). */
const SAVE_SEARCH = { before: 1, after: 2.5 } as const;
/** Karelerin örneklendiği adım (sn). */
const SAMPLE = 0.1;
/** Topa ayakla, kafayla vurulan hareketler: topun karelerde ayaktan çıktığı ana denk gelir. */
const KICKS = new Set<ActionKind>([
  "kick",
  "strike",
  "kickLong",
  "keeperPass",
  "penaltyKick",
  "header",
  "volley",
  "bicycle",
]);
/** Pas hareketleri: olaydaki oyuncu topu karelerde vurmuyorsa vuran takım arkadaşına geçer. */
const PASS_KICKS = new Set<ActionKind>(["kick", "kickLong"]);
/** Kalecinin şuta hareketleri: topun kaleciye vardığı ana ve yanına göre. */
const KEEPER_SAVES = new Set<ActionKind>(["dive", "concede", "catch", "keeperBlock"]);

export function nearMissDive(
  path: DrivenShot,
  side: Side,
  keeper: (t: number) => [number, number],
): ClipAction | undefined {
  const dir = side === "away" ? 1 : -1;
  const line = PITCH_LENGTH / 20;
  if (dir * path.x >= line || dir * (path.x + path.dx) < line || path.end - path.release < 0.12)
    return;
  const crossing = (goal: boolean) => {
    let lo = path.release,
      hi = path.end;
    for (let i = 0; i < 14; i++) {
      const t = (lo + hi) / 2;
      if (dir * drivePosition(path, t, 1)[0] < (goal ? line : dir * keeper(t)[0])) lo = t;
      else hi = t;
    }
    return hi;
  };
  const end = crossing(true);
  const exitZ = drivePosition(path, end, 1)[1];
  const exitY = driveHeight(path, end);
  const over = exitY > 2.44;
  const outside = Math.hypot(Math.max(0, Math.abs(exitZ) - 3.66), Math.max(0, exitY - 2.44));
  if (!(outside > 0 && outside <= (over ? 1.95 : 1.6))) return;
  const hit = Math.min(end, crossing(false));
  if (hit - path.release < 0.1) return;
  const [x, z] = drivePosition(path, hit, 1),
    [kx, kz] = keeper(hit);
  // Kaleci topun şimdiki yerinden çizgiye uzanan kısa yayı okur.
  // Direğin dışına savrulan geç falsoda omuz da o yana açılır.
  const aim = z + (exitZ - z) * 0.38;
  const offset = dir * (aim - kz);
  const height = Math.max(over ? Math.min(exitY, 3.24) : 0, driveHeight(path, hit) + 0.11);
  const straight = over && Math.abs(offset) < 0.95;
  const lateral = straight ? Math.min(0.62, Math.abs(offset)) : Math.abs(offset);
  const missMove = straight ? "jump" : over ? "reach" : height < 0.75 ? "low" : "stretch";
  if (!Number.isFinite(offset + height + kx) || Math.abs(kx - x) > 0.15) return;
  return missReaction(side, path.release, hit, kx, kz, x, aim, lateral, offset, height, missMove);
}

function missReaction(
  side: Side,
  release: number,
  hit: number,
  kx: number,
  kz: number,
  x: number,
  aim: number,
  lateral: number,
  offset: number,
  height: number,
  missMove: NonNullable<ClipAction["missMove"]>,
): ClipAction {
  const t = hit - ACTION_LEAD.dive;
  return {
    kind: "dive",
    slot: 0,
    side,
    t,
    reactAt: Math.max(t, release + 0.08),
    nearMiss: true,
    missMove,
    fingertip: missMove !== "jump" && lateral > 1.6,
    parry: true,
    saveOrigin: { x: kx, z: kz },
    toward: { x, z: aim },
    reach: {
      lateral,
      height,
      interceptHeight: height,
      side: Math.abs(offset) < 0.16 ? 0 : Math.sign(offset),
    },
  };
}

/**
 * Hareketleri karelerdeki topa göre ayarlar (yalnızca görsel): motor vuruşu, vuran topa yetişene
 * kadar olay saatinden biraz sonraya bekletebilir; ayak ve kafa hareketi topun gerçekten çıktığı
 * ana kayar. Kalecinin uçuşu topun kaleciye en çok yaklaştığı ana (golde topun çizgiyi geçtiği ana)
 * kayar ve topun o andaki yerine (`toward`) uçar. Karede bulunamazsa hareket olduğu gibi kalır.
 */
export function alignActions(
  actions: ClipAction[],
  frames: PositionFrame[],
  interval = 0.5,
): ClipAction[] {
  if (frames.length < 2) return actions;
  actions = withSpills(actions, frames, interval);
  // Aynı pas için 10 oyuncu da taranabilir. Konumları her aday için yeniden üretme.
  const samples = new Map<number, PositionFrame>();
  const at = (t: number) => {
    let f = samples.get(t);
    if (!f) {
      f = playFrame(frames, Math.max(0, t), interval)!;
      samples.set(t, f);
    }
    return f;
  };
  const spot = (f: PositionFrame, a: ClipAction): [number, number] => [
    f[a.side][2 * a.slot] ?? NaN,
    f[a.side][2 * a.slot + 1] ?? NaN,
  ];
  const gap = (f: PositionFrame, [x, y]: [number, number]) =>
    Math.hypot(f.ball[0] - x, f.ball[1] - y) / 10;
  // İkinci şutun tarama penceresi ilk şutun gelişini kapsayabilir.
  const rebounds = new Map<number, number>();
  for (const a of actions)
    if (a.reboundShot !== undefined) rebounds.set(a.reboundShot, a.t + ACTION_LEAD[a.kind]);
  const aligned = actions.map((a): ClipAction => {
    const lead = ACTION_LEAD[a.kind];
    const contact = a.t + lead;
    if (KICKS.has(a.kind)) {
      // Önce olaydaki oyuncu; pasta bulunamazsa topu karelerde vuran takım arkadaşı (top kapmadan
      // sonra 2D'de topu çoğu zaman yakındaki arkadaşı vurur).
      const slots = [a.slot];
      if (
        PASS_KICKS.has(a.kind) &&
        !a.target &&
        !actions.some((s) => s.shotSeq === a.variant && a.variant !== undefined)
      )
        for (let j = 1; j < 11; j++) if (j !== a.slot) slots.push(j);
      for (const slot of slots) {
        if (slot === a.passTarget) continue;
        const who = { ...a, slot };
        const prior = rebounds.get(a.variant ?? -1);
        const start = Math.max(contact - KICK_SEARCH.before, prior ?? -Infinity);
        let prev = at(start);
        for (let t = start + SAMPLE; t <= contact + KICK_SEARCH.after; t += SAMPLE) {
          const f = at(t);
          const speed =
            Math.hypot(f.ball[0] - prev.ball[0], f.ball[1] - prev.ball[1]) / 10 / SAMPLE;
          // Top vurana gelirken değil, ondan uzaklaşırken (pası karşılarken de hızlıdır).
          const near = gap(prev, spot(prev, who));
          // Yakın mesafede ikinci şutun ilk örneği, yön değişiminde yavaş olabilir.
          const returnShot =
            prior !== undefined &&
            near < 1.05 &&
            (f.ball[0] - prev.ball[0]) * (a.side === "home" ? 1 : -1) > 3;
          if (
            (speed > KICK_SPEED ||
              returnShot ||
              (a.passTarget !== undefined &&
                slot === a.slot &&
                near <= 1.15 &&
                speed > 5 &&
                gap(at(t + 0.18), spot(at(t + 0.18), who)) > near + 1.1)) &&
            near <= KICK_REACH &&
            gap(f, spot(f, who)) > near
          ) {
            const out = at(t + 0.2);
            // Özellikle iade pasında alıcının önünden sekip giden top
            // da hızla uzaklaşır. Hedef aksi yöndeyse gerçek çıkışı ara.
            if (a.passTarget !== undefined) {
              const team = out[a.side];
              const tx = team[2 * a.passTarget]! - prev.ball[0];
              const tz = team[2 * a.passTarget + 1]! - prev.ball[1];
              const vx = out.ball[0] - prev.ball[0],
                vz = out.ball[1] - prev.ball[1];
              const distance = Math.hypot(tx, tz);
              if (distance > 30 && vx * tx + vz * tz < -0.1 * distance * Math.hypot(vx, vz)) {
                prev = f;
                continue;
              }
            }
            const left = prior === undefined ? departure(frames, interval, who, prev.t) : undefined;
            const hit = left === undefined ? prev : at(left);
            const [x, z] = toWorld(...out.ball);
            const aligned = { ...who, t: hit.t - lead, toward: { x, z } };
            if (a.kind === "header" || a.kind === "bicycle") return aligned;
            const [px, pz] = spot(hit, who);
            const dx = out.ball[0] - hit.ball[0],
              dz = out.ball[1] - hit.ball[1];
            const across =
              ((hit.ball[0] - px) * dz - (hit.ball[1] - pz) * dx) / Math.max(1, Math.hypot(dx, dz));
            // İlk örnek henüz hızlanma evresinde kalabilir. Sert şutta
            // vuruştan sonraki ilk 200 ms içindeki ortalama hızı da ölç.
            const strike = !!a.target || a.kind === "strike" || a.kind === "penaltyKick";
            const launch = strike ? Math.max(speed, Math.hypot(dx, dz) / 2) : speed;
            const [ox, oz] = toWorld(...hit.ball);
            const [ex, ez] = toWorld(...at(hit.t + 0.4).ball);
            return {
              ...aligned,
              launch: { x: ox, z: oz, dx: ex - ox, dz: ez - oz },
              kick: {
                foot: across > 0.5 ? 1 : -1,
                power: Math.min(1, Math.max(0.55, launch / (strike ? 25 : 23))),
                height: (hit.ballHeight ?? 0) / 10,
              },
            };
          }
          prev = f;
        }
      }
      // Yumuşak pas hız eşiğini geçmeyebilir. Yalnız aynı oyuncunun
      // kayıtlı, yakın ve yerdeki çıkışını kullan, hedefi tahmin etme.
      if (!a.target && (PASS_KICKS.has(a.kind) || a.kind === "keeperPass")) {
        const leg = trackOf(frames, interval).legs.find(
          (l) =>
            !l.fetch &&
            l.a.who?.side === a.side &&
            l.a.who.slot === a.slot &&
            Math.abs(l.a.t - contact) < 0.43 &&
            Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y) > 10,
        );
        if (leg) {
          const hit = at(leg.a.t);
          const [x, z] = toWorld(...hit.ball),
            [tx, tz] = toWorld(leg.b.x, leg.b.y);
          if (gap(hit, spot(hit, a)) < 1.2 && (hit.ballHeight ?? 0) < 2) {
            return {
              ...a,
              t: leg.a.t - lead,
              toward: { x: tx, z: tz },
              launch: { x, z, dx: tx - x, dz: tz - z },
              kick: {
                foot: a.slot % 2 ? 1 : -1,
                power: Math.min(0.95, Math.max(0.32, Math.hypot(tx - x, tz - z) / 20)),
                height: 0,
              },
            };
          }
        }
      }
      return a.target ? { ...a } : a;
    }
    if (KEEPER_SAVES.has(a.kind)) {
      // Gol: topun çizgiyi geçtiği an. Kurtarış: topun kaleciye değdiği (ya da en çok yaklaştığı) an.
      const line = a.side === "home" ? 0 : PITCH_LENGTH;
      let best = Infinity;
      let hit: PositionFrame | null = null;
      let lineAt: number | undefined;
      let previous: PositionFrame | undefined;
      const after = rebounds.get(a.shotSeq ?? -1);
      // İkinci vuruşun dönüşü gövdeye daha yakın olsa dahi ilk
      // çelmenin arama aralığı ikinci şut atıldığı anda sona erer.
      const nextShot =
        a.reboundShot === undefined
          ? undefined
          : actions.find((k) => k.variant === a.reboundShot && KICKS.has(k.kind));
      const until = nextShot
        ? Math.min(
            contact + SAVE_SEARCH.after,
            Math.max(contact, nextShot.t + ACTION_LEAD[nextShot.kind] - SAMPLE),
          )
        : contact + SAVE_SEARCH.after;

      const shotFrame =
        a.kind === "concede" && a.shotSeq === undefined
          ? (time: number) => interpolateFrame(frames, time, interval)!
          : at;
      const met = a.kind === "concede" ? undefined : saveTime(frames, interval, a.shotSeq);
      // İkinci şutta daha sonraki taşıma hareketi kurtarış yerine geçmesin.
      if (
        after !== undefined &&
        contact > after &&
        a.kind !== "concede" &&
        (met === undefined || Math.abs(met - contact) > interval * 0.5)
      ) {
        const raw = interpolateFrame(frames, contact, interval)!;
        if (gap(raw, spot(raw, a)) < 2.5) hit = raw;
      }
      if (!hit && met !== undefined && met <= until && (after === undefined || met > after))
        hit = at(met);
      if (!hit)
        for (
          let t = Math.max(
            contact - SAVE_SEARCH.before,
            after === undefined ? -Infinity : after + SAMPLE,
          );
          t <= until + 1e-7;
          t += SAMPLE
        ) {
          const f = shotFrame(t);
          if (a.kind === "concede") {
            // Uçuşu kalecinin geçtiği dikey düzlemde zamanla. Topun kale çizgisine
            // varışını ayrı tut, aksi halde henüz havadayken ağlara düşmeye başlar.
            const [kx] = spot(f, a);
            // İki örnek arasında hızlı bir şut metrelerce ilerleyebilir.
            const crossing = (goal: boolean) => {
              if (!previous) return f;
              const before = previous.ball[0] - (goal ? line : spot(previous, a)[0]);
              const after = f.ball[0] - (goal ? line : kx);
              if (before * after > 0 || before === after) return f;
              return shotFrame(previous.t + ((f.t - previous.t) * before) / (before - after));
            };
            if (!hit && (line === 0 ? f.ball[0] <= kx : f.ball[0] >= kx)) hit = crossing(false);
            if (line === 0 ? f.ball[0] <= 0 : f.ball[0] >= line) {
              lineAt = crossing(true).t;
              hit ??= f;
              break;
            }
            previous = f;
            continue;
          }
          const d = gap(f, spot(f, a));
          // İlk yakın karede durmak, yakın şutta henüz vurmadan kurtarışa yol açar.
          // Çapraz dönüşte top gövdeye en yakınken hâlâ eldivenden uzakta olabilir.
          const depth = after === undefined ? 0 : Math.abs(f.ball[0] - spot(f, a)[0]) / 10;
          const consecutive = after !== undefined || a.reboundShot !== undefined;
          // Uzanan kalecide top gövdeye değil ele gider. Kaleci
          // düzlemine varış ve kayıt zamanı yana uzaklıktan daha ayırt edicidir.
          const cost = consecutive
            ? (2 * Math.abs(f.ball[0] - spot(f, a)[0])) / 10 +
              Math.max(0, d - 2.25) +
              1.45 * Math.abs(t - contact)
            : d + depth + Math.abs(t - contact) * 0.65;
          if (cost < best) {
            best = cost;
            hit = f;
          }
        }
      if (!hit) return a;
      const [x, z] = toWorld(hit.ball[0], hit.ball[1]);
      const [kx, kz] = toWorld(...spot(hit, a));
      const delta = (hit.ball[1] - spot(hit, a)[1]) / 10;
      const lateral = Math.abs(delta);
      return {
        ...a,
        kind: a.kind === "catch" && lateral > 0.82 ? "dive" : a.kind,
        t: hit.t - lead,
        lineAt,
        saveOrigin: Number.isFinite(kx) && Number.isFinite(kz) ? { x: kx, z: kz } : undefined,
        toward: { x, z },
        reach: {
          lateral,
          height: a.reach?.height ?? 1,
          // Araya kaleci hatası veya kendi kalesine gol girdiyse
          // yükseklik için bağlanmamış şut yerine kareyi kullan.
          ...(a.kind === "concede" && a.shotSeq === undefined
            ? { interceptHeight: (hit.ballHeight ?? 0) / 10 + 0.11 }
            : {}),
          side: Math.sign(delta) * (a.side === "home" ? -1 : 1),
        },
      };
    }
    return a;
  });
  for (const [i, a] of aligned.entries()) {
    if (!a.delivery) continue;
    const save = aligned.find((s) => s.shotSeq === a.variant && s.reach);
    const limit = save ? save.t + ACTION_LEAD[save.kind] : a.delivery.end + interval;
    const time = reception(a, a.delivery, frames, interval, limit);
    if (time !== undefined) aligned[i] = { ...a, t: time - ACTION_LEAD[a.kind] };
    else if (a.delivery.shot < limit - 0.09 && recoverHeader(a, a.delivery, at, interval))
      aligned[i] = {
        ...a,
        t: a.delivery.shot - ACTION_LEAD[a.kind],
        delivery: { ...a.delivery, recoverAtBall: true },
      };
    else aligned[i] = { ...a, delivery: undefined };
  }
  for (const save of aligned) {
    if (save.shotSeq === undefined || !save.toward || !save.reach) continue;
    const index = aligned.findIndex((a) => a.variant === save.shotSeq && KICKS.has(a.kind));
    if (index < 0) continue;
    const original = actions[index]!;
    let kick = aligned[index]!;
    const hit = save.t + ACTION_LEAD[save.kind];
    const lead = ACTION_LEAD[kick.kind];
    // Yakın mesafede seken top veya kalecinin dağıtımı ikinci bir vuruş gibi görünebilir.
    if (kick.t + lead >= hit - (kick.delivery ? 0.08 : SAMPLE)) {
      kick = aligned[index] = {
        ...original,
        delivery: kick.delivery,
        t: Math.min(original.t, hit - 0.2 - lead),
      };
    }
    // Seyrek karede top çoktan ayaktan ayrılmışsa son kontrollü örneği
    // kullan. Kaleciye varış anı sabit; seken top ve direk ayrı işlenir.
    if (
      kick.kind === "strike" &&
      kick.target &&
      !kick.target.block &&
      !kick.target.woodwork &&
      !rebounds.has(save.shotSeq)
    ) {
      const release = kick.t + lead;
      const current = at(release);
      const depth = (f: PositionFrame) =>
        Math.hypot(
          (kick.side === "home" ? PITCH_LENGTH : 0) - f.ball[0],
          f.ball[1] - PITCH_WIDTH / 2,
        );
      if (depth(current) < 60) {
        const t = Math.floor(release / interval) * interval;
        const last = at(t);
        if (
          t < release &&
          t >= release - 0.45 &&
          depth(last) >= 60 &&
          depth(last) < 130 &&
          gap(last, spot(last, kick)) <= 1.1 &&
          (last.ballHeight ?? 0) <= 1 &&
          hit - t < 1.3
        )
          kick = aligned[index] = { ...kick, t: t - lead };
      }
    }
    if (
      kick.kind === "strike" &&
      kick.target &&
      !kick.target.block &&
      !kick.target.woodwork &&
      !rebounds.has(save.shotSeq) &&
      kick.launch
    ) {
      const early = releaseLead(
        at,
        kick.side,
        kick.slot,
        kick.t + lead,
        save.lineAt ?? hit,
        kick.position,
      );
      if (early > 0) kick = aligned[index] = { ...kick, t: kick.t - early };
    }
    const release = kick.t + lead;
    const seconds = hit - release;
    const [x, z] = toWorld(...at(release).ball);
    const end = save.lineAt ?? hit;
    const [tx, rawZ] =
      rebounds.has(save.shotSeq) && save.kind !== "concede"
        ? [save.toward.x, save.toward.z]
        : toWorld(...at(end).ball);
    const [keeperX, keeperZ] = toWorld(...spot(at(hit), save));
    const second = rebounds.has(save.shotSeq);
    const aim = {
      seq: save.shotSeq,
      release,
      duration: end - release,
      x,
      z,
      tx,
      tz: rawZ,
      keeperX,
      keeperZ,
    };
    const goal = save.kind === "concede" && save.lineAt !== undefined && !kick.target?.woodwork;
    let tz = goal ? finishTarget(aim) : rawZ;
    const seed = variation(aim);
    if (goal && kick.kind === "strike" && tz !== rawZ)
      tz = openFinish(tz, x, z, tx, keeperX, keeperZ, seed);
    const frame =
      goal && kick.target && kick.kind !== "header" ? inOffFrame(save.shotSeq, aim, tz) : undefined;
    if (frame) {
      tz = frame.z;
      save.frame = frame.part;
    }
    if (kick.kind === "penaltyKick") {
      save.penaltySet = { release };
    }
    // Kaleci topu tuttuysa yön değişimi için, çıkıştan önce kayıtlı
    // konumuna dönmesine yetecek süre bulunmalı.
    const shift =
      !save.parry &&
      !second &&
      (save.kind === "catch" ||
        save.kind === "dive" ||
        (save.kind === "keeperBlock" && kick.kind === "penaltyKick"))
        ? saveStep(aim)
        : 0;
    if (
      shift &&
      !aligned.some(
        (a) =>
          a !== save &&
          a.side === save.side &&
          a.slot === 0 &&
          a.t + ACTION_LEAD[a.kind] > hit &&
          a.t + ACTION_LEAD[a.kind] < hit + 0.8,
      )
    ) {
      save.sideStep = {
        start: Math.max(release + 0.13, hit - 0.72),
        hit,
        end: hit + 0.78,
        offset: shift,
      };
      // Sahne eldiven için zaten küçük bir yanal pay bırakır. İki kere ekleme.
      tz = keeperZ + shift;
      save.toward = { ...save.toward, z: tz };
    }
    const length = Math.hypot(tx - x, tz - z);
    // Kaleci şutu gördükten sonra yüklenir. Çok kısa uçuşta itiş süresi kısalır.
    if (second) save.followUp = true;
    const delay = second ? 0.095 : Math.min(0.21, 0.14 + 0.05 * seconds);
    save.reactAt = Math.max(save.t, release + Math.min(delay, seconds * 0.55));
    // Yakın şutta kaleci yüzünü rakibe döner ve vuruştan önce küçük adımla
    // açıyı kapatır. Uzanma yönü ancak top ayaktan ayrıldıktan sonra seçilir.
    const distance = gap(at(release), spot(at(release), save));
    if (!second && distance > 1.3 && distance < 11 && kick.kind === "strike") {
      const free = at(release)[save.side];
      let screen = Infinity;
      for (let j = 2; j < free.length; j += 2) {
        const [sx, sz] = toWorld(free[j]!, free[j + 1]!);
        const u = ((sx - x) * (keeperX - x) + (sz - z) * (keeperZ - z)) / (distance * distance);
        if (u > 0 && u < 1)
          screen = Math.min(
            screen,
            Math.hypot(sx - x - u * (keeperX - x), sz - z - u * (keeperZ - z)),
          );
      }
      const clear = screen > 1.4;
      save.closeDown = {
        release,
        step: Math.min(clear ? 1.78 : 0.72, (distance - 1.3) * 0.45, (11 - distance) * 0.47),
        lead: clear ? 0.94 : 0.62,
      };
    }
    if (length < 2 || end <= release || length / (end - release) > 48) continue;
    if (goal && tz !== rawZ && kick.target) {
      const height =
        frame?.height ?? finishHeight(aim, kick.target.height, kick.kick?.power ?? 0.75);
      kick.target = { ...kick.target, height };
      save.reach = { ...save.reach, height };
    }
    if (
      !save.parry &&
      (save.kind === "catch" || save.kind === "dive") &&
      save.reach.lateral < 0.55 &&
      save.reach.height >= 0.8 &&
      save.reach.height <= 1.35 &&
      length / seconds >= 20
    )
      save.regrip = true;
    // Motor kornere çelinen şutu kalecinin merkezinde bitirebilir. Çıkış yönündeki
    // eldiveni hedefle, sekmeden hemen sonra kayıtlı yola geri dön.
    let deflection = 0;
    if (
      save.parry &&
      save.spill === undefined &&
      save.reboundShot === undefined &&
      (save.kind === "dive" || save.kind === "catch") &&
      save.reach.lateral < 0.4 &&
      seconds > 0.38
    ) {
      // İlk örnek hâlâ eldivende olabilir. Çelmenin tarafını ilk belirgin
      // çıkıştan al, hedefi iki direk arasında ve erişim mesafesinde tut.
      for (const dt of [0.25, 0.5, 0.75]) {
        const exit = (at(hit + dt).ball[1] - at(hit).ball[1]) / 10;
        if (Math.abs(exit) < 0.8) continue;
        const sign = Math.sign(exit);
        const post = 3.48 - sign * save.toward.z;
        const distance = Math.min(
          post,
          2.28,
          0.95 + 0.35 * Math.abs(exit) + 0.52 * (kick.kick?.power ?? 0),
          (hit - save.reactAt) * 6.5,
        );
        if (distance < 0.95) break;
        deflection = sign * distance;
        save.kind = "dive";
        save.toward.z += deflection;
        const offset = save.toward.z - toWorld(...spot(at(hit), save))[1];
        save.reach.lateral = Math.abs(offset);
        save.reach.side = Math.sign(offset) * (save.side === "home" ? -1 : 1);
        break;
      }
    }
    // Seyrek kayıtta kalecinin tutuşuyla uzun degaj aynı iki kare arasına
    // sığabilir. Eksik derinliği sadece yakın, kaleye yönelen tutuşlarda tamamla.
    const direction = save.side === "home" ? -1 : 1;

    const depth = (keeperX - tx) * direction;
    let extra =
      save.kind === "catch" &&
      !save.parry &&
      (tx - x) * direction > 0 &&
      depth > 1.25 &&
      depth < 5 &&
      (length + depth) / seconds < 40
        ? (depth - 0.65) * direction
        : 0;
    save.fingertip =
      save.kind === "dive" && save.parry && save.spill === undefined && save.reach.lateral >= 1.2;
    if (
      (kick.target || kick.delivery) &&
      !kick.target?.woodwork &&
      !kick.delivery?.preserveFlight
    ) {
      const choice = planIntervention(save, length, seconds, seed, kick.kind === "penaltyKick");
      if (choice) {
        // Merkeze yerleştirilmiş ham konumdan önce eldivenin ya da
        // kramponun düzlemine gel. Son karede topu geriye çekmek gerekmesin.
        const style = choice.plan.style;
        const advance = save.parry ? 0 : Math.min(0.62, (save.closeDown?.step ?? 0) * 0.6);
        const contactDepth =
          style === "smother"
            ? 0.83
            : style === "split"
              ? 0.91
              : style === "palm" || style === "tip"
                ? 0.31
                : 0.68;
        if (
          Math.abs(depth) < 3 &&
          !(
            Math.abs(depth - 0.4) < 0.01 && saveTime(frames, interval, save.shotSeq) !== undefined
          ) &&
          (tx - x) * direction > 1.9 &&
          (length + Math.abs(depth)) / seconds < 44 &&
          !extra
        ) {
          extra = (depth - contactDepth - advance) * direction;
          if (advance && save.closeDown) save.closeDown.hold = advance;
        }
        if (
          style === "split" &&
          !save.parry &&
          !second &&
          !save.sideStep &&
          choice.plan.span < 0.6 &&
          seconds >= 0.4
        ) {
          const offset = choice.plan.side * direction * (1.07 - choice.plan.span);
          if (Math.abs(tz + offset) < 3.4) {
            save.sideStep = { start: release + 0.1, hit, end: hit + 0.72, offset };
            choice.plan.reachShare = 1;
            choice.plan.span = 1.07;
            tz += offset;
            save.toward = { ...save.toward, z: tz };
          }
        }
        save.keeperPlan = choice.plan;
        save.fingertip = choice.plan.style === "tip";
        save.regrip = choice.plan.style === "reflex" && !save.parry && length / seconds >= 18;
        save.reach = { ...save.reach, height: choice.height };
        if (kick.target) kick.target = { ...kick.target, height: choice.height };
        if (kick.delivery) kick.delivery = { ...kick.delivery, height: choice.height };
      }
    }
    // Falso kısa şutta sınırlı kalır, açık ayak ve uzun uçuşta büyür.
    const curl =
      (kick.kick?.foot ?? 0) *
      Math.min(0.85, length * 0.035, 0.46 * seconds ** 2) *
      (1.35 - 0.48 * (kick.kick?.power ?? 0.75));
    save.flight = {
      release,
      end,
      x,
      z,
      dx: tx - x,
      dz: tz - z,
      placed: tz !== rawZ,
      drive: kick.kind === "strike" ? Math.max(0, ((kick.kick?.power ?? 0) - 0.74) / 0.26) : 0,
      curl: curl / length,
      deflection,
      extra,
    };
  }
  for (const [i, a] of aligned.entries()) {
    const delivery = actions[i]?.delivery;
    if (!delivery) continue;
    const release = a.t + ACTION_LEAD[a.kind];
    if (a.delivery) {
      const save = aligned.find((s) => s.shotSeq === a.variant && s.flight);
      planAir(
        a,
        a.delivery,
        release,
        save?.flight,
        at,
        interval,
        lineExit(frames, interval, release),
      );
    }
    markAir(a, delivery, release, at);
  }
  // Kayıtta çoğu zaman son adım ve şut aynı iki örneğe düşer.
  // Uçuşu, kalecinin hedefi kesinleştikten sonra tek bir temas noktasına bağla.
  for (const a of aligned) {
    const leg =
      a.kind === "kickLong" && !a.target
        ? loftLeg(frames, interval, a, a.t + ACTION_LEAD.kickLong)
        : undefined;
    a.loft = leg?.loft;
    // Orta ve uzun topta da destek ayağını sabitle. Kayıtlı çıkış
    // noktasını yalnız yerde ve krampon erişimindeyse kullan.
    if (a.kind === "kickLong" && a.launch && a.kick && !a.target && a.kick.height <= 0.04) {
      const release = a.t + ACTION_LEAD.kickLong;
      const hit = at(release);
      const { x, z, dx, dz } = a.launch;
      const begin = Math.max(0, release - 0.28);
      const incoming = at(begin);
      if (
        Math.hypot(dx, dz) > 2 &&
        gap(hit, spot(hit, a)) <= 1.95 &&
        !incoming.ballHeight &&
        release - begin > 0.15
      ) {
        const [fromX, fromZ] = toWorld(...incoming.ball);
        a.stance = { x, z, yaw: Math.atan2(dx, dz), approach: 0 };
        a.preparation = {
          start: begin,
          ready: release - 0.067,
          release,
          fromX,
          fromZ,
          x,
          z,
          runUp: false,
          // Yuvarlanarak ya da sekerek gelen topa vuruluyorsa top kendi yolunda kalır.
          glide:
            leg && Math.hypot(fromX - x, fromZ - z) > 1.2
              ? { from: begin, dx: 0, dz: 0 }
              : undefined,
        };
        if (leg?.loft && a.slot) {
          // Orta da şut gibi son adımlarla, türünün duruşuyla vurulur.
          const yaw = loftYaw(leg);
          const [sx, sz] = toWorld(...spot(at(release - 0.74), a));
          const u = x - sx,
            v = z - sz;
          const foot = leg.loft.foot;
          a.stance.yaw = yaw;
          a.kick = { ...a.kick, foot };
          a.technique = crossPlan(leg.loft, Math.hypot(u, v) / 0.74);
          if (Number.isFinite(u + v))
            a.approachPlan = approachPlan(
              u * Math.sin(yaw) + v * Math.cos(yaw),
              foot * (-u * Math.cos(yaw) + v * Math.sin(yaw)),
              false,
              a.technique,
            );
        }
      }
    }
    const pass = a.kind === "kick" && !!a.launch && !!a.kick && a.kick.height < 0.08;
    if (!a.target && !pass) continue;
    let release = a.t + ACTION_LEAD[a.kind];
    // Blokta vuruş, çarpma ve sekme tek bir olay aralığındadır.
    // İlk yükselişin iki kayıtlı ucundan yalnızca ilkini şut olarak işle.
    if (a.target?.block) {
      let ground = frames[Math.floor((release + 1e-6) / interval)];
      // Kısa blokta ilk örnek zaten savunmacıya değmiş olabilir.
      if (ground?.ballHeight && a.kind === "strike" && !rebounds.has(a.variant ?? -1)) {
        const earlier = frames[Math.round(ground.t / interval) - 1];
        if (
          earlier &&
          !earlier.ballHeight &&
          gap(earlier, spot(earlier, a)) <= 1.05 &&
          release - earlier.t <= 0.65
        )
          ground = earlier;
      }
      const hit = ground && at(ground.t + interval);
      if (
        ground &&
        !ground.ballHeight &&
        hit &&
        (hit.ballHeight ?? 0) > 0 &&
        hit.t <= a.target.time &&
        gap(ground, spot(ground, a)) <= KICK_REACH
      ) {
        release = ground.t;
        a.t = release - ACTION_LEAD[a.kind];
        a.target = { ...a.target, time: hit.t, height: (hit.ballHeight ?? 0) / 10 };
      }
    }
    const save = a.target ? aligned.find((s) => s.shotSeq === a.variant && s.flight) : undefined;
    const f = save?.flight;
    let end = f?.end ?? a.target?.time ?? release + 0.4;
    // Aut olayı top çizgiyi geçmeden de geçtikten sonra da yazılabilir; kayıt topu
    // sonra geri taşır. Uçuşu, çizginin ötesindeki ilk kayıtlı karede bitir.
    let missedAt = 0;
    if (a.target && !save && !a.target.block && !a.target.woodwork) {
      // Sahnelerin düzelttiği kare çizgide kesilebilir: çıkış kayıttan aranır.
      const past = (t: number) =>
        Math.abs(toWorld(...(frames[Math.round(t / interval)]?.ball ?? [0, 0]))[0]) >
        PITCH_LENGTH / 20;
      let k = Math.floor((release + 0.2) / interval) + 1;
      while (k * interval < end + 1.5 && !past(k * interval)) k++;
      if (past(k * interval)) end = missedAt = k * interval;
    }
    const start = at(release);
    const [ox, oz] = toWorld(...start.ball);
    const [px, pz] = toWorld(...spot(start, a));
    const [tx, recordedZ] = toWorld(
      ...(missedAt ? frames[Math.round(missedAt / interval)]! : at(end)).ball,
    );
    const tz = f?.placed ? f.z + f.dz : recordedZ;
    const out =
      missedAt && a.target?.miss
        ? missTarget({ seq: a.variant ?? 0, release, x: ox, z: oz, tx, tz }, a.target.height)
        : undefined;
    if (out && a.target) a.target = { ...a.target, height: out.height };
    const goalX = tx + (f?.extra ?? 0),
      goalZ = out?.z ?? tz + (f?.deflection ?? 0);
    const length = Math.hypot(goalX - ox, goalZ - oz);
    const duration = end - release;
    if (!Number.isFinite(length) || length < 0.8 || duration < 0.08 || length / duration > 48)
      continue;
    if (
      pass &&
      (length < (a.passTarget === undefined ? 2.4 : 1.45) ||
        length > 14 ||
        (at(end).ballHeight ?? 0) > 1)
    )
      continue;

    const kick = a.kick ?? {
      foot: a.slot % 2 ? 1 : -1,
      power: Math.max(0.5, Math.min(1, length / duration / 25)),
      height: 0,
    };
    const near = Math.hypot(ox - px, oz - pz);
    const reachable = near <= (pass ? (a.passTarget === undefined ? 1.45 : 1.72) : KICK_REACH);
    const prior = rebounds.get(a.variant ?? -1);
    // Seken şutları ve henüz havada gelen topları yere sabitleme.
    const stationary = a.kind === "kickLong" || a.kind === "penaltyKick";
    const lead = stationary ? 0.66 : ACTION_LEAD[a.kind];
    const begin = Math.max(release - lead, prior ?? -Infinity, 0);
    const incoming = at(begin);
    const [fromX, fromZ] = toWorld(...incoming.ball);
    const prep =
      reachable &&
      release - begin > 0.12 &&
      (incoming.ballHeight ?? 0) <= 1 &&
      (start.ballHeight ?? 0) <= 1;
    const mid = at((release + end) / 2);
    const [mx, mz] = toWorld(...mid.ball);
    const direct =
      !a.target?.woodwork &&
      (!!f ||
        Math.hypot(mx - (ox + goalX) / 2, mz - (oz + (out ? tz : goalZ)) / 2) <
          Math.max(1.1, length * 0.32));
    if (pass && (!direct || !prep)) continue;
    let x = ox,
      z = oz;
    if (prep && direct && prior === undefined) {
      // Duran top son adımı bekler. Seyrek karede çıkış çoktan
      // başlamışsa şutu oyuncunun erişebildiği yere geri al.
      if (stationary && Math.hypot(fromX - ox, fromZ - oz) < 1.2) {
        x = fromX;
        z = fromZ;
      } else if (near > 0.95) {
        const step = 0.52 / length;
        x = px + (goalX - ox) * step;
        z = pz + (goalZ - oz) * step;
      }
      if (
        Math.hypot(goalX - x, goalZ - z) > 48 * duration ||
        Math.hypot(goalX - x, goalZ - z) < 0.8
      ) {
        x = ox;
        z = oz;
      }
    }
    const dx = goalX - x,
      dz = goalZ - z;
    if (a.target && prep) {
      const [sx, sz] = toWorld(...spot(at(release - 0.6), a));
      const vx = Number.isFinite(sx) ? (px - sx) / 0.6 : 0,
        vz = Number.isFinite(sz) ? (pz - sz) / 0.6 : 0;
      const distance = Math.hypot(dx, dz);
      const opponents = start[a.side === "home" ? "away" : "home"];
      let nearest = Infinity;
      for (let i = 2; i + 1 < opponents.length; i += 2) {
        const [cx, cz] = toWorld(opponents[i]!, opponents[i + 1]!);
        nearest = Math.min(nearest, Math.hypot(x - cx, z - cz));
      }
      const [gx, gz] = toWorld(opponents[0]!, opponents[1]!);
      const goalSide = PITCH_LENGTH / 20;
      a.technique = strikePlan({
        foot: kick.foot,
        position: a.position,
        power: kick.power,
        distance,
        range: Math.hypot(goalSide - Math.sign(dx) * x, z),
        height: a.target.height,
        // Kurtarılan ya da çarpan topu aşırtma seçme.
        keeper:
          !a.target.block && (!save || save.kind === "concede")
            ? {
                gap: Math.hypot(gx - x, gz - z),
                off: goalSide - Math.sign(dx) * gx,
                side: Math.abs((gx - x) * dz - (gz - z) * dx) / distance,
              }
            : undefined,
        duration,
        // Oyuncu kimliği ve mevkisi aynı pozisyondaki teknik tercihi çeşitlendirir.
        seed: stationary
          ? shotSeed(x, z, release)
          : (shotSeed(x, z, release) + (a.signature ?? 0)) % 1,
        freeKick: a.kind === "kickLong",
        penalty: a.kind === "penaltyKick",
        nearest,
        speed: Math.hypot(vx, vz),
        lateral: (kick.foot * (vx * dz - vz * dx)) / distance,
        offset: (kick.foot * ((x - px) * dz - (z - pz) * dx)) / distance,
        angle: Math.atan2(Math.abs(dz), Math.abs(dx)),
      });
    }
    const path = drivePath(
      release,
      end,
      x,
      z,
      dx,
      dz,
      a.target?.height ?? 0,
      kick.power,
      (direct ? a.technique?.bend : undefined) ?? f?.curl ?? 0,
      a.technique?.kind,
    );
    if (direct) {
      if (a.technique) {
        // Kavis hem kale çizgisindeki sonucu korusun hem gövdelerin arasından geçsin.
        const fair = (k: number) =>
          fairBend(x, z, dx, dz, k, !!a.target && !save && !a.target.block && !out?.over);
        const touched = (k: number) => {
          const lane = { ...path, bend: fair(k) };
          let n = 0;
          for (let i = 1; i < 18; i++) {
            const t = release + (duration * i) / 20;
            if (driveHeight(lane, t) > 1.72) continue;
            const [bx, bz] = drivePosition(lane, t, 1);
            const frame = at(t);
            for (const side of ["home", "away"] as const)
              for (let slot = 1; slot * 2 + 1 < frame[side].length; slot++) {
                if (side === a.side && slot === a.slot) continue;
                const [cx, cz] = toWorld(frame[side][slot * 2]!, frame[side][slot * 2 + 1]!);
                if (Math.hypot(cx - bx, cz - bz) < 0.42) n++;
              }
          }
          return n;
        };
        const straight = !["placed", "finesse", "curl", "outside", "trivela", "whip"].includes(
          a.technique.kind,
        );
        path.bend = fair(clearLane(path.bend, straight, touched));
        a.technique.bend = path.bend;
      }
      a.drive = path;
      // Dar açıdan yan ağa giden top fileyi delip panoya koşmasın.
      if (missedAt && (out?.over || Math.abs(goalZ) > 4.4)) sendOut(path, !!out?.over);
      if (save?.reach && a.technique) {
        const hit = save.t + ACTION_LEAD[save.kind];
        Object.assign(save, readStrike(path, save.reach.side ?? 1, hit, save.t, !!save.followUp));
      }
      if (f) {
        f.x = x;
        f.z = z;
        f.dx = tx - x;
        f.dz = tz - z;
      }
    }
    if (!reachable) continue;
    if (prep) {
      const moving = Math.hypot(fromX - x, fromZ - z) > (pass ? 1.2 : 2);
      const settle =
        moving || prior !== undefined
          ? 0
          : Math.min(pass ? 0.065 : 0.175, (release - begin) * 0.33);
      const runUp = stationary && gap(at(release - 1.4), incoming.ball) < 0.35;
      a.preparation = { start: begin, ready: release - settle, release, fromX, fromZ, x, z, runUp };
      // Ayakta bekleyen top son adımı bekler, hareketli top kendi yolunda gelir.
      if (Math.hypot(fromX - ox, fromZ - oz) >= (stationary ? 1.2 : 0.5))
        a.preparation.glide = { from: Math.max(0, release - 0.6), dx: x - ox, dz: z - oz };
      if (prior !== undefined) {
        const rebound = aligned.find((b) => b.reboundShot === a.variant)?.flight;
        if (rebound && rebound.end < release) {
          // İkinci vuruşa giden top eldivenden sekerek gelir.
          a.preparation = {
            ...a.preparation,
            start: rebound.end,
            fromX: rebound.x + rebound.dx + rebound.extra,
            fromZ: rebound.z + rebound.dz + rebound.deflection,
            firstTime: true,
            glide: undefined,
          };
        }
      }
    }
    const yaw = Math.atan2(dx - 2.32 * path.bend * dz, dz + 2.32 * path.bend * dx);
    const [bx, bz] = toWorld(...spot(at(release - 0.4), a));
    const across = (px - bx) * Math.cos(yaw) - (pz - bz) * Math.sin(yaw);
    a.stance = {
      x,
      z,
      yaw,
      approach: Number.isFinite(across) ? Math.max(-0.55, Math.min(0.55, across * 0.42)) : 0,
    };
    if (a.technique && a.preparation) {
      const [sx, sz] = toWorld(...spot(at(release - 0.74), a));
      const u = x - sx,
        v = z - sz;
      if (Number.isFinite(u + v))
        a.approachPlan = approachPlan(
          u * Math.sin(yaw) + v * Math.cos(yaw),
          kick.foot * (-u * Math.cos(yaw) + v * Math.sin(yaw)),
          a.preparation.runUp,
          a.technique,
        );
    }
    a.kick = kick;
  }
  // Kayıttaki iki örnek arasındaki yay ve falso artık kesin. Kalecinin
  // kararını da aynı eğriyle ver. Kale çizgisinin saati ve fileye çarpma
  // yüksekliği ayrı kalır. Bu adım hava topu planından sonra çalışmalı.
  for (const save of aligned) {
    if (save.kind !== "concede" || !save.reach || save.lineAt === undefined) continue;
    const kick =
      save.shotSeq === undefined
        ? undefined
        : aligned.find((a) => a.variant === save.shotSeq && KICKS.has(a.kind));
    const path = kick?.drive;
    const flight = path ?? save.flight;
    if (flight && Math.abs(flight.end - save.lineAt) > 0.001) continue;
    // Kaleci hatasında ayrı bir şut sahnesi yoktur. Hem top hem kaleci
    // için aynı kayıt karesini kullan, taşıma animasyonunun kaymasını ekleme.
    const sample = (t: number) => (flight ? at(t) : interpolateFrame(frames, t, interval)!);
    const point = (t: number) =>
      path ? drivePosition(path, t, 1) : shotPosition(aligned, t, ...toWorld(...sample(t).ball));
    const dir = save.side === "away" ? 1 : -1;
    const depth = (t: number) => dir * (point(t)[0] - toWorld(...spot(sample(t), save))[0]);
    // Kaleci hatası ve kendi kalesine golde bağlı bir şut bulunmayabilir.
    // Ham kayıt için ilk tahminin biraz gerisinden başlayıp aynı kesişimi ara.
    const release = flight?.release ?? (kick ? kick.t + ACTION_LEAD[kick.kind] : undefined);
    const end = save.lineAt;
    let lo = release ?? Math.max(0, save.t + ACTION_LEAD.concede - 0.35),
      hi = end;
    if (lo >= hi) continue;
    const initial = depth(lo);
    if (path && initial >= 0) {
      save.passedKeeper = true;
      continue;
    }
    if (!(initial < 0 && depth(hi) >= 0)) continue;
    for (let n = 0; n < 13; n++) {
      const t = (lo + hi) / 2;
      if (depth(t) < 0) lo = t;
      else hi = t;
    }
    if (release !== undefined && hi - release < 0.04) continue;
    const [x, z] = point(hi);
    const [kx, kz] = toWorld(...spot(sample(hi), save));
    const offset = dir * (z - kz);
    if (!Number.isFinite(offset)) continue;
    save.t = hi - ACTION_LEAD.concede;
    save.saveOrigin = { x: kx, z: kz };
    save.toward = { x, z };

    const kind = kick?.kind;
    const y = path
      ? driveHeight(path, hi)
      : release === undefined
        ? (sample(hi).ballHeight ?? 0) / 10
        : shotArc(
            kind === "header" || kind === "bicycle" || kind === "volley" ? kind : undefined,
            save.reach.height,
            end - release,
            (hi - release) / (end - release),
          );
    save.reach = {
      height: save.reach.height,
      interceptHeight: y + 0.11,
      lateral: Math.abs(offset),
      side: Math.abs(offset) < 0.16 ? 0 : Math.sign(offset),
    };
    if (path)
      Object.assign(save, readStrike(path, save.reach.side ?? 0, hi, save.t, !!save.followUp));
    else if (release !== undefined)
      save.reactAt = Math.max(save.t, release + Math.min(0.16, (hi - release) * 0.55));
  }
  // Son falsoyu çizgide ölç. Auta giden top eldivene bağlanmaz.
  for (let i = 0; i < actions.length; i++) {
    const kick = aligned[i]!;
    const raw = actions[i]!;
    if (!raw.target?.miss && !raw.delivery?.miss) continue;
    const side = kick.side === "home" ? "away" : "home";
    const keeper = (t: number): [number, number] => {
      const f = at(t)[side];
      return toWorld(f[0]!, f[1]!);
    };
    let dive: ClipAction | undefined;
    if (raw.target?.woodwork || raw.delivery?.preserveFlight) {
      // Direk temasını olay saatinden değil, çizgi üzerindeki kayıt örneğinden al.
      // Kafa vuruşunun delivery bilgisi hizalama sırasında kalkabilir.
      const release = kick.air?.release ?? kick.t + ACTION_LEAD[kick.kind];
      const end = raw.target?.time ?? raw.delivery!.end;
      const dir = side === "away" ? 1 : -1;
      for (
        let j = Math.max(0, Math.ceil((release + 0.1) / interval));
        j < frames.length && j * interval <= end + interval;
        j++
      ) {
        const impact = frames[j]!;
        const [x, z] = toWorld(...impact.ball);
        if (Math.abs(dir * x - PITCH_LENGTH / 20) > 0.15 || Math.abs(z) > 3.8) continue;
        const bar = Math.abs(z) < 3.5;
        const height = bar ? 2.44 : (impact.ballHeight ?? 0) / 10 + 0.11;
        const [kx, kz] = keeper(Math.max(release, impact.t - ACTION_LEAD.dive));
        const offset = dir * (z - kz);
        if (!Number.isFinite(offset + kx) || Math.abs(x - kx) > 7) break;
        dive = missReaction(
          side,
          release,
          impact.t,
          kx,
          kz,
          x,
          z,
          Math.abs(offset),
          offset,
          height,
          bar ? (Math.abs(offset) < 0.95 ? "jump" : "reach") : height < 0.75 ? "low" : "stretch",
        );
        break;
      }
    } else if (kick.drive) dive = nearMissDive(kick.drive, side, keeper);
    if (
      dive &&
      !aligned.some((a) => a.slot === 0 && a.side === side && Math.abs(a.t - dive.t) < 0.8)
    )
      aligned.push(dive);
  }
  const last = frames[frames.length - 1]!.t;
  for (const a of aligned) {
    if (a.slot !== 0 || !a.saveOrigin || a.reboundShot !== undefined || !a.reach) continue;
    if (!KEEPER_SAVES.has(a.kind) || a.passedKeeper) continue;
    if (!fullDive(a.kind, a.reach.lateral, a.keeperPlan, a.followUp)) continue;
    const hit = a.t + ACTION_LEAD[a.kind];
    let free = Infinity;
    // Elden ya da ayaktan oyuna sokuş kalkışı bekler; onların anını topun çıkışı belirler.
    for (const b of aligned)
      if (b !== a && b.side === a.side && b.slot === 0 && b.t > a.t && b.saveOrigin)
        free = Math.min(free, (b.reactAt ?? b.t) - hit);
    // Tuttuğu top elinden çıkmadan ya da kayıtta yerinden uzaklaşmadan önce ayakta olmalıdır.
    if (!a.parry && a.kind !== "concede")
      free = Math.min(free, (releaseAfter(frames, interval, a, hit) ?? Infinity) - hit - 0.35);
    for (let s = 0.5; s < Math.min(free, 5) && hit + s < last; s += 0.25) {
      const [kx, kz] = toWorld(...spot(at(hit + s), a));
      if (Math.hypot(kx - a.saveOrigin.x, kz - a.saveOrigin.z) > 6) free = Math.min(free, s);
    }
    a.riseBy = riseTime(a, free);
    // Uçuş seçilsin: şut uzaktansa kaleci köşeye daha erken yatar.
    if (a.riseBy !== undefined && a.flight && !a.followUp)
      a.reactAt = Math.min(a.reactAt ?? a.t, Math.max(hit - 0.6, a.flight.release + 0.12));
  }
  return aligned;
}

/** Seken topta kaleci topu iter; kayıttaki elle dağıtımı oynanmaz. */
function withSpills(actions: ClipAction[], frames: PositionFrame[], interval: number) {
  const spills = spillsOf(frames, interval);
  if (!spills.length) return actions;
  return actions.flatMap((a): ClipAction[] => {
    if (a.slot === 0 && (KICKS.has(a.kind) || a.kind === "keeperThrow")) {
      const at = a.t + ACTION_LEAD[a.kind];
      const s = spills.find(
        (p) => p.keeper.side === a.side && at > p.hit - 0.4 && at < Math.max(p.until, p.hit + 2.2),
      );
      if (!s) return [a];
      if (s.clear === undefined) return [];
      // Topu kalecinin yerine savunmacı uzaklaştırır.
      const kind = a.kind === "kickLong" ? "kickLong" : "kick";
      const { slot } = s.receiver;
      return [
        {
          ...a,
          kind,
          slot,
          t: s.clear - ACTION_LEAD[kind],
          ...(kind === "kick" ? { passTarget: s.mate } : {}),
        },
      ];
    }
    const s = a.shotSeq === undefined ? undefined : spills.find((p) => p.seq === a.shotSeq);
    return [s ? { ...a, parry: true, spill: s.met } : a];
  });
}

/** Topun kayıtta kale çizgisini geçtiği ilk an ve yer (m). */
function lineExit(frames: PositionFrame[], interval: number, release: number) {
  for (let k = Math.floor((release + 0.2) / interval) + 1; k * interval < release + 2.6; k++) {
    const { ball } = frames[k] ?? {};
    if (!ball) return;
    if (ball[0] > 0 && ball[0] < PITCH_LENGTH) continue;
    const [x, z] = toWorld(...ball);
    return { t: k * interval, x, z };
  }
}

/** Vuruşun başlattığı havadan uçuş. */
function loftLeg(frames: PositionFrame[], interval: number, a: ClipAction, release: number) {
  // Olayları tanıtılmamış kayıtta top düz izlenir, duruş da değişmez.
  if (!playFrame(frames, release + 0.3, interval)?.loft) return;
  return trackOf(frames, interval).legs.find(
    (l) =>
      l.loft &&
      Math.abs(l.a.t - release) < 0.3 &&
      (!l.a.who || (l.a.who.side === a.side && l.a.who.slot === a.slot)),
  );
}

interface ShotPath {
  placed?: boolean;
  release: number;
  end: number;
  x: number;
  z: number;
  dx: number;
  dz: number;
  drive: number;
  curl: number;
  deflection: number;
  extra: number;
}

/**
 * Hava direnciyle yavaşlayan, vuruş ayağına göre yönlenen yatay uçuş (metre). Topa vurulacak yer
 * kayıttakinden biraz ötedeyse aradaki fark vuruştan önceki yola yayılır: gelen ya da sürülen top
 * kendi hızıyla ayağa gelir, ayak değmeden öne atlamaz.
 */
export function shotPosition(
  actions: ClipAction[],
  t: number,
  bx: number,
  bz: number,
  swapped = false,
): [number, number] {
  const spot = pathPosition(actions, t, bx, bz, swapped);
  const sign = swapped ? -1 : 1;
  for (const { preparation: p } of actions) {
    if (!p?.glide || t <= p.glide.from || t >= p.release) continue;
    const u = (t - p.glide.from) / (p.release - p.glide.from);
    const w = u * u * (3 - 2 * u);
    return [spot[0] + sign * w * p.glide.dx, spot[1] + sign * w * p.glide.dz];
  }
  return spot;
}

function pathPosition(
  actions: ClipAction[],
  t: number,
  bx: number,
  bz: number,
  swapped: boolean,
): [number, number] {
  const sign = swapped ? -1 : 1;
  for (const a of actions) {
    const p = a.passLane;
    if (p && t >= p.start && t <= p.end) return passSpot(p, t, sign);
  }
  for (const { drive: p } of actions) {
    const off = p?.missed ? runOff(p, t - p.end) : null;
    if (!p || !off) continue;
    const length = Math.hypot(p.dx, p.dz);
    const x = sign * (p.x + p.dx * (1 + off.travel / length)),
      z = sign * (p.z + p.dz * (1 + off.travel / length));
    return [bx + (x - bx) * off.weight, bz + (z - bz) * off.weight];
  }
  // İkinci vuruşun hazırlığı gelen şutu kesemez.
  for (const a of actions) {
    const p = a.drive;
    if (!a.passLane && p && t >= (p.cross?.start ?? p.release) && t <= p.end)
      return drivePosition(p, t, sign);
  }
  for (const a of actions) {
    const p = a.preparation;
    if (p && t >= (p.glide ? p.release : p.start) && t <= p.release) {
      const prepared = prepareBall(p, t, sign);
      // Önceki temasın ofsetini kontrollü pasın hazırlığına yedir.
      // Uçuş başlangıcına, tek vuruşa ve kayarak gelen topa dokunma.
      if (
        a.passLane &&
        !p.glide &&
        !p.firstTime &&
        p.release - p.start > 0.12 &&
        t < p.start + 0.12
      ) {
        const u = (t - p.start) / 0.12;
        const blend = u * u * (3 - 2 * u);
        return [bx + (prepared[0] - bx) * blend, bz + (prepared[1] - bz) * blend];
      }
      return prepared;
    }
  }
  for (const { flight: f, sideStep, kind, lineAt } of actions) {
    // Bağlantısız kendi kalesine golde seyrek kareler topu direğin
    // dışından geçirebilir. Yalnız çizgiye yaklaşırken ağın içine sınırla.
    if (
      !f &&
      kind === "concede" &&
      lineAt !== undefined &&
      t >= lineAt - 0.32 &&
      t < lineAt + 6 &&
      Math.abs(bx) > 51.15 &&
      Math.abs(bz) > 3.42
    ) {
      const u = Math.min(1, (Math.abs(bx) - 51.15) / 1.3);
      return [bx, bz + (Math.sign(bz) * 3.42 - bz) * u * u * (3 - 2 * u)];
    }
    if (f?.placed && t > f.end) {
      if (sideStep && t < sideStep.end)
        return [
          bx + sign * f.extra * Math.max(0, 1 - (t - f.end) / 0.25),
          bz + (sign * (f.z + f.dz) - bz) * (stepOffset(sideStep, t) / sideStep.offset),
        ];
      // Filede kalan top merkeze ışınlanmasın. Santraya dönüşte
      // eski pozisyondan kalan yön düzeltmesini taşıma.
      if (kind === "concede" && sign * bx * Math.sign(f.x + f.dx) > 52 && t < f.end + 6) {
        const u = Math.min(1, Math.max(0, (t - f.end - 0.55) / 4.45));
        return [bx, bz + (sign * (f.z + f.dz) - bz) * (1 - u * u * (3 - 2 * u))];
      }
    }
    if (!f || t < f.release || t > f.end + (f.deflection ? 0.85 : 0.25)) continue;
    if (t > f.end) {
      if (!f.deflection && !f.extra) continue;
      const dt = t - f.end;
      const remaining = sign * Math.max(0, 1 - dt / 0.25);
      if (!f.deflection) return [bx + remaining * f.extra, bz];
      // Eldivenden çıkan topu tekrar kalecinin merkezine çekme. Kayıt
      // çelmeye yetiştiğinde iki yolu aynı yönde birleştir.
      const side = Math.sign(f.deflection) * sign;
      const progress = side * (bz - sign * (f.z + f.dz));
      const target = Math.abs(f.deflection) + 3.2 * dt;
      const blend = Math.min(1, Math.max(0, (dt - 0.54) / 0.31));
      return [
        bx + remaining * f.extra,
        bz + side * Math.max(0, target - progress) * (1 - blend * blend * (3 - 2 * blend)),
      ];
    }
    const s = (t - f.release) / (f.end - f.release);
    // Hızın karesiyle artan sürükleme: mesafeyi logaritmik zamanla örnekle.
    // Verilen çıkış ve varış anları sabit kalır.
    const drag = Math.min(0.65, Math.hypot(f.dx, f.dz) * (0.013 + 0.007 * f.drive));
    const progress = drag > 0 ? Math.log1p(s * Math.expm1(drag)) / drag : s;
    const arc = f.curl * 4 * s * (1 - s) * (0.76 + 0.48 * s);
    return [
      sign * (f.x + (f.dx + f.extra) * progress - f.dz * arc),
      sign * (f.z + (f.dz + f.deflection) * progress + f.dx * arc),
    ];
  }
  // Kaleci hedefi olmayan vuruşlarda da örnekler arasındaki yavaş kalkışı
  // gider. İlk 400 ms içindeki mesafeyi koru, kısa pas ve sekmeyi aşma.
  for (const a of actions) {
    const p = a.launch;
    if (!p || !a.kick || a.drive || a.loft || a.target?.woodwork) continue;
    const s = (t - a.t - ACTION_LEAD[a.kind]) / 0.4;
    if (s < 0 || s >= 1) continue;
    if (
      a.variant !== undefined &&
      actions.some((save) => save.shotSeq === a.variant && save.flight)
    )
      continue;
    const length = Math.hypot(p.dx, p.dz);
    if (length < 2.4 || length > 14) continue;
    const drag = length * 0.024;
    const progress = Math.log1p(s * Math.expm1(drag)) / drag;
    const x = sign * (p.x + p.dx * progress),
      z = sign * (p.z + p.dz * progress);
    const d = Math.hypot(x - bx, z - bz);
    const blend = (1 - s * s * (3 - 2 * s)) * Math.min(1, 0.65 / Math.max(0.001, d));
    return [bx + (x - bx) * blend, bz + (z - bz) * blend];
  }
  return [bx, bz];
}

/**
 * Şutların karelerdeki uçuşu (`ballHeight` yayı için): vuruş hareketinin ve kalecinin hareketinin
 * (`alignActions` sonrası) temas anları. Kaleci hareketi yoksa (auta, bloğa) şutun sonucu olayı.
 */
export function shotFlights(events: MatchEvent[], actions: ClipAction[]): ShotFlights {
  const contact = (seq: number, kinds: (k: ActionKind) => boolean) => {
    const a = actions.find((x) => x.variant === seq && kinds(x.kind));
    return a ? (a.lineAt ?? a.t + ACTION_LEAD[a.kind]) : null;
  };
  const out = new Map<number, ShotTiming>();
  events.forEach((e, k) => {
    const next = events[k + 1];
    if (e.type !== "shot" || !next) return;
    const t0 = contact(e.seq, (x) => KICKS.has(x)) ?? e.t;
    const t1 = contact(next.seq, (x) => KEEPER_SAVES.has(x)) ?? Math.max(next.t, t0);
    const path = actions.find((a) => a.variant === e.seq && a.drive)?.drive;
    const placed =
      !path && (next.type === "goal" || next.type === "save")
        ? actions.find((a) => a.shotSeq === e.seq && (a.flight?.placed || a.keeperPlan))?.reach
            ?.height
        : undefined;
    const end = Math.max(t1, t0 + SAMPLE);
    out.set(
      e.seq,
      path
        ? [path.release, path.end, path]
        : placed !== undefined
          ? [t0, end, undefined, placed]
          : [t0, end],
    );
  });
  return out;
}
