import { continuity } from "./continuity";
import { applyLane, planLanes, type Lane } from "./shooting-lane";
import { keeperCut, showCut, type CutInside } from "./finishing";
import { GATHER, planCorner, stageCorner, type CornerScene } from "./corner-scene";
import { planThrows, stageThrow, type ThrowScene } from "./throw-in";
import {
  PITCH_LENGTH,
  PITCH_WIDTH,
  type MatchEvent,
  type MatchLineups,
  type PositionFrame,
  type Side,
} from "@kagz/shared";
import { interpolateFrame, lineupsAt } from "../match/replay";
import { shotList, type Shot } from "./director";
import { goalParties, type Party } from "./party";
import { flagCalls, type Flag } from "./assistants";
import { careScenes, type Care } from "./care";
import { planFinale, type Finale } from "./finale";
import { planSwaps, type Swap } from "./swaps";
import { freeKickWalls, type Wall } from "./wall";
import { legProgress, loftCurve, loftHeight, planLofts, type Loft } from "./cross-kinds";
import {
  applyHolds,
  foulScenes,
  clearGoals,
  shotScenes,
  type FoulScene,
  type Grip,
  type Hold,
  regretScenes,
} from "./staging";
import { applyEncounters, planEncounters, type Encounter } from "./encounter";
import { applySpills, type Spill } from "./spill";
import { keeperShift } from "./keeper-angle";
import { applyClaims, planClaims, type Claim } from "./claim";
import { applyWeaves, planWeaves, type Weaves } from "./weave";
import { applyReaches, planReaches, type Reach } from "./reach";
import { applyShades, planOnside, type Shade } from "./onside";

/**
 * Topun gerçek izi (Burak, 2026-12-22: "top oyuncular değmeden dolaşıyor, vurmadıkları yöne
 * gidiyor"). Motor konumları saniyede iki kez kaydeder ve top yalnızca bu kayıt anlarında vurulur.
 * Aradaki yolu yumuşak eğriyle doldurmak topu daha ayak değmeden döndürüyor, vuruştan önce geri
 * kaydırıyordu. Burada kayıttan temaslar (kim, ne zaman, nerede) çıkarılır; top iki temas arasında
 * düz gider ve yalnızca yavaşlar. Yalnızca görüntüdür: kayıt, olaylar ve skor değişmez.
 *
 * Ölçüler kayıt birimindedir (desimetre), saatler maç saniyesi.
 */

type Point = readonly [number, number];
type Who = { side: Side; slot: number };

/** Topa dokunulan ya da topun durduğu an. */
export interface Touch {
  t: number;
  x: number;
  y: number;
  who: Who | null;
}
/** İki temas arası: top `a`dan `b`ye `travel` saniyede varır, kalan sürede bekler. */
export interface Leg {
  a: Touch;
  b: Touch;
  travel: number;
  /** Çıkış hızının ortalamaya oranı (0: sabit hız). */
  drag: number;
  /** Duran topa hazırlanırken topun kendiliğinden yerine kayması: görüntüde gizlenir. */
  fetch?: boolean;
  /** Havadan uçuşun falsosu ve yüksekliği (cross-kinds.ts). */
  loft?: Loft;
}
/** Duran topun vuruşu: vuran geriden koşar, ötekiler açılır. */
interface SetPiece {
  from: number;
  kick: number;
  x: number;
  y: number;
  dirX: number;
  dirY: number;
  who: Who;
  /** Kornerde atanın ve ceza sahasının sahnesi (corner-scene.ts). */
  corner?: CornerScene;
}
export interface Track {
  stage?: ReturnType<typeof continuity>;
  cuts?: CutInside[];
  lanes?: Lane[];
  /** Her kayıtta topu ayağında tutan oyuncu (0–21), yoksa −1. */
  holder: Int8Array;
  /** `i`–`i+1` aralığındaki uçuş (`legs` sırası); topu taşıyan varsa −1. */
  legOf: Int32Array;
  legs: Leg[];
  setPieces: SetPiece[];
  /** Topa yetişmek için atılan ek adımlar, saat sırasıyla. */
  lunges: Lunge[];
  /** Faul ve şut sahnelerinde yeri düzeltilen oyuncular; hakemin gittiği fauller. */
  holds: Hold[];
  fouls: FoulScene[];
  grips: Grip[];
  /** Canlı maçta gol sevinci, serbest vuruş barajı ve yayın kamerasının planları. */
  parties: Party[];
  walls: Wall[];
  shots: Shot[];
  /** Oyuncu değişiklikleri ve yan hakemlerin bayrakları. */
  swaps: Swap[];
  flags: Flag[];
  /** Sakatlıkta sağlık ekibi ve maç sonu. */
  cares: Care[];
  finale: Finale | null;
  /** Korner ve taç sahneleri. */
  corners: CornerScene[];
  throws: ThrowScene[];
  /** Çalım ve müdahalede ikilinin buluşması, başlangıç sırasıyla. */
  encounters: Encounter[];
  /** Pas anında ofsayt çizgisine göre düzeltilen yerler (onside.ts). */
  shades: Shade[];
  /** Kaleciden seken toplar ve kademe (spill.ts). */
  spills: Spill[];
  /** Topa dokunması gereken oyuncunun eksik koşuları (reach.ts). */
  reaches: Reach[];
  bare?: number[];
  /** Kalecinin yumrukladığı ortalar (claim.ts). */
  claims?: Claim[];
  /** Sürerken yön değiştirme ve omuz mücadelesi (weave.ts). */
  weaves?: Weaves;
}
/** Kayıtta topun uzağında kalan vuranın topa ulaşması için yolundan sapması. */
export interface Lunge {
  t: number;
  who: Who;
  dx: number;
  dy: number;
}
/** `hidden`: top o an yerine taşınıyor (yeni top konmuş gibi), çizilmez. */
export type PlayFrame = PositionFrame & {
  hidden?: boolean;
  locked?: boolean;
  /** Havadan uçuşta topun görüntüdeki yüksekliği (m) ve türü. */
  loft?: { height: number; flight: Loft };
};

