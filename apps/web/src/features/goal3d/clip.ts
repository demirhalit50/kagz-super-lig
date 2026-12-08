import {
  PITCH_LENGTH,
  PITCH_WIDTH,
  type MatchEvent,
  type MatchLineups,
  type PositionFrame,
  type ShotKind,
  type Side,
} from "@kagz/shared";
import { interpolateFrame, lineupsAt } from "@/features/match/replay";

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

export interface GoalClip {
  /** Tekrarın odağı: gol olayı (fırsatta şut, kavgada kavga olayı). */
  goal: MatchEvent;
  /** Tekrarın başı ve sonu (maç saati, sn). */
  start: number;
  end: number;
  /** Ağır çekimin başladığı maç saati. */
  slowFrom: number;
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
  return momentClip(events, goal, goal.t, goal.side);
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
export type ClipWindow = Pick<GoalClip, "start" | "end" | "slowFrom">;

/** Tekrarın gerçek süresi (sn, 1x hızda). */
export function clipRealDuration(c: ClipWindow): number {
  return c.slowFrom - c.start + (c.end - c.slowFrom) / SLOW_RATE;
}

/** Gerçek süre (sn) → maç saati. Ağır çekim bölümünde saat yarım hızda ilerler. */
export function clipMatchTime(c: ClipWindow, real: number): number {
  const normal = c.slowFrom - c.start;
  if (real <= normal) return c.start + Math.max(0, real);
  return Math.min(c.end, c.slowFrom + (real - normal) * SLOW_RATE);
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
export type ShotFlights = ReadonlyMap<number, readonly [number, number]>;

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
  let i = -1;
  for (let k = 0; k < events.length; k++) {
    if (events[k]!.t > t) break;
    i = k;
  }
  // Şutun sonucu (gol, kurtarış) karelerde top varmadan yazılmışsa top hâlâ şutun yayında.
  const before = events[i - 1];
  const late = before?.type === "shot" ? flights?.get(before.seq) : undefined;
  if (late && t < late[1]) i--;
  else if (late && events[i]?.type === "goal") {
    // Ağlara giren top, girdiği yükseklikten yere düşer.
    const fall = t - late[1];
    return Math.max(0, shotEnd(before!, events[i]!) - (GRAVITY / 2) * fall * fall);
  }
  const e = events[i];
  const next = events[i + 1];
  if (!e || !next || next.t <= e.t) return 0;
  // Direğe çarpan şut: yüksekliği motor kaydeder (top direğe çarptığı yükseklikte varır, sonra
  // yere iner).
  if ((e.type === "shot" && next.woodwork) || e.woodwork) return recorded ?? 0;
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
    const peak = 0.4 + (e.xg !== null ? (1 - e.xg) * 0.8 : 0.4);
    return Math.min(MAX_GOAL_HEIGHT, arc(peak) + shotEnd(e, next) * s);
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

/** Şutun kaleye vardığı yükseklik (m): golde zorluk yüksekse köşeye; kaçanda olay sırasından. */
function shotEnd(shot: MatchEvent, outcome: MatchEvent): number {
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
  | "knockdown";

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
  /** Hareketin bu sefer sürdüğü süre (sn); yoksa kendi süresi. Kısaysa animasyon hızlanır. */
  duration?: number;
  /**
   * Kalecinin uçtuğu yer (dünya, m): topun kaleciye en çok yaklaştığı ya da çizgiyi geçtiği an
   * (`alignActions`). Yoksa hareketin başında topun olduğu yer.
   */
  toward?: { x: number; z: number };
}

/** Hareketin vuruş anından ne kadar önce başladığı (sn): vuruş, kafa ve uçuşun tepesi olaya denk gelir. */
export const ACTION_LEAD: Record<ActionKind, number> = {
  kick: 0.25,
  strike: 0.35,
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
  clip: GoalClip,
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
      if (slot !== null) out.push({ t: t - ACTION_LEAD[kind], side, slot, kind, variant: e.seq });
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
    } else if (e.type === "tackle") add(e.t, e.side, me, "tackle");
    else if (e.type === "foul") {
      add(e.t, e.side, me, "tackle");
      add(e.t, other, slotOf(e.targetPlayerId, other), "trip");
    } else if (e.type === "goal") {
      // Kaleci topun ağa girmesinden az önce uçar ve kaçırır.
      add(e.t, other, 0, "concede");
      if (e.seq === clip.goal.seq) add(e.t, e.side, me, "celebrate");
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
/** Kurtarışta top kaleciye bu kadar yaklaşınca değmiş sayılır (m). */
const SAVE_REACH = 1.5;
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
  const at = (t: number) => interpolateFrame(frames, Math.max(0, t), interval)!;
  const spot = (f: PositionFrame, a: ClipAction): [number, number] => [
    f[a.side][2 * a.slot] ?? NaN,
    f[a.side][2 * a.slot + 1] ?? NaN,
  ];
  const gap = (f: PositionFrame, [x, y]: [number, number]) =>
    Math.hypot(f.ball[0] - x, f.ball[1] - y) / 10;
  return actions.map((a) => {
    const lead = ACTION_LEAD[a.kind];
    const contact = a.t + lead;
    if (KICKS.has(a.kind)) {
      // Önce olaydaki oyuncu; pasta bulunamazsa topu karelerde vuran takım arkadaşı (top kapmadan
      // sonra 2D'de topu çoğu zaman yakındaki arkadaşı vurur).
      const slots = [a.slot];
      if (PASS_KICKS.has(a.kind)) for (let j = 1; j < 11; j++) if (j !== a.slot) slots.push(j);
      for (const slot of slots) {
        const who = { ...a, slot };
        let prev = at(contact - KICK_SEARCH.before);
        for (
          let t = contact - KICK_SEARCH.before + SAMPLE;
          t <= contact + KICK_SEARCH.after;
          t += SAMPLE
        ) {
          const f = at(t);
          const speed =
            Math.hypot(f.ball[0] - prev.ball[0], f.ball[1] - prev.ball[1]) / 10 / SAMPLE;
          // Top vurana gelirken değil, ondan uzaklaşırken (pası karşılarken de hızlıdır).
          const near = gap(prev, spot(prev, who));
          if (speed > KICK_SPEED && near <= KICK_REACH && gap(f, spot(f, who)) > near) {
            return { ...who, t: prev.t - lead };
          }
          prev = f;
        }
      }
      return a;
    }
    if (KEEPER_SAVES.has(a.kind)) {
      // Gol: topun çizgiyi geçtiği an. Kurtarış: topun kaleciye değdiği (ya da en çok yaklaştığı) an.
      const line = a.side === "home" ? 0 : PITCH_LENGTH;
      let best = Infinity;
      let hit: PositionFrame | null = null;
      for (let t = contact - SAVE_SEARCH.before; t <= contact + SAVE_SEARCH.after; t += SAMPLE) {
        const f = at(t);
        if (a.kind === "concede") {
          if (line === 0 ? f.ball[0] <= 0 : f.ball[0] >= line) {
            hit = f;
            break;
          }
          continue;
        }
        const d = gap(f, spot(f, a));
        if (d < best) {
          best = d;
          hit = f;
        }
        if (d <= SAVE_REACH) break;
      }
      if (!hit) return a;
      const [x, z] = toWorld(hit.ball[0], hit.ball[1]);
      return { ...a, t: hit.t - lead, toward: { x, z } };
    }
    return a;
  });
}

/**
 * Şutların karelerdeki uçuşu (`ballHeight` yayı için): vuruş hareketinin ve kalecinin hareketinin
 * (`alignActions` sonrası) temas anları. Kaleci hareketi yoksa (auta, bloğa) şutun sonucu olayı.
 */
export function shotFlights(events: MatchEvent[], actions: ClipAction[]): ShotFlights {
  const contact = (seq: number, kinds: (k: ActionKind) => boolean) => {
    const a = actions.find((x) => x.variant === seq && kinds(x.kind));
    return a ? a.t + ACTION_LEAD[a.kind] : null;
  };
  const out = new Map<number, readonly [number, number]>();
  events.forEach((e, k) => {
    const next = events[k + 1];
    if (e.type !== "shot" || !next) return;
    const t0 = contact(e.seq, (x) => KICKS.has(x)) ?? e.t;
    const t1 = contact(next.seq, (x) => KEEPER_SAVES.has(x)) ?? Math.max(next.t, t0);
    out.set(e.seq, [t0, Math.max(t1, t0 + SAMPLE)]);
  });
  return out;
}