const SIDES = ["home", "away"] as const;
/** Motor, taşınan topu oyuncunun 0,6 m önüne koyar. */
const CARRY = 6;
/** Temas noktası, vuran oyuncunun ayağına en çok bu kadar kayar. */
const REACH = 38;
/** Kayıttaki yol iki temas arasındaki doğrudan bundan çok saparsa araya sekme girer. */
const BEND = 16;
/** Duran topta motorun topu taşıma hızı (dm/sn) ve gizlenecek en kısa yol. */
const FETCH_SPEED = 80;
const FETCH_HIDE = 45;
/** Bundan uzun süre yerinde duran, kimsenin ayağında olmayan top duran toptur (sn). */
const REST = 2;
/** Duran topu kullanacak oyuncu motorda topun tam üstünde bekler. */
const SET_NEAR = 6;
/** Oyuncu topa bu kadar uzaktan yetişmiş sayılır; aradaki yolu koşarak kapatır. */
const LUNGE = 80;
/** Sapmanın temastan önceki ve sonraki süresi (sn). */
const LUNGE_SECONDS = 1.3;
/** Pasın istenen ortalama ve varış hızı (dm/sn); pasörün topu fazladan tutabileceği süre (sn). */
const BRISK = 110;
const ARRIVE = 62;
const HOLD_ON = 0.24;
/** Vuranın gerilme mesafesi ve koşusu. */
const RUN_UP = 27;
const RUN_UP_SECONDS = 1.5;
/** Serbest vuruşta rakip ve takım arkadaşının topa en az uzaklığı. */
const RIVAL_GAP = 93;
const MATE_GAP = 32;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (a: number, b: number, v: number) => {
  const u = clamp((v - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};
const whoOf = (k: number): Who => ({ side: k < 11 ? "home" : "away", slot: k % 11 });
const spot = (f: PositionFrame, k: number): Point => {
  const c = k < 11 ? f.home : f.away;
  const j = (k % 11) * 2;
  return [c[j]!, c[j + 1]!];
};

const holders = new WeakMap<PositionFrame, number>();
/** Topu ayağında tutan oyuncu: motorun koyduğu tam yerde (hücum yönünde 0,6 m önde). */
function holderAt(f: PositionFrame): number {
  let k = holders.get(f);
  if (k !== undefined) return k;
  k = -1;
  let best = 1.6;
  if (!f.ballHeight)
    for (let i = 0; i < 22; i++) {
      const [x, y] = spot(f, i);
      const dir = i < 11 ? 1 : -1;
      const d = Math.hypot(f.ball[0] - clamp(x + CARRY * dir, 0, PITCH_LENGTH), f.ball[1] - y);
      if (d < best) {
        best = d;
        k = i;
      }
    }
  holders.set(f, k);
  return k;
}

/** Topu süren `k`nin kayıttaki koşu yönü (rad) ve hızı (dm/sn); dururken hücum yönüne bakar. */
function heading(frames: PositionFrame[], i: number, k: number) {
  const [ax, ay] = spot(frames[Math.max(0, i - 1)]!, k);
  const [bx, by] = spot(frames[Math.min(frames.length - 1, i + 1)]!, k);
  const dx = bx - ax;
  const dy = by - ay;
  const speed = Math.hypot(dx, dy);
  const w = smooth(8, 24, speed);
  const x = (k < 11 ? 1 : -1) * (1 - w) + (w * dx) / Math.max(1, speed);
  return { angle: Math.atan2((w * dy) / Math.max(1, speed), x), speed };
}

/**
 * Sürülen topun yeri: motor topu hep hücum yönünde 0,6 m öne koyar, geri ya da yana koşan
 * oyuncunun topu arkasında kalıyordu. Burada koşunun önündedir, hızlandıkça biraz açılır.
 */
function carried(
  frames: PositionFrame[],
  i: number,
  k: number,
  u: number,
  f: PositionFrame = frames[i]!,
): Point {
  const a = heading(frames, i, k);
  const b = u > 0 ? heading(frames, Math.min(frames.length - 1, i + 1), k) : a;
  const turn = Math.atan2(Math.sin(b.angle - a.angle), Math.cos(b.angle - a.angle));
  const angle = a.angle + turn * smooth(0, 1, u);
  const speed = a.speed + (b.speed - a.speed) * u;
  const reach = CARRY + 2.4 * smooth(25, 70, speed);
  const [x, y] = spot(f, k);
  return [
    clamp(x + Math.cos(angle) * reach, 0, PITCH_LENGTH),
    clamp(y + Math.sin(angle) * reach, 0, PITCH_WIDTH),
  ];
}

/** Noktaya en yakın oyuncu (iki komşu kaydın arasında, `t` anında). */
function nearest(f: PositionFrame, x: number, y: number) {
  let who = -1;
  let gap = Infinity;
  for (let k = 0; k < 22; k++) {
    const [px, py] = spot(f, k);
    const d = Math.hypot(px - x, py - y);
    if (d < gap) {
      gap = d;
      who = k;
    }
  }
  return { who, gap };
}

const tracks = new WeakMap<PositionFrame[], Track>();
interface Play {
  events: readonly MatchEvent[];
  lineups: MatchLineups | null;
  live: boolean;
}
const plays = new WeakMap<PositionFrame[], Play>();

/**
 * Maç olayları: hangi bekleyişin serbest vuruş ya da korner olduğu buradan bilinir. `live`: tam
 * maç (canlı ya da tekrar); gol sevinci orada kurulur, gol tekrarının kendi sevinci vardır.
 */
export function describePlay(
  frames: PositionFrame[],
  events: readonly MatchEvent[],
  lineups: MatchLineups | null = null,
  live = false,
) {
  const known = plays.get(frames);
  if (known?.events === events && known.lineups === lineups && known.live === live) return;
  plays.set(frames, { events, lineups, live });
  tracks.delete(frames);
}

export function trackOf(frames: PositionFrame[], interval: number): Track {
  const hit = tracks.get(frames);
  if (hit) return hit;
  const n = frames.length;
  const holder = new Int8Array(n);
  for (let i = 0; i < n; i++) holder[i] = holderAt(frames[i]!);
  const {
    events,
    lineups,
    live = false,
  }: Partial<Play> & { events: Play["events"]; lineups: Play["lineups"] } = plays.get(frames) ?? {
    events: [],
    lineups: null,
  };
  // Tek dokunuşta "top ayaktan 60 cm önde" karesi hiç oluşmayabilir.
  // Taç ve devam pası aynı alıcıyı doğruluyorsa en yakın örnekte uçuşu böl.
  if (lineups)
    events.forEach((pass, i) => {
      if (
        pass.type !== "pass" ||
        events[i - 1]?.type !== "throwIn" ||
        !pass.side ||
        !pass.targetPlayerId
      )
        return;
      const next = events[i + 1];
      if (
        !next ||
        next.side !== pass.side ||
        next.playerId !== pass.targetPlayerId ||
        next.t <= pass.t ||
        next.t > (n - 1) * interval
      )
        return;
      const slot = lineupsAt(lineups, events as MatchEvent[], i)?.[pass.side].find(
        (p) => p.playerId === next.playerId,
      )?.slot;
      if (slot === undefined) return;
      const k = slot + (pass.side === "home" ? 0 : 11);
      // Son yarım karede top hâlâ havadaysa, ancak olay konumu da
      // buluşmayı doğruluyorsa kalan uçuş mesafesini hesaba kat.
      const [ex, ey] = spot(next.snapshot, k);
      const endGap = Math.hypot(next.snapshot.ball[0] - ex, next.snapshot.ball[1] - ey);
      const tail = Math.max(0, next.t - Math.floor(next.t / interval + 1e-6) * interval);
      let best = endGap <= 30 ? Math.max(40, Math.min(60, endGap + 120 * tail)) : 40,
        contact = -1;
      for (
        let h = Math.ceil((pass.t + 0.5) / interval);
        h <= Math.floor(next.t / interval + 1e-6);
        h++
      ) {
        const f = frames[h]!;
        const [x, y] = spot(f, k);
        const gap = Math.hypot(f.ball[0] - x, f.ball[1] - y);
        if (gap < best) {
          best = gap;
          contact = h;
        }
      }
      if (contact >= 0) holder[contact] = k;
    });
  const track: Track = {
    holder,
    legOf: new Int32Array(n).fill(-1),
    legs: [],
    setPieces: [],
    lunges: [],
    holds: [],
    fouls: [],
    grips: [],
    parties: [],
    walls: [],
    shots: [],
    swaps: [],
    flags: [],
    cares: [],
    finale: null,
    corners: [],
    throws: [],
    encounters: [],
    shades: [],
    spills: [],
    reaches: [],
  };
  let i = 0;
  while (i < n) {
    if (holder[i]! >= 0 && (i + 1 >= n || holder[i + 1]! >= 0)) {
      i++;
      continue;
    }
    let end = i + 1;
    while (end < n && holder[end]! < 0) end++;
    if (end >= n) end = n - 1;
    if (end <= i) break;
    append(track, frames, interval, i, end);
    i = end;
  }
  track.lunges.sort((a, b) => a.t - b.t);
  keepBall(track, frames, interval, events, lineups);
  setPieces(track, frames, interval, events);
  track.throws = planThrows(frames, interval, events, lineups, track.legs);
  planLofts(track.legs, frames, interval, events);
  const { holds, fouls } = foulScenes(frames, interval, events, lineups);
  track.fouls = fouls;
  const shots = shotScenes(frames, interval, events, track.legs, track.lunges, (t) =>
    keeperFree(track, t),
  );
  track.grips = shots.grips;
  track.spills = shots.spills;
  track.bare = shots.bare;
  // Kalecinin yerine savunmacının vurduğu uzun topun kavisi yeni çıkış yerinden başlar.
  const cleared = track.legs.filter((l) => shots.spills.some((s) => s.clear && l.a.t === s.clear));
  for (const leg of cleared) {
    leg.loft = undefined;
    // Kayıtta top bu sırada kalecidedir: o kareler de yeni uçuşa aittir.
    const index = track.legs.indexOf(leg);
    const first = track.legOf.indexOf(index);
    const from = Math.floor(leg.a.t / interval);
    if (first > from) track.legOf.fill(index, from, first);
  }
  planLofts(cleared, frames, interval, events);
  const kicks = freeKickWalls(frames, interval, events, lineups, track.legs, track.setPieces);
  track.walls = kicks.walls;

  const goals = live
    ? goalParties(frames, interval, events, lineups)
    : { parties: [], holds: [] as Hold[] };
  track.parties = goals.parties;
  track.holds = [...holds, ...shots.holds, ...kicks.holds, ...goals.holds].sort(
    (a, b) => a.start - b.start,
  );
  if (live) {
    track.holds.push(...regretScenes(frames, interval, events, lineups));
    track.cares = careScenes(frames, interval, events, fouls, track.holds);
    const changes = planSwaps(frames, interval, events, lineups, track.holds, track.cares);
    const over = planFinale(frames, interval, events, lineups);
    track.finale = over.finale;
    track.swaps = changes.swaps;
    track.holds = [...track.holds, ...changes.holds, ...over.holds].sort(
      (a, b) => a.start - b.start,
    );
    track.flags = flagCalls(events, frames, interval).sort((a, b) => a.from - b.from);
  }
  if (live)
    track.shots = shotList(
      events,
      fouls,
      goals.parties,
      kicks.walls,
      track.setPieces,
      track.swaps,
      track.flags,
      track.cares,
      track.finale,
      (k, side, id) =>
        lineupsAt(lineups, events as MatchEvent[], k)?.[side].find((p) => p.playerId === id)?.slot,
    );
  if (lineups)
    track.cuts = events.flatMap((e, i) => {
      const p = events[i - 1];
      if (
        !e.side ||
        e.type !== "shot" ||
        e.shotKind !== "foot" ||
        p?.side !== e.side ||
        p.type !== "pass" ||
        p.targetPlayerId !== e.playerId ||
        e.t - p.t < 3.6
      )
        return [];
      const slot = lineupsAt(lineups, events as MatchEvent[], i)?.[e.side].find(
        (a) => a.playerId === e.playerId,
      )?.slot;
      const cut = slot ? keeperCut(frames, interval, e.side, slot, e.t) : undefined;
      return cut ? [cut] : [];
    });
  if (lineups) track.lanes = planLanes(events, lineups, frames, interval);
  if (lineups) track.stage = continuity(track, frames, interval, events, lineups);
  tracks.set(frames, track);
  // İkililer, öteki sahneler yerleştikten sonra o karelerin üstüne kurulur.
  track.encounters = planEncounters(track, frames, interval, events, lineups, (t) =>
    playFrame(frames, t, interval)!,
  );
  planOnside(track, events, lineups, (t) => playFrame(frames, t, interval)!);
  if (lineups) {
    const at = (t: number) => playFrame(frames, t, interval)!;
    const busy = ({ side, slot }: Who, from: number, to: number) =>
      // Şut öncesi kesme ve pas koridoru sahneleri ikilinin yerini kendileri kurar.
      track.cuts?.some((c) => c.start < to && c.end > from) ||
      track.lanes?.some((l) => l.start < to && l.hit + 1.65 > from) ||
      track.holds.some(
        (h) => h.side === side && h.slot === slot && h.start < to && h.until > from,
      ) ||
      track.throws.some(
        (s) => s.side === side && s.slot === slot && s.start < to && s.end > from,
      ) ||
      (!slot &&
        events.some(
          (e) => e.type === "shot" && e.side !== side && e.t < to + 0.5 && e.t + 2.2 > from,
        ));
    clearGoals(track.holds, events, at);
    track.claims = planClaims(events, track.legs, at, (n - 1) * interval, busy);
    track.weaves = planWeaves(track, interval, at, busy);
    // Her şey yerleştikten sonra topun başında kimse kalmayan anlar tamamlanır.
    planReaches(
      track.legs,
      track.reaches,
      at,
      (n - 1) * interval,
      busy,
      (t) =>
        track.throws.some((s) => t > s.dead && t < s.land - 0.05) ||
        !!track.claims?.some((c) => t > c.kick + 0.05 && t < c.met + 0.02),
    );
  }
  return track;
}

/**
 * Canlı yayında birkaç saniyede bir yeni kayıt gelir ve dizi uzar. Bitmiş uçuşlar yeniden
 * hesaplanmaz: aynı iki kayıt arasındaki sonuç saklanır.
 */
interface Part extends Pick<Track, "legs" | "lunges"> {
  firstOwner: number;
  lastOwner: number;
  end: PositionFrame;
  legOf: Int32Array;
}
const parts = new WeakMap<PositionFrame, Part>();
function append(track: Track, frames: PositionFrame[], interval: number, from: number, to: number) {
  const key = frames[from]!;
  let part = parts.get(key);
  if (
    !part ||
    part.firstOwner !== track.holder[from] ||
    part.lastOwner !== track.holder[to] ||
    part.end !== frames[to] ||
    part.legOf.length !== to - from
  ) {
    const own: Track = {
      ...track,
      legs: [],
      setPieces: [],
      lunges: [],
      holds: [],
      fouls: [],
      grips: [],
      parties: [],
      walls: [],
      shots: [],
      swaps: [],
      flags: [],
      cares: [],
      finale: null,
      corners: [],
      throws: [],
      encounters: [],
      shades: [],
      spills: [],
      reaches: [],
    };
    flights(own, frames, interval, from, to);
    part = {
      firstOwner: track.holder[from]!,
      lastOwner: track.holder[to]!,
      end: frames[to]!,
      legs: own.legs,
      lunges: own.lunges,
      legOf: own.legOf.slice(from, to),
    };
    // Dizinin sonunda kesilen uçuş, devamı gelince değişir.
    if (to < frames.length - 1) parts.set(key, part);
  }
  const base = track.legs.length;
  // Şut sahnesi uçuşun ucunu değiştirir: saklanan parça bozulmasın diye kopya.
  for (const leg of part.legs) track.legs.push({ ...leg });
  for (const l of part.lunges) track.lunges.push(l);
  part.legOf.forEach((k, m) => {
    if (k >= 0) track.legOf[from + m] = base + k;
  });
}

/** Serbest vuruş ve kornerlerde topun beklediği süre, vuran ve vuruş yönü. */
function setPieces(
  track: Track,
  frames: PositionFrame[],
  interval: number,
  events: readonly MatchEvent[],
) {
  let index = 0;
  events.forEach((e, k) => {
    if (e.type !== "freeKick" && e.type !== "corner") return;
    const limit = Math.max(e.t, Math.min(events[k + 1]?.t ?? e.t, e.t + 40)) + 2.6;
    while (index < track.legs.length && track.legs[index]!.a.t < e.t - 0.6) index++;
    for (let i = index; i < track.legs.length && track.legs[i]!.a.t <= limit; i++) {
      const { a, b, fetch } = track.legs[i]!;
      // Devre düdüğünde kesilen serbest vuruşu ikinci yarı santrasına bağlama.
      if (events.slice(k + 1, k + 6).some((v) => v.type === "halfTime" && v.t <= b.t)) break;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const length = Math.hypot(dx, dy);
      if (!a.who || fetch || length < 30) continue;
      let first = Math.min(frames.length - 1, Math.floor(a.t / interval + 1e-6));
      while (first > 0) {
        const { ball } = frames[first - 1]!;
        if (Math.hypot(ball[0] - a.x, ball[1] - a.y) > 14) break;
        first--;
      }
      // Top yerine vardıktan sonra beklemeye başlar.
      const arrived = track.legs[i - 1]?.b.t ?? 0;
      const from = Math.max(first * interval, arrived < a.t ? arrived : 0);
      if (a.t - from < 1) continue;
      const piece: SetPiece = {
        from,
        kick: a.t,
        x: a.x,
        y: a.y,
        dirX: dx / length,
        dirY: dy / length,
        who: a.who,
      };
      if (e.type === "corner") {
        piece.corner = planCorner(frames, interval, piece, track.legs, track.legs[i]!);
        if (piece.corner) track.corners.push(piece.corner);
      }
      track.setPieces.push(piece);
      break;
    }
  });
}

/** Kimsenin ayağında olmayan topun `from`–`to` kayıtları arasındaki temasları ve uçuşları. */
function flights(
  track: Track,
  frames: PositionFrame[],
  interval: number,
  from: number,
  to: number,
) {
  const at = (i: number) => frames[i]!.ball;
  const same = (i: number, j: number) =>
    Math.hypot(at(i)[0] - at(j)[0], at(i)[1] - at(j)[1]) <= 1.5;
  type Node = { i: number; j: number; rest?: boolean };
  const nodes: Node[] = [];
  // Motor her vuruştan önce topu bir kayıt boyunca yerinde tutar: bekleyiş = temas.
  let i = from;
  while (i <= to) {
    let j = i;
    while (j < to && same(i, j + 1)) j++;
    if (i === from || j === to || j > i)
      nodes.push({ i, j, rest: (j - i) * interval >= REST && track.holder[i]! < 0 });
    i = j + 1;
  }
  if (nodes[nodes.length - 1]!.j < to) nodes.push({ i: to, j: to });
  // Beklemeden sekilen yer (direk, blok): doğrudan en çok sapan kayıt.
  for (let k = 0; k + 1 < nodes.length;) {
    const a = nodes[k]!.j;
    const b = nodes[k + 1]!.i;
    const [ax, ay] = at(a);
    const dx = at(b)[0] - ax;
    const dy = at(b)[1] - ay;
    const length = Math.hypot(dx, dy);
    let worst = Math.max(BEND, length * 0.08);
    let split = -1;
    for (let m = a + 1; m < b; m++) {
      const px = at(m)[0] - ax;
      const py = at(m)[1] - ay;
      const u = length > 1 ? clamp((px * dx + py * dy) / (length * length), 0, 1) : 0;
      const off = Math.hypot(px - u * dx, py - u * dy);
      if (off > worst) {
        worst = off;
        split = m;
      }
    }
    // Son adımda top alıcının ayağına alınır: oradaki küçük sapma sekme değil, karşılamadır.
    if (split < 0 || (split === b - 1 && track.holder[b]! >= 0 && worst < REACH)) k++;
    else nodes.splice(k + 1, 0, { i: split, j: split });
  }

  const touches: { in: Touch; out: Touch; node: Node }[] = nodes.map((node) => {
    const [x, y] = at(node.i);
    const start = node.i * interval;
    const last = node.j * interval;
    const inside = node.i > from || track.holder[from]! < 0;
    const held = track.holder[node.i]!;
    if (held >= 0) {
      // Vuruştan önceki son kontrol: top ayaktayken çıkar, oyuncu uzaklaştıktan sonra değil.
      const [cx, cy] = carried(frames, node.i, held, 0);
      const touch = { t: start, x: cx, y: cy, who: whoOf(held) };
      return { in: touch, out: touch, node };
    }
    const taken = node.rest ? nearest(frames[node.j]!, x, y) : null;
    if (taken && taken.gap <= SET_NEAR) {
      const next = node.j < to ? at(node.j + 1) : null;
      // Duran top: vuruş anı, sonraki kayda kadar gidilen yoldan.
      const step = next ? Math.hypot(next[0] - x, next[1] - y) : 0;
      const after = node.j + 2 <= to ? at(node.j + 2) : null;
      const pace = after && next ? Math.hypot(after[0] - next[0], after[1] - next[1]) : step;
      const lag = next ? interval * (1 - clamp(step / Math.max(1, pace), 0.1, 1)) : 0;
      const who = whoOf(taken.who);
      return { in: { t: start, x, y, who: null }, out: { t: last + lag, x, y, who }, node };
    }
    // Tek vuruş, kesme, sekme: bekleyiş içinde oyuncunun topa en yakın olduğu an.
    let best = { who: -1, gap: Infinity, t: start };
    const steps = Math.max(4, Math.ceil((last - start) * 5));
    for (let s = 0; s <= steps; s++) {
      const t = start + ((last - start) * s) / steps;
      const near = nearest(interpolateFrame(frames, t, interval)!, x, y);
      if (near.gap < best.gap - 0.5) best = { ...near, t };
    }
    if (node.rest) {
      // Sahipsiz duran top: ona ilk yetişen vurur, top o ana kadar bekler.
      const who = best.gap < LUNGE ? whoOf(best.who) : null;
      if (who) lunge(track, frames, interval, best.t, best.who, x, y);
      return { in: { t: start, x, y, who: null }, out: { t: best.t, x, y, who }, node };
    }
    const goalmouth = x < 12 || x > PITCH_LENGTH - 12;
    if (!inside || best.gap > LUNGE || (goalmouth && best.gap > 12)) {
      const touch = { t: best.gap > LUNGE ? start : best.t, x, y, who: null };
      return { in: touch, out: touch, node };
    }
    // Top, vuranın ayağına gelir: oyuncu topa kaymaz, pas ona gider.
    const [px, py] = spot(interpolateFrame(frames, best.t, interval)!, best.who);
    const pull = best.gap > CARRY ? Math.min(REACH, best.gap - CARRY) / best.gap : 0;
    const touch = {
      t: best.t,
      x: x + (px - x) * pull,
      y: y + (py - y) * pull,
      who: whoOf(best.who),
    };
    lunge(track, frames, interval, best.t, best.who, touch.x, touch.y);
    return { in: touch, out: touch, node };
  });

  // Sekiz metre çevresinde kimse yokken (direk değilse) top yön değiştirmez: ara nokta atlanır.
  for (let k = touches.length - 2; k > 0; k--) {
    const { in: touch, node } = touches[k]!;
    const post = touch.x < 12 || touch.x > PITCH_LENGTH - 12;
    if (touch.who || node.rest || post) continue;
    if (nearest(frames[node.i]!, touch.x, touch.y).gap > LUNGE) touches.splice(k, 1);
  }

  if (touches.length === 1) {
    // Top yerinde dururken el değiştirdi (kapılan top): yeni sahibinin ayağına kısa yuvarlanır.
    const ends = [from, to].map((m) => {
      const k = track.holder[m]!;
      const [x, y] = k < 0 ? at(m) : carried(frames, m, k, 0);
      return { t: m * interval, x, y, who: k < 0 ? null : whoOf(k) };
    });
    const [a, b] = ends as [Touch, Touch];
    const index = track.legs.push({ a, b, travel: b.t - a.t, drag: 0.3 }) - 1;
    track.legOf.fill(index, from, to);
  }
  for (let k = 0; k + 1 < touches.length; k++) {
    const a = touches[k]!.out;
    const b = touches[k + 1]!.in;
    const ia = touches[k]!.node.j;
    const ib = touches[k + 1]!.node.i;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    const total = Math.max(0.05, b.t - a.t);
    // Topun durduğu an: kalan yol kalmadığında bekleme uçuş süresi sayılmaz.
    let travel = total;
    let lag = 0;
    let count = 0;
    if (length > 3) {
      const progress = (m: number) =>
        ((at(m)[0] - a.x) * dx + (at(m)[1] - a.y) * dy) / (length * length);
      for (let m = ia + 1; m < ib; m++)
        if (progress(m) > 0.97) {
          travel = clamp(m * interval - a.t, 0.2, total);
          break;
        }
      for (let m = ia + 1; m < ib; m++) {
        const u = (m * interval - a.t) / travel;
        if (u <= 0.05 || u >= 0.95) continue;
        lag += (progress(m) - u) / (u * (1 - u));
        count++;
      }
    }
    const leg: Leg = { a, b, travel, drag: clamp(count ? lag / count : 0.3, 0.05, 0.62) };
    const node = touches[k + 1]!.node;
    // Kayıtta top yerine varıp alıcıyı bekleyebilir. Birden kesilmez: kısa bekleyiş uçuşa yayılır,
    // uzunsa top sürtünmeyle yavaşlayarak durur ve alıcı ona gelir.
    if (travel < total || node.rest) {
      leg.travel = Math.min(total, Math.max(travel * 1.45, total - travel < 0.65 ? total : 0));
      if (leg.travel < total || !b.who)
        leg.drag = Math.max(leg.drag, clamp(1 - (4 * leg.travel) / Math.max(1, length), 0, 1));
    }
    if (node.rest && length > 3) {
      const speed = length / total;
      const alone = nearest(frames[ib]!, b.x, b.y).gap > 12 || length > FETCH_HIDE;
      let steady = true;
      for (let m = ia + 1; m < ib - 1; m++) {
        const step = Math.hypot(at(m + 1)[0] - at(m)[0], at(m + 1)[1] - at(m)[1]) / interval;
        if (Math.abs(step - FETCH_SPEED) > 6) steady = false;
      }
      if (steady && speed < FETCH_SPEED + 8 && alone && length > FETCH_HIDE) leg.fetch = true;
    }
    // Oyun durmuşken yeni yerine süzülen top: yerinde bekler, sonunda oraya konmuş görünür.
    if (!leg.fetch && total > 2.5 && length > 15 && length / total < 25) {
      leg.a = { ...a, t: b.t - 0.8 };
      leg.travel = 0.8;
      leg.fetch = true;
    }
    if (a.who && b.who && !node.rest && !leg.fetch) hurry(leg, frames, interval, length);
    const index = track.legs.push(leg) - 1;
    for (let m = k ? ia : touches[k]!.node.i; m < ib; m++) track.legOf[m] = index;
    // Bekleyen top da bu uçuşun sonundadır.
    const next = touches[k + 1]!;
    for (let m = next.node.i; m < next.node.j; m++) if (track.legOf[m]! < 0) track.legOf[m] = index;
  }
}

/**
 * Pas alıcıya sürünerek varmaz (Burak, 2026-12-25: "top temas olmadan çok sürükleniyor"). Kayıtta
 * top ağır gidiyorsa pasör onu ayağında biraz daha tutar, top çıkınca da canlı gider.
 */
function hurry(leg: Leg, frames: PositionFrame[], interval: number, length: number) {
  const { a, b } = leg;
  if (length < 25) return;
  // Havadan gelen top (orta, kafaya pas) kendi kavisini izler.
  for (let m = Math.ceil(a.t / interval); m * interval < b.t; m++)
    if ((frames[m]?.ballHeight ?? 0) > 8) return;
  const want = length / BRISK;
  const spare = Math.min(HOLD_ON, leg.travel - want);
  if (spare > 0.04) {
    const [px, py] = spot(
      interpolateFrame(frames, a.t + spare, interval)!,
      (a.who!.side === "home" ? 0 : 11) + a.who!.slot,
    );
    // Pasör bu arada topun yanında kalmalı.
    if (Math.hypot(px - a.x, py - a.y) < 15) {
      leg.a = { ...a, t: a.t + spare };
      leg.travel = Math.max(0.2, Math.min(leg.travel - spare, b.t - leg.a.t));
    }
  }
  const pace = length / leg.travel;
  leg.drag = Math.min(leg.drag, Math.max(0.05, 1 - ARRIVE / pace));
}

/** Tuttuğu toptan sonra kalecinin oyunu en erken başlattığı an ve pasının en yüksek hızı (dm/sn). */
const KEEP_BALL = 3.1;
const KEEPER_PASS = 215;

/**
 * Motor kaleciye topu tuttuktan yarım saniye sonra attırır; uçup düşen kaleci yerden kalkmadan top
 * elinden çıkıyordu (Burak, 2026-12-26). Top biraz daha elde bekler, sonra canlı gider ve alıcıya
 * kayıttaki anda varır.
 */
function keepBall(
  track: Track,
  frames: PositionFrame[],
  interval: number,
  events: readonly MatchEvent[],
  lineups: MatchLineups | null,
) {
  events.forEach((e, i) => {
    if (e.type !== "save" || !e.side) return;
    const slot =
      lineupsAt(lineups, events as MatchEvent[], i)?.[e.side].find((p) => p.playerId === e.playerId)
        ?.slot ?? 0;
    const leg = track.legs.find(
      ({ a }) => a.t > e.t - 0.3 && a.t < e.t + 3 && a.who?.side === e.side && a.who.slot === slot,
    );
    if (!leg || leg.fetch) return;
    // Çelinen top tutulmamıştır: ardından korner ya da ikinci şut gelir.
    const loose = events.some(
      (n) => n.t > e.t && n.t < e.t + 4 && ["corner", "shot", "goal"].includes(n.type),
    );
    if (loose) return;
    const length = Math.hypot(leg.b.x - leg.a.x, leg.b.y - leg.a.y);
    const end = leg.a.t + leg.travel;
    const release = Math.min(e.t + KEEP_BALL, end - Math.max(0.5, length / KEEPER_PASS));
    if (release <= leg.a.t + 0.1) return;
    leg.a = { ...leg.a, t: release };
    leg.travel = end - release;
  });
}

function lunge(
  track: Track,
  frames: PositionFrame[],
  interval: number,
  t: number,
  k: number,
  x: number,
  y: number,
) {
  const [px, py] = spot(interpolateFrame(frames, t, interval)!, k);
  const gap = Math.hypot(x - px, y - py);
  if (gap <= CARRY + 1) return;
  const pull = (gap - CARRY) / gap;
  track.lunges.push({ t, who: whoOf(k), dx: (x - px) * pull, dy: (y - py) * pull });
}

/** Kaleciden seken toplar; olayları tanıtılmamış kayıtta boş. */
export function spillsOf(frames: PositionFrame[], interval: number): readonly Spill[] {
  return plays.has(frames) ? trackOf(frames, interval).spills : [];
}

/** Şutun eldivene vardığı an; sahne kurulmadıysa `undefined`. */
export function saveTime(frames: PositionFrame[], interval: number, seq: number | undefined) {
  if (seq === undefined || !plays.has(frames)) return;
  return trackOf(frames, interval).grips.find((g) => g.seq === seq)?.t;
}

/**
 * Oyuncunun `t` yakınında topu aldığı an ile topun ondan sonra yeniden çıktığı an. İlk dokunuş ve
 * vuruş bu iki saate bağlanır: ayak ile topun yolu ayrı saatlerde oynarsa top arada sıçrar.
 */
export function heldBetween(
  frames: PositionFrame[],
  interval: number,
  { side, slot }: Who,
  t: number,
): { from: number; until: number } | undefined {
  if (!plays.has(frames)) return;
  const { legs } = trackOf(frames, interval);
  const k = legs.findIndex(
    (l) => Math.abs(l.b.t - t) < 0.45 && l.b.who?.side === side && l.b.who.slot === slot,
  );
  if (k < 0) return;
  return { from: legs[k]!.b.t, until: legs[k + 1]?.a.t ?? Infinity };
}

/** Topun ayakta kaldığı sürenin iki ucu; top o an kimsenin ayağında değilse `null`. */
export function possession(frames: PositionFrame[], interval: number, t: number) {
  if (!plays.has(frames)) return;
  const { holder, legs, legOf } = trackOf(frames, interval);
  const i = clamp(Math.floor(t / interval + 1e-6), 0, frames.length - 1);
  const k = holder[i]!;
  if (k < 0) return null;
  let from = i;
  let until = i;
  while (from > 0 && i - from < 4 && holder[from - 1] === k) from--;
  while (until + 1 < holder.length && until - i < 4 && holder[until + 1] === k) until++;
  const out = legs[legOf[until]!]?.a.t;
  return {
    who: whoOf(k),
    from: from * interval,
    until:
      out !== undefined && Math.abs(out - until * interval) < interval ? out : until * interval,
  };
}

/** Topun bu oyuncunun ayağından `t` yakınında çıktığı an; vuruş örnekleme adımına takılmasın. */
export function departure(frames: PositionFrame[], interval: number, who: Who, t: number) {
  if (!plays.has(frames)) return;
  let best: number | undefined;
  for (const { a } of trackOf(frames, interval).legs) {
    if (a.t > t + 0.25) break;
    if (a.who?.side !== who.side || a.who.slot !== who.slot) continue;
    if (Math.abs(a.t - t) < Math.min(0.25, Math.abs((best ?? Infinity) - t))) best = a.t;
  }
  return best;
}

/** Topun bu oyuncudan `t` sonrasında ilk çıktığı an. */
export function releaseAfter(frames: PositionFrame[], interval: number, who: Who, t: number) {
  if (!plays.has(frames)) return;
  return trackOf(frames, interval).legs.find(
    ({ a }) => a.who?.side === who.side && a.who.slot === who.slot && a.t > t && a.t < t + 8,
  )?.a.t;
}

/** Uçuştaki top: çıkışta hızlı, varışta yavaş, geri dönmez. Havadan giden top kavis çizer. */
export function legSpot(leg: Leg, t: number): Point {
  const u = clamp((t - leg.a.t) / leg.travel, 0, 1);
  const s = legProgress(leg, u);
  const dx = leg.b.x - leg.a.x;
  const dy = leg.b.y - leg.a.y;
  const c = leg.loft ? loftCurve(leg.loft, s) : 0;
  return [leg.a.x + dx * s - dy * c, leg.a.y + dy * s + dx * c];
}

/**
 * Oyuncu görünümünde topun kendisi: ayaktayken motorun kaydı (oyuncuyla ilerler), havadayken ve
 * yuvarlanırken temaslar arası düz yol. `interpolateFrame` ile aynı imza.
 */
export function playFrame(frames: PositionFrame[], t: number, interval = 0.5): PlayFrame | null {
  // Son düdükten sonra kayıt biter: top durur, sahneler (finale.ts) sürer.
  const clock = t;
  t = Math.min(t, (frames.length - 1) * interval);
  const f = interpolateFrame(frames, t, interval);
  // Olayları tanıtılmamış ya da eksik kadrolu kayıtta iz çıkarılmaz.
  if (!f || frames.length < 3 || !plays.has(frames) || f.home.length < 22 || f.away.length < 22)
    return f;
  const track = trackOf(frames, interval);
  const i = clamp(Math.floor(t / interval + 1e-6), 0, frames.length - 1);
  const piece = track.setPieces.find((p) => t > p.from && t < p.kick + 0.9);
  const out: PlayFrame = { ...f, t };
  liven(track, frames, out, i, t, interval, piece);
  const free = keeperFree(track, t);
  if (free)
    for (const side of SIDES) {
      const [dx, dy] = keeperShift(frames, interval, side, t);
      out[side][0] = out[side][0]! + free * dx;
      out[side][1] = out[side][1]! + free * dy;
    }
  const index = track.legOf[i]!;
  let leg: Leg | undefined = track.legs[index];
  // Temas anı kayıt aralığının içindeyse önceki ya da sonraki uçuşa geç.
  if (leg && t < leg.a.t) {
    // Yalnız aynı temasta biten uçuş sayılır: arada sürme varsa top eski yerine dönmesin.
    const before = track.legs[index - 1];
    if (before && Math.hypot(before.b.x - leg.a.x, before.b.y - leg.a.y) < 2) leg = before;
  } else if (leg && t > leg.b.t) {
    const after = track.legs[index + 1];
    if (after && t >= after.a.t) leg = after;
  }
  if (leg) {
    out.ball = [...legSpot(leg, t)] as [number, number];
    if (leg.loft && t >= leg.a.t && t <= leg.b.t)
      out.loft = { height: loftHeight(leg, t), flight: leg.loft };
    if (leg.fetch && t > leg.a.t && t < leg.b.t - 0.05) out.hidden = true;
  } else if (track.holder[i]! >= 0) {
    // Ayaktaki top oyuncunun koştuğu yönde, önünde gider.
    const a = track.holder[i]!;
    const b = track.holder[Math.min(frames.length - 1, i + 1)]!;
    const u = t / interval - i;
    const from = carried(frames, i, a, u, out);
    const to = b >= 0 && b !== a ? carried(frames, i, b, u, out) : from;
    const k = smooth(0, 1, u);
    out.ball = [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k];
  }
  for (const l of near(track.lunges, t)) {
    const w = 1 - smooth(0, LUNGE_SECONDS, Math.abs(t - l.t));
    if (!w) continue;
    const team = out[l.who.side];
    const j = l.who.slot * 2;
    team[j] = team[j]! + w * l.dx;
    team[j + 1] = team[j + 1]! + w * l.dy;
  }
  const grip = track.grips.find((g) => g.held && t >= g.t - 1e-6 && t < g.until);
  if (grip && leg !== grip.leg) {
    // Tutulan top eldivende kalır, kaleci kalkarken ayağının önüne iner.
    const w = 1 - smooth(grip.t + 0.35 * (grip.until - grip.t), grip.until, t);
    out.ball = [out.ball[0] + w * grip.dx, out.ball[1] + w * grip.dy];
  }
  if (track.cuts) for (const c of track.cuts) if (t > c.start && t < c.end) showCut(c, out, t);
  applySpills(track.spills, out, t, f);
  const holds = active(track.holds, clock);
  // Düdükte saha hareketlerini dondur, maç sonu sahnesini onların üstünde oynat.
  const finished = track.finale && clock > track.finale.t;
  applyEncounters(ongoing(track.encounters, t), out, t);
  if (track.weaves) applyWeaves(track.weaves, out, t);
  if (track.claims?.length) applyClaims(track.claims, out, t);
  applyShades(track.shades, out, t);
  // Önceki mücadelenin toparlanma adımı yeni faul temasını yerinden oynatmasın.
  if (!finished) applyHolds(holds, out, clock, f);
  out.t = clock;
  if (piece && !piece.corner) stageSetPiece(piece, out, t, holds, frames, interval);
  const corner = track.corners.find((c) => t > c.from - GATHER && t < c.land + 1.6);
  if (corner) stageCorner(corner, out, t, holds);
  for (const s of track.throws) if (t > s.start && t < s.end) stageThrow(s, out, t, holds);
  if (!finished && track.lanes)
    for (const l of track.lanes)
      if (t > l.start && t < l.hit + 1.65)
        applyLane(l, out, t, interpolateFrame(frames, t, interval)!);
  if (!finished) track.stage?.apply(out, t);
  if (!finished) applyReaches(track.reaches, out, t);
  if (finished) applyHolds(holds, out, clock, f);
  return out;
}

/** Duran topta ve kornerde kalecinin yerini o sahne belirler; önce ve sonra yumuşak geçilir. */
function keeperFree(track: Pick<Track, "setPieces" | "bare">, t: number) {
  let free = 1;
  for (const hit of track.bare ?? [])
    if (t > hit - 3 && t < hit + 4)
      free = Math.min(
        free,
        Math.max(1 - smooth(hit - 3, hit - 1.5, t), smooth(hit + 2, hit + 4, t)),
      );
  for (const p of track.setPieces) {
    if (p.from - 2 > t) break;
    const until = p.kick + (p.corner ? 4 : 1.4);
    if (t > until + 2) continue;
    free = Math.min(free, Math.max(1 - smooth(p.from - 2, p.from, t), smooth(until, until + 2, t)));
  }
  return free;
}

/**
 * Bekleyen oyuncu heykel gibi durmaz: topu olan onu saklayarak kıpırdanır, ötekiler ağırlık
 * değiştirip birkaç adım yer değiştirir. Kayıtta koşan oyuncuya ve topa dokunmak üzere olana
 * eklenmez. Rastgelelik yoktur: aynı an hep aynı yerdedir.
 */
function liven(
  track: Track,
  frames: PositionFrame[],
  f: PlayFrame,
  i: number,
  t: number,
  interval: number,
  piece: SetPiece | undefined,
) {
  f.home = f.home.slice();
  f.away = f.away.slice();
  const last = frames.length - 1;
  const pose = (m: number) => frames[clamp(m, 0, last)]!;
  const still = (m: number, k: number) => {
    let speed = 0;
    for (let n = -2; n <= 0; n++) {
      const [ax, ay] = spot(pose(m + n), k);
      const [bx, by] = spot(pose(m + n + 2), k);
      speed = Math.max(speed, Math.hypot(bx - ax, by - ay));
    }
    return 1 - smooth(3, 13, speed);
  };
  const u = t / interval - i;
  // Topu tutan, vuruştan hemen önce ve topu yeni aldığında yerindedir.
  const holder = track.legOf[i]! < 0 ? track.holder[i]! : -1;
  let calm = 0;
  if (holder >= 0) {
    calm = 1;
    for (let n = 1; n <= 3; n++) {
      if (
        track.legOf[Math.min(last, i + n)]! >= 0 ||
        track.holder[Math.min(last, i + n)] !== holder
      )
        calm = Math.min(calm, smooth(0, 1, (n - u) * interval));
      if (track.legOf[Math.max(0, i - n)]! >= 0 || track.holder[Math.max(0, i - n)] !== holder)
        calm = Math.min(calm, smooth(0, 1, (n - 1 + u) * interval));
    }
  }
  for (let k = 0; k < 22; k++) {
    if (piece && k === (piece.who.side === "home" ? 0 : 11) + piece.who.slot) continue;
    const team = k < 11 ? f.home : f.away;
    const j = (k % 11) * 2;
    const x = team[j]!;
    const y = team[j + 1]!;
    // Oyundan çıkanın kenardaki yer tutucusu.
    if (x <= 1 || x >= PITCH_LENGTH - 1 || y <= 4 || y >= PITCH_WIDTH - 4) continue;
    const near = k === holder ? calm : smooth(14, 40, Math.hypot(x - f.ball[0], y - f.ball[1]));
    if (!near) continue;
    const w = near * (still(i, k) * (1 - u) + still(i + 1, k) * u);
    if (w <= 0.01) continue;
    const size = k % 11 === 0 ? 4 : k === holder ? 8 : 9;
    const p = k * 2.399;
    team[j] = x + w * size * (Math.sin(t * 1.13 + p) + 0.35 * Math.sin(t * 2.1 + 3 * p));
    team[j + 1] = y + w * size * (Math.sin(t * 0.91 + 1.7 * p) + 0.35 * Math.sin(t * 1.9 + p));
  }
}

/** `t` çevresindeki sapmalar (saat sırasında; ikili arama). */
function near(list: Lunge[], t: number): Lunge[] {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid]!.t < t - LUNGE_SECONDS) lo = mid + 1;
    else hi = mid;
  }
  let end = lo;
  while (end < list.length && list[end]!.t <= t + LUNGE_SECONDS) end++;
  return lo === end ? NONE : list.slice(lo, end);
}
const NONE: Lunge[] = [];

/** `t`de sürebilecek ikili mücadeleler (başlangıç sırasında; ikili arama). */
export function ongoing(list: readonly Encounter[], t: number): Encounter[] {
  let hi = list.length;
  let lo = 0;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid]!.start < t) lo = mid + 1;
    else hi = mid;
  }
  const found: Encounter[] = [];
  for (let k = lo - 1; k >= 0 && list[k]!.start > t - 14; k--)
    if (t < Math.max(list[k]!.end, list[k]!.settle)) found.push(list[k]!);
  return found;
}
/** O an süren sahneler: başlangıç sırasındaki listede son 25 saniye. */
/** Bir oyuncunun sahnede tutulduğu en uzun süre (gol sevinci ve dönüş). */
const LONGEST_HOLD = 95;
function active(list: Hold[], t: number): Hold[] {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid]!.start < t - LONGEST_HOLD) lo = mid + 1;
    else hi = mid;
  }
  let end = lo;
  while (end < list.length && list[end]!.start < t) end++;
  return list.slice(lo, end);
}

const bypasses = new WeakMap<SetPiece, Map<string, Float32Array>>();
const BYPASS_SMOOTH = 2;
/**
 * Oyuncunun duran topa göre yönü (açı), zamana yayılmış. Kayıtta topun üstünden geçen oyuncunun
 * yönü bir anda ters döner; yumuşatılan açıyla topun çevresinden dolanır.
 */
function bypassAngle(s: SetPiece, frames: PositionFrame[], interval: number, who: Who, t: number) {
  let all = bypasses.get(s);
  if (!all) bypasses.set(s, (all = new Map()));
  const first = Math.max(0, Math.floor((s.from - 1) / interval));
  const last = Math.min(frames.length - 1, Math.ceil((s.kick + 2) / interval));
  const id = `${who.side}${who.slot}`;
  let smoothed = all.get(id);
  if (!smoothed) {
    const raw: number[] = [];
    for (let i = first; i <= last; i++) {
      const [x, y] = [frames[i]![who.side][2 * who.slot]!, frames[i]![who.side][2 * who.slot + 1]!];
      const angle = Math.atan2(y - s.y, x - s.x);
      const before = raw.at(-1) ?? angle;
      raw.push(before + Math.atan2(Math.sin(angle - before), Math.cos(angle - before)));
    }
    const reach = Math.round(BYPASS_SMOOTH / interval);
    smoothed = Float32Array.from(raw, (_, i) => {
      const part = raw.slice(Math.max(0, i - reach), i + reach + 1);
      return part.reduce((a, b) => a + b, 0) / part.length;
    });
    all.set(id, smoothed);
  }
  const at = clamp(t / interval - first, 0, smoothed.length - 1);
  const i = Math.floor(at);
  const next = smoothed[Math.min(smoothed.length - 1, i + 1)]!;
  return smoothed[i]! + (next - smoothed[i]!) * (at - i);
}

/** Duran topta vuran geriden koşar; takım arkadaşı topun üstünde durmaz, rakip 9,15 m'ye açılır. */
function stageSetPiece(
  s: SetPiece,
  f: PlayFrame,
  t: number,
  holds: readonly Hold[],
  frames: PositionFrame[],
  interval: number,
) {
  const ready =
    smooth(s.from, s.from + Math.min(2.2, (s.kick - s.from) * 0.6), t) *
    (1 - smooth(s.kick, s.kick + 0.9, t));
  if (t <= s.kick) {
    // Top yerine konduktan sonra vurana kadar kıpırdamaz.
    const k = smooth(s.from, s.from + 0.6, t);
    f.ball = [f.ball[0] + (s.x - f.ball[0]) * k, f.ball[1] + (s.y - f.ball[1]) * k];
  }
  if (ready <= 0) return;
  for (const side of SIDES) {
    const team = f[side];
    for (let slot = 0; slot * 2 + 1 < team.length; slot++) {
      const j = slot * 2;
      // Faulde yerde kalan oyuncu kalkana kadar yerinden itilmez.
      let settle = ready;
      for (const h of holds)
        if (h.side === side && h.slot === slot && t < h.end)
          settle = Math.min(
            settle,
            ready * Math.max(1 - smooth(h.start, h.start + 0.7, t), smooth(h.until, h.end, t)),
          );
      const dx = team[j]! - s.x;
      const dy = team[j + 1]! - s.y;
      const gap = Math.hypot(dx, dy);
      if (side === s.who.side && slot === s.who.slot) {
        // Gerilip bekler, son adımları hızlanarak atar. Topa varınca kayıttaki yerine döner.
        const near = 1 - smooth(10, 90, gap);
        const run = clamp((s.kick - t) / RUN_UP_SECONDS, 0, 1);
        const back = 5 + (RUN_UP - 5) * run ** 0.8;
        // Beklerken ağırlığını bir ayaktan öbürüne verir.
        const sway = 2.2 * run * Math.sin(t * 1.7 + slot);
        const across = 9 * run * (slot % 2 ? 1 : -1) + sway;
        const x = s.x - s.dirX * back - s.dirY * across;
        const y = s.y - s.dirY * back + s.dirX * across;
        team[j] = team[j]! + (x - team[j]!) * near * settle;
        team[j + 1] = team[j + 1]! + (y - team[j + 1]!) * near * settle;
        continue;
      }
      if (!slot) continue;
      const need = side === s.who.side ? MATE_GAP : RIVAL_GAP;
      if (gap >= need) continue;
      const angle = bypassAngle(s, frames, interval, { side, slot }, t);
      // Topun üstünden geçen oyuncu çembere yavaşça alınır; duran oyuncu doğrudan açılır.
      const turn = Math.atan2(dy, dx) - angle;
      const across = Math.min(1, Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))));
      const w = settle * smooth(0, need * (0.05 + 0.95 * across), need - gap);
      team[j] = clamp(mix(team[j]!, s.x + need * Math.cos(angle), w), 1, PITCH_LENGTH - 1);
      team[j + 1] = clamp(mix(team[j + 1]!, s.y + need * Math.sin(angle), w), 1, PITCH_WIDTH - 1);
    }
  }
}
