import type { ConditionSample, PositionFrame, Side, TeamInstructions } from "@kagz/shared";
import { tiredness } from "./condition";
import type { RoleBias } from "./model";
import { styledBias, type PersonalStyle } from "./play-style";
import { BALL_SPEED, PITCH_L, PITCH_W, type BallPhase, type Keyframe } from "./positions";
import { hashUnit4 } from "./rng";
import { attackX, attackY, defendX, defendY } from "./shape";
import type { TeamShape, TeamState } from "./team";
import type { EnginePlayer } from "./types";
import { zoneKey } from "./zones";

/**
 * Gerçekçi oyuncu hareketi (Faz 1). Yalnızca görsel: skoru ve olayları ETKİLEMEZ.
 *
 * Maç bittikten sonra topun izinden (`Keyframe`) yarım saniyelik adımlarla 22 oyuncunun ve topun
 * hareketi hesaplanır. Her oyuncu her adımda bir hedefe doğru koşar; ışınlanma yoktur:
 * - azami hız oyuncunun hız özelliğinden (≈5–9 m/s), ivme çeviklikten gelir; yorgunluk yavaşlatır,
 *   top ayaktayken dribling ne kadar iyiyse o kadar az yavaşlanır;
 * - topu taşıyan topla ilerler; pası alacak oyuncu pastan önce boşa koşar, top alıcının
 *   yetişebileceği yere iner; vuran oyuncu topa yetişmediyse vuruş kısa bir süre bekler;
 * - topa en yakın savunmacı (yoğun preste iki kişi) baskıya çıkar, diğerleri takım şeklinde durur
 *   (`shape.ts`, motorun kullandığı formülün aynısı); hücumcular son savunmacının gerisinde kalır;
 * - ölü topta oyuncular sıradaki duran topa dizilir (santra, korner, penaltı, serbest vuruşta
 *   9,15 m, kale vuruşu) ve top yerine taşınır; kornerden orta havadayken diziliş korunur;
 * - oyuna giren yedek kenar çizgisinden koşarak girer, kırmızı kart gören kenara yürür.
 * Top vuruşlarda belirtilen hızla uçar (geç kalırsa en fazla 1,5 katı), ayaktayken onunla gider.
 *
 * Koordinatlar içeride metre (x 0–105, y 0–68), çıktıda desimetre tamsayı.
 */

const L = PITCH_L / 10;
const W = PITCH_W / 10;
const SIDES = ["home", "away"] as const;

/** Hız ve ivme: özellik 1–20 → m/s, m/s². */
const SPEED_MIN = 5.2;
const SPEED_RANGE = 3.8;
const ACCEL_MIN = 2.5;
const ACCEL_RANGE = 3.5;
/** Top ayaktayken hız çarpanı: dribling 1 → 0,7, dribling 20 → 0,95. */
const CARRY_MIN = 0.7;
const CARRY_RANGE = 0.25;
/** Yorgunluk hızı en fazla bu oranda düşürür. */
const FATIGUE_SLOW = 0.3;
/** Hedefe yaklaşırken yavaşlama süresi (s). */
const ARRIVE = 0.5;
const INV_ARRIVE = 1 / ARRIVE;
/** Oyuncu topa bu kadar yaklaşınca top ayağına gelir (m). */
const CONTROL = 1.5;
/** Başıboş top (sahibi değişen, vuruşsuz) hızı (m/s). */
const LOOSE_SPEED = 12;
/** Yere inen top yeni sahibine bu hızla yuvarlanır (m/s). */
const ROLL_SPEED = 5;
/** Ayağa pasta top en fazla bu kadar kayar (m). */
const RECEIVE_SHIFT = 25;
/** Vuran oyuncu topa yetişene kadar vuruş en fazla bu kadar bekler (s). */
const KICK_WAIT = 1.5;
/** Top vuruş hızının en fazla bu katıyla uçar (varışa yetişmek için hızlanırken). */
const MAX_STRETCH = 1.5;
/** Ölü topta oyuncular sıradaki duran topa en fazla bu kadar önceden dizilmeye başlar (s). */
const SET_LOOKAHEAD = 30;
/** Duran topta top yerine bu hızla taşınır (m/s). */
const FETCH_SPEED = 8;
/** Duran toplarda yürüme / hafif koşu çarpanı. */
const WALK = 0.45;
const JOG = 0.75;

export interface MovementInput {
  keyframes: readonly Keyframe[];
  teams: Record<Side, TeamState>;
  insChanges: readonly { t: number; side: Side; ins: TeamInstructions }[];
  subs: readonly { t: number; side: Side; slot: number; player: EnginePlayer }[];
  /** Senaryoda formasyon değişiklikleri (paket 2); yoksa asıl diziliş. */
  shapeChanges?: readonly { t: number; side: Side; shape: TeamShape }[];
  /** Canlı taktikte oyuncu talimatı değişiklikleri (yuvaya göre, o an sahadakilerin). */
  /** Kornerde yerleşim ağırlıkları zaman çizelgesi (bkz. `MatchContext.boxWeights`). */
  boxWeights?: readonly {
    t: number;
    side: Side;
    attack: readonly number[];
    defend: readonly number[];
  }[];
  personalChanges?: readonly {
    t: number;
    side: Side;
    personal: readonly (PersonalStyle | undefined)[];
  }[];
  condition: readonly ConditionSample[];
  seedHash: number;
  end: number;
  half: number;
  dt: number;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
/** Vektör uzunluğu (`Math.hypot` yerine: `sqrt` her platformda birebir aynı yuvarlanır). */
const len = (x: number, y: number) => Math.sqrt(x * x + y * y);
const sideIndex = (s: Side) => (s === "home" ? 0 : 1);

interface Flight {
  sx: number;
  sy: number;
  ex: number;
  ey: number;
  t0: number;
  t1: number;
  /** Varışta topu alacak oyuncu (−1: kimse). */
  receiver: number;
  receiverSide: Side;
  /** Duran top için yerine taşınan top: sıradaki kayıt başlarsa hemen yerine konur. */
  fetch?: boolean;
}

export interface MovementResult {
  frames: PositionFrame[];
  /** `eventTimes` ile aynı sırada, o andaki konumlar. */
  snapshots: PositionFrame[];
}

/**
 * Hareketi hesaplar. `eventTimes` artan sırada olmalı (olay anları); her biri için iki adım
 * arasında ara değerle bir anlık görüntü döner. `recordFrames` kapalıysa (denge simülasyonu,
 * testler) adım adım hareket hesaplanmaz: anlık görüntülerde oyuncular hedef konumlarındadır.
 */
export function simulateMovement(
  input: MovementInput,
  eventTimes: readonly number[],
  recordFrames: boolean,
): MovementResult {
  const { keyframes, teams, seedHash, end, half, dt } = input;
  const N = 22;
  const px = new Float64Array(N);
  const py = new Float64Array(N);
  const vx = new Float64Array(N);
  const vy = new Float64Array(N);
  const prevX = new Float64Array(N);
  const prevY = new Float64Array(N);
  const tx = new Float64Array(N);
  const ty = new Float64Array(N);
  const speed = new Float64Array(N);
  const accel = new Float64Array(N);
  const carry = new Float64Array(N);

  const setPlayer = (idx: number, p: EnginePlayer) => {
    const a = p.attributes;
    speed[idx] = SPEED_MIN + (SPEED_RANGE * (a.physical.pace - 1)) / 19;
    accel[idx] = ACCEL_MIN + (ACCEL_RANGE * (a.physical.agility - 1)) / 19;
    carry[idx] = CARRY_MIN + (CARRY_RANGE * (a.technical.dribbling - 1)) / 19;
  };
  for (const side of SIDES) {
    teams[side].starters.forEach((p, slot) => setPlayer(sideIndex(side) * 11 + slot, p));
  }

  // Talimatlar zamanla değişir (senaryo taktikleri).
  const ins: Record<Side, TeamInstructions> = {
    home: teams.home.baseIns,
    away: teams.away.baseIns,
  };
  let insPtr = 0;
  let subPtr = 0;
  // Diziliş de zamanla değişir (senaryoda formasyon).
  const shapes: Record<Side, TeamShape> = {
    home: teams.home.baseShape,
    away: teams.away.baseShape,
  };
  const shapeChanges = input.shapeChanges ?? [];
  let shapePtr = 0;
  // Roller oyun tarzı (bek bindirmesi) ve oyuncu talimatlarıyla kayar (motorla aynı: `play-style.ts`);
  // oyuncu talimatı yalnızca o yuvada maça başlayan oyuncu oynarken geçerlidir.
  const subbed = new Uint8Array(22);
  const personal: Record<Side, readonly (PersonalStyle | undefined)[]> = {
    home: teams.home.basePersonal,
    away: teams.away.basePersonal,
  };
  const personalChanges = input.personalChanges ?? [];
  let personalPtr = 0;
  const boxTimeline = input.boxWeights ?? [];
  let boxPtr = 0;
  const box: Record<Side, { attack: readonly number[]; defend: readonly number[] } | null> = {
    home: null,
    away: null,
  };
  const styled: Record<Side, RoleBias[]> = { home: [], away: [] };
  const restyle = (side: Side) => {
    const team = teams[side];
    const shape = shapes[side];
    styled[side] = shape.bias.map((b, slot) =>
      slot === 0
        ? b
        : styledBias(
            b,
            shape.slots[slot]!,
            ins[side].fullBackRuns ?? "balanced",
            subbed[sideIndex(side) * 11 + slot] ? undefined : personal[side][slot],
            team.strength,
          ),
    );
  };
  restyle("home");
  restyle("away");

  // --- Top ---
  let bx = L / 2;
  let by = W / 2;
  let holder = -1; // 0–21
  /** Topu ayağında tutan oyuncu (−1: kimse). Top ona ulaşana dek sahibi topa koşar. */
  let controlledBy = -1;
  let possSide: Side = "home";
  let flight: Flight | null = null;
  let phase: BallPhase = "kickoff";
  let kIdx = 0;
  /** Topun beklenen konumu (sonraki vuruşun çıkış noktası tahmini için). */
  let lastPointX = bx;
  let lastPointY = by;

  const holderIdx = (side: Side, slot: number) => (slot < 0 ? -1 : sideIndex(side) * 11 + slot);

  /** Vuruşun başlangıç anı: verilmişse o, yoksa varıştan uçuş süresi kadar geriye. */
  const kickStart = (k: Keyframe, prevT: number) => {
    if (k.kickAt !== undefined) return k.kickAt;
    const d = len(k.x / 10 - lastPointX, k.y / 10 - lastPointY);
    return Math.max(prevT, k.t - d / (k.speed ?? BALL_SPEED.pass));
  };

  /** Sıradaki top kaydının başlama anı. */
  const startOf = (k: Keyframe, prevT: number) =>
    k.place ? k.t : k.speed !== undefined ? kickStart(k, prevT) : k.t;

  let prevKeyT = 0;
  /** Duran top ortası havadayken korunan diziliş ve bitiş anı. */
  let holdPhase: BallPhase = "open";
  let holdUntil = -1;
  /** Adım adım hareket mi (kareler), yoksa hızlı yol mu (oyuncular doğrudan hedefte). */
  const stepping = recordFrames;
  const processKeyframes = (now: number) => {
    while (kIdx < keyframes.length) {
      const k = keyframes[kIdx]!;
      const start = startOf(k, prevKeyT);
      if (start > now + 1e-9) break;
      let kx = k.x / 10;
      let ky = k.y / 10;
      const target = holderIdx(k.side, k.holder);
      // Önceki uçuş bu kayıttan önce bitmişse önce onu tamamla (top varış noktasında, alıcıda).
      if (flight && (flight.fetch || flight.t1 <= start + 1e-9)) {
        bx = flight.ex;
        by = flight.ey;
        if (flight.receiver >= 0) {
          holder = flight.receiver;
          controlledBy = -1;
          possSide = flight.receiverSide;
        }
        flight = null;
      }
      if (k.place) {
        const d = len(kx - bx, ky - by);
        if (stepping && d > 1) {
          // Duran top: top yerine taşınır (ışınlanmaz); vuracak oyuncu da oraya gider.
          flight = {
            sx: bx,
            sy: by,
            ex: kx,
            ey: ky,
            t0: now,
            t1: now + d / FETCH_SPEED,
            receiver: target,
            receiverSide: k.side,
            fetch: true,
          };
          holder = -1;
          controlledBy = -1;
        } else {
          bx = kx;
          by = ky;
          flight = null;
          holder = target;
          controlledBy = -1;
        }
        if (target >= 0) possSide = k.side;
      } else if (k.speed !== undefined) {
        // Vuran oyuncu topa henüz yetişmediyse vuruş biraz bekler (en fazla KICK_WAIT); top
        // vuruşsuz uçmasın. Sonraki uçuş, varış anına yetişmek için kısalır.
        if (stepping && holder >= 0 && k.phase === "open") {
          // Bekleme payı: top varışa normal hızın en fazla 1,3 katıyla yetişebilmeli.
          const slack = k.t - start - len(kx - bx, ky - by) / (1.3 * k.speed);
          if (
            now < start + Math.min(KICK_WAIT, slack) &&
            len(px[holder]! - bx, py[holder]! - by) > CONTROL
          ) {
            break;
          }
        }
        const t0 = stepping && now - start >= dt ? now : start;
        if (k.phase === "open" && target >= 0 && target !== holder) {
          // Ayağa pas: alıcı topun düşeceği yere yetişemiyorsa top, alıcının varış süresinde
          // koşabileceği en uzak noktaya iner (en fazla RECEIVE_SHIFT kadar kayar; yalnızca görsel).
          const reach = speed[target]! * fatigue[target]! * 0.85 * Math.max(0, k.t - t0);
          const gx = kx - px[target]!;
          const gy = ky - py[target]!;
          const gap = len(gx, gy);
          if (gap > reach) {
            const shift = Math.min(gap - reach, RECEIVE_SHIFT);
            kx -= (gx / gap) * shift;
            ky -= (gy / gap) * shift;
          }
        }
        const d = len(kx - bx, ky - by);
        // Top varış anına yetişir; ama normal hızın MAX_STRETCH katını geçmez (gerekirse geç varır).
        const t1 = Math.max(
          t0 + d / (MAX_STRETCH * k.speed),
          Math.min(Math.max(t0 + d / k.speed, t0 + 0.2), Math.max(k.t, t0 + 0.2)),
        );
        // Duran toptan yapılan ortada top havadayken diziliş korunur (ceza sahası dolu kalır).
        if (phase === "corner" || phase === "freeKick") {
          holdPhase = phase;
          holdUntil = t1;
        }
        flight = {
          sx: bx,
          sy: by,
          ex: kx,
          ey: ky,
          t0,
          t1,
          receiver: target,
          receiverSide: k.side,
        };
        holder = -1;
        controlledBy = -1;
      } else if (target < 0) {
        holder = -1;
        controlledBy = -1;
      } else if (target !== holder) {
        // Vuruşsuz el değiştirme (top kapma): top yeni sahibine başıboş gider.
        const d = len(px[target]! - bx, py[target]! - by);
        flight = {
          sx: bx,
          sy: by,
          ex: px[target]!,
          ey: py[target]!,
          t0: now,
          t1: now + Math.max(0.3, d / LOOSE_SPEED),
          receiver: target,
          receiverSide: k.side,
        };
        holder = -1;
        controlledBy = -1;
      }
      phase = k.phase;
      lastPointX = kx;
      lastPointY = ky;
      prevKeyT = k.t;
      kIdx++;
    }
  };

  /** Topu taşıyanın gideceği yer: sıradaki kayıt aynı oyuncunun taşımasıysa onun noktası. */
  const carryTarget = (): [number, number] | null => {
    const next = keyframes[kIdx];
    if (!next || next.place || next.speed !== undefined) return null;
    if (holderIdx(next.side, next.holder) !== holder) return null;
    return [next.x / 10, next.y / 10];
  };

  /** Sıradaki pasın alıcısı (top ayaktayken boşa koşu için; −1: yok). */
  const nextReceiver = (): number => {
    if (holder < 0) return -1;
    const next = keyframes[kIdx];
    if (!next || next.place || next.speed === undefined || next.side !== possSide) return -1;
    const r = holderIdx(next.side, next.holder);
    return r === holder ? -1 : r;
  };

  // --- Hedefler ---
  /** Yorgunluk hız çarpanı (oyuncu başına, dakikada bir güncellenir). */
  const fatigue = new Float64Array(N).fill(1);
  let fatigueMinute = -1;
  const updateFatigue = (now: number) => {
    const samples = input.condition;
    if (samples.length === 0) return;
    const m = Math.min(samples.length - 1, Math.floor(now / 60));
    if (m === fatigueMinute) return;
    fatigueMinute = m;
    for (const side of SIDES) {
      const row = samples[m]![side];
      for (let slot = 0; slot < 11; slot++) {
        fatigue[sideIndex(side) * 11 + slot] = 1 - FATIGUE_SLOW * tiredness(row[slot] ?? 100);
      }
    }
  };

  /** Canlılık gürültüsü: 3 sn'lik dönemlerin uçları önbellekte (her adımda hash yok). */
  const NOISE_PERIOD = 3;
  const noiseK = new Int32Array(N).fill(-1);
  const nx0 = new Float64Array(N);
  const nx1 = new Float64Array(N);
  const ny0 = new Float64Array(N);
  const ny1 = new Float64Array(N);
  const noiseX = new Float64Array(N);
  const noiseY = new Float64Array(N);
  const updateNoise = (now: number) => {
    const k = Math.floor(now / NOISE_PERIOD);
    const f = now / NOISE_PERIOD - k;
    const sm = f * f * (3 - 2 * f);
    for (let idx = 0; idx < N; idx++) {
      const id = (idx < 11 ? 16 : 32) + (idx % 11);
      if (noiseK[idx] !== k) {
        if (noiseK[idx] === k - 1) {
          nx0[idx] = nx1[idx]!;
          ny0[idx] = ny1[idx]!;
        } else {
          nx0[idx] = hashUnit4(seedHash, id, 1, k);
          ny0[idx] = hashUnit4(seedHash, id, 2, k);
        }
        nx1[idx] = hashUnit4(seedHash, id, 1, k + 1);
        ny1[idx] = hashUnit4(seedHash, id, 2, k + 1);
        noiseK[idx] = k;
      }
      noiseX[idx] = nx0[idx]! + (nx1[idx]! - nx0[idx]!) * sm - 0.5;
      noiseY[idx] = ny0[idx]! + (ny1[idx]! - ny0[idx]!) * sm - 0.5;
    }
  };

  /** Hedefi takıma göreli koordinattan yazar (mutlak metre, saha içinde). */
  const setTarget = (idx: number, home: boolean, rx: number, ry: number) => {
    tx[idx] = clamp(home ? rx * L : (1 - rx) * L, 0.5, L - 0.5);
    ty[idx] = clamp(home ? ry * W : (1 - ry) * W, 0.3, W - 0.3);
  };

  /** Santra dizilişi (kendi yarı sahası); `taker` orta noktada. Takıma göreli. */
  const kickoffRel = (side: Side, slot: number, taker: boolean, ps: Side): [number, number] => {
    if (taker) return [0.5, 0.5];
    if (slot === 0) return [0.04, 0.5];
    const shape = shapes[side];
    const s = shape.slots[slot]!;
    const inPos = side === ps;
    const x = inPos ? attackX(s, styled[side][slot]!, 0.5) : defendX(s, ins[side], 0.5);
    const y = inPos ? attackY(s, styled[side][slot]!, ins[side], 0.5) : defendY(s, 0.5);
    return [Math.min(x - 0.08, 0.46), y];
  };

  // Kırmızı kart anları (oyuncu başına; maç sonunda kesinleşmiş durumdadır).
  const offAt = new Float64Array(N);
  for (let idx = 0; idx < N; idx++) {
    offAt[idx] = (idx < 11 ? teams.home : teams.away).sentOffAt[idx % 11]!;
  }

  const OWN_BOX_KEY = zoneKey({ band: 0, lane: 1 });

  /** Hedeflerin kullandığı oyun durumu (ölü topta sıradaki duran topun durumu). */
  let tPhase: BallPhase = "kickoff";
  /** Ölü topta top, sıradaki duran topun yerine taşınıyor mu. */
  let fetching = false;
  let fetchX = 0;
  let fetchY = 0;

  const computeTargets = (now: number) => {
    updateNoise(now);
    // Ölü top: sıradaki kayıt duran top (korner, serbest vuruş, penaltı, kale vuruşu) ise
    // oyuncular bekleme süresinde şimdiden ona göre dizilir; top yeri ve vuracak oyuncu onun.
    let ph = now < holdUntil ? holdPhase : phase;
    let ps = possSide;
    let sbx = bx;
    let sby = by;
    let taker = -1;
    fetching = false;
    const next = keyframes[kIdx];
    if (
      stepping &&
      !flight &&
      next?.place &&
      now >= prevKeyT - 1e-9 &&
      next.t - now <= SET_LOOKAHEAD &&
      (next.phase === "kickoff") === (phase === "goal")
    ) {
      // Aynı anda art arda konan toplarda (serbest vuruştan şut) asıl yer sonuncusu.
      let j = kIdx;
      while (keyframes[j + 1]?.place && keyframes[j + 1]!.t === next.t) j++;
      const spot = keyframes[j]!;
      ph = next.phase;
      ps = spot.side;
      sbx = spot.x / 10;
      sby = spot.y / 10;
      taker = holderIdx(spot.side, spot.holder);
      fetching = true;
      fetchX = sbx;
      fetchY = sby;
    }
    tPhase = ph;
    const receiverNext = ph === "open" ? nextReceiver() : -1;
    // Ofsayt çizgisi: her takımın en geride kalan saha oyuncusu (kendi bakışından).
    let lineHome = L;
    let lineAway = 0;
    for (let slot = 1; slot < 11; slot++) {
      if (now < offAt[slot]! && px[slot]! < lineHome) lineHome = px[slot]!;
      if (now < offAt[11 + slot]! && px[11 + slot]! > lineAway) lineAway = px[11 + slot]!;
    }

    for (const side of SIDES) {
      const team = teams[side];
      const home = side === "home";
      const base = home ? 0 : 11;
      const rbx = home ? sbx / L : 1 - sbx / L;
      const rby = home ? sby / W : 1 - sby / W;
      const inPos = side === ps;
      const oppLine = home ? 1 - lineAway / L : lineHome / L;
      const tIns = ins[side];

      // Baskı: topa en yakın 1 (yoğun preste 2) saha oyuncusu.
      let press1 = -1;
      let press2 = -1;
      if (!inPos && ph === "open") {
        let d1 = Infinity;
        let d2 = Infinity;
        for (let slot = 1; slot < 11; slot++) {
          const idx = base + slot;
          if (now >= offAt[idx]!) continue;
          const dx = px[idx]! - bx;
          const dy = py[idx]! - by;
          const d = dx * dx + dy * dy;
          if (d < d1) {
            d2 = d1;
            press2 = press1;
            d1 = d;
            press1 = idx;
          } else if (d < d2) {
            d2 = d;
            press2 = idx;
          }
        }
        if (tIns.pressing < 4) press2 = -1;
      }

      for (let slot = 0; slot < 11; slot++) {
        const idx = base + slot;
        if (now >= offAt[idx]!) {
          // Kırmızı kart: orta çizgi hizasında kenara yürür.
          tx[idx] = L / 2 + (home ? -4 : 4) + slot * 0.3;
          ty[idx] = 0.3;
          continue;
        }
        if (idx === taker) {
          // Duran topu kullanacak oyuncu topun konacağı yere.
          tx[idx] = clamp(sbx, 0.5, L - 0.5);
          ty[idx] = clamp(sby, 0.3, W - 0.3);
          continue;
        }
        if (!fetching && (idx === holder || (holder < 0 && flight && idx === flight.receiver))) {
          // Topu taşıyan sıradaki noktaya, pası alacak oyuncu topun gideceği yere.
          // Top henüz ayağında değilse önce topa gider.
          const ct = idx === holder && controlledBy === holder ? carryTarget() : null;
          const [ax, ay] = ct ?? (holder < 0 && flight ? [flight.ex, flight.ey] : [bx, by]);
          tx[idx] = clamp(ax, 0.5, L - 0.5);
          ty[idx] = clamp(ay, 0.3, W - 0.3);
          continue;
        }
        if (idx === receiverNext) {
          // Pas gelmeden önce boşa koşu: topun gideceği yere.
          const next = keyframes[kIdx]!;
          tx[idx] = clamp(next.x / 10, 0.5, L - 0.5);
          ty[idx] = clamp(next.y / 10, 0.3, W - 0.3);
          continue;
        }
        if (ph === "kickoff" || ph === "goal") {
          const [rx, ry] = kickoffRel(side, slot, false, ps);
          setTarget(idx, home, rx, ry);
          continue;
        }
        if (slot === 0) {
          // Kaleci: topa göre çizgisinde kayar; penaltıda çizgide.
          const onLine = ph === "penalty" && !inPos;
          setTarget(
            idx,
            home,
            onLine ? 0.004 : clamp(0.02 + 0.07 * rbx, 0.01, 0.15),
            onLine ? 0.5 : clamp(0.5 + (rby - 0.5) * 0.35, 0.32, 0.68),
          );
          continue;
        }
        const shape = shapes[side];
        const s = shape.slots[slot]!;
        let rx: number;
        let ry: number;
        if (inPos) {
          rx = attackX(s, styled[side][slot]!, rbx);
          ry = attackY(s, styled[side][slot]!, tIns, rbx);
        } else {
          rx = defendX(s, tIns, rbx);
          ry = defendY(s, rby);
        }
        rx += 0.012 * noiseX[idx]!;
        ry += 0.02 * noiseY[idx]!;
        if (ph === "corner") {
          const known = box[side];
          const weights = known
            ? inPos
              ? known.attack
              : known.defend
            : inPos
              ? team.aerialTargets
              : team.defendWeights[OWN_BOX_KEY]!;
          const r = rankIn(weights, slot);
          if ((inPos && weights[slot]! > 0 && r < 5) || (!inPos && r < 6)) {
            rx = inPos ? 0.9 + 0.012 * (r % 2) : 0.025 + 0.02 * (r % 3);
            ry = 0.38 + 0.06 * r;
          }
        } else if (ph === "penalty") {
          // Penaltıda ceza sahasında yalnızca atan ve kaleci.
          rx = inPos ? Math.min(rx, 0.82) : Math.max(rx, 0.18);
        } else if (inPos) {
          // Ofsayt: son savunmacının gerisinde (top daha ilerideyse topun hizasına kadar).
          const line = Math.max(1 - oppLine, rbx);
          if (rx > line) rx = line;
        }
        if (idx === press1) {
          rx = rbx - 0.012;
          ry = rby;
        } else if (idx === press2) {
          rx = rbx - 0.04;
          ry = rby + (ry > rby ? 0.05 : -0.05);
        }
        setTarget(idx, home, rx, ry);
        if (ph === "freeKick" && !inPos) {
          // Serbest vuruşta rakip topa 9,15 m'den yaklaşamaz.
          const ddx = tx[idx]! - sbx;
          const ddy = ty[idx]! - sby;
          const d = len(ddx, ddy);
          if (d < 9.15) {
            if (d > 0.01) {
              tx[idx] = clamp(sbx + (ddx * 9.15) / d, 0.5, L - 0.5);
              ty[idx] = clamp(sby + (ddy * 9.15) / d, 0.3, W - 0.3);
            }
            // Saha kenarına sıkışırsa (ya da tam üstündeyse) kendi kalesi yönünde geri çekilir.
            if (len(tx[idx]! - sbx, ty[idx]! - sby) < 9) {
              tx[idx] = clamp(sbx + (home ? -9.15 : 9.15), 0.5, L - 0.5);
            }
          }
        }
      }
    }
  };

  const move = (now: number) => {
    updateFatigue(now);
    const pace = tPhase === "goal" || tPhase === "kickoff" ? WALK : tPhase === "open" ? 1 : JOG;
    for (let idx = 0; idx < N; idx++) {
      let vmax = speed[idx]! * fatigue[idx]! * (now >= offAt[idx]! ? 0.35 : pace);
      if (idx === holder) vmax *= carry[idx]!;
      const dx = tx[idx]! - px[idx]!;
      const dy = ty[idx]! - py[idx]!;
      const cvx = vx[idx]!;
      const cvy = vy[idx]!;
      const d2 = dx * dx + dy * dy;
      // Hedefinde ve duran oyuncu: hesap yok.
      if (d2 < 1e-4 && cvx === 0 && cvy === 0) continue;
      let ax = -cvx;
      let ay = -cvy;
      if (d2 >= 1e-4) {
        const dist = Math.sqrt(d2);
        const desired = (dist * INV_ARRIVE < vmax ? dist * INV_ARRIVE : vmax) / dist;
        ax += dx * desired;
        ay += dy * desired;
      }
      const amax = accel[idx]! * dt;
      const da2 = ax * ax + ay * ay;
      if (da2 > amax * amax) {
        const k = amax / Math.sqrt(da2);
        ax *= k;
        ay *= k;
      }
      let nvx = cvx + ax;
      let nvy = cvy + ay;
      const v2 = nvx * nvx + nvy * nvy;
      if (v2 > vmax * vmax) {
        const k = vmax / Math.sqrt(v2);
        nvx *= k;
        nvy *= k;
      } else if (v2 < 1e-6) {
        nvx = 0;
        nvy = 0;
      }
      vx[idx] = nvx;
      vy[idx] = nvy;
      px[idx] = px[idx]! + nvx * dt;
      py[idx] = py[idx]! + nvy * dt;
    }
  };

  /** `roll`: son çağrıdan beri geçen süre (s); 0 ise top kendiliğinden yuvarlanmaz. */
  const moveBall = (now: number, roll: number) => {
    if (flight) {
      const f =
        flight.t1 > flight.t0 ? clamp((now - flight.t0) / (flight.t1 - flight.t0), 0, 1) : 1;
      bx = flight.sx + (flight.ex - flight.sx) * f;
      by = flight.sy + (flight.ey - flight.sy) * f;
      if (f >= 1) {
        if (flight.receiver >= 0) {
          holder = flight.receiver;
          controlledBy = -1;
          possSide = flight.receiverSide;
        }
        flight = null;
      }
      return;
    }
    if (fetching && roll > 0) {
      // Ölü top duran topun yerine taşınır.
      const d = len(fetchX - bx, fetchY - by);
      const k = d > 0 ? Math.min(1, (FETCH_SPEED * roll) / d) : 1;
      bx += (fetchX - bx) * k;
      by += (fetchY - by) * k;
      return;
    }
    if (holder < 0) return;
    // Top ayakta: oyuncu topa ulaşınca top ayağındadır ve onunla, hücum yönünde biraz önde gider;
    // ulaşana dek top yeni sahibine doğru yuvarlanır (oyuncu da topa koşar).
    if (controlledBy !== holder) {
      const d = len(px[holder]! - bx, py[holder]! - by);
      if (d > CONTROL) {
        if (roll > 0 && phase === "open") {
          const k = Math.min(1, (ROLL_SPEED * roll) / d);
          bx += (px[holder]! - bx) * k;
          by += (py[holder]! - by) * k;
        }
        return;
      }
      controlledBy = holder;
    }
    const dir = holder < 11 ? 1 : -1;
    bx = clamp(px[holder]! + 0.6 * dir, 0, L);
    by = py[holder]!;
  };

  const resetToKickoff = (taker: number) => {
    for (const side of SIDES) {
      for (let slot = 0; slot < 11; slot++) {
        const idx = sideIndex(side) * 11 + slot;
        const [rx, ry] = kickoffRel(side, slot, idx === taker, possSide);
        setTarget(idx, side === "home", rx, ry);
        px[idx] = tx[idx]!;
        py[idx] = ty[idx]!;
        vx[idx] = 0;
        vy[idx] = 0;
      }
    }
  };

  const applyTimeline = (now: number) => {
    while (insPtr < input.insChanges.length && input.insChanges[insPtr]!.t <= now) {
      const ch = input.insChanges[insPtr++]!;
      ins[ch.side] = ch.ins;
      restyle(ch.side);
    }
    while (shapePtr < shapeChanges.length && shapeChanges[shapePtr]!.t <= now) {
      const ch = shapeChanges[shapePtr++]!;
      shapes[ch.side] = ch.shape;
      restyle(ch.side);
    }
    while (subPtr < input.subs.length && input.subs[subPtr]!.t <= now) {
      const s = input.subs[subPtr++]!;
      const idx = sideIndex(s.side) * 11 + s.slot;
      if (!subbed[idx]) {
        subbed[idx] = 1;
        restyle(s.side);
      }
      setPlayer(idx, s.player);
      // Yedek kenar çizgisinden (orta çizgi hizası) girer.
      px[idx] = L / 2 + (s.side === "home" ? -3 : 3);
      py[idx] = 0.5;
      vx[idx] = 0;
      vy[idx] = 0;
    }
    while (boxPtr < boxTimeline.length && boxTimeline[boxPtr]!.t <= now) {
      const b = boxTimeline[boxPtr++]!;
      box[b.side] = b;
    }
    // Yeni talimatlar o an sahadaki oyunculara aittir (aynı andaki değişikliklerden sonra).
    while (personalPtr < personalChanges.length && personalChanges[personalPtr]!.t <= now) {
      const ch = personalChanges[personalPtr++]!;
      personal[ch.side] = ch.personal;
      subbed.fill(0, sideIndex(ch.side) * 11, sideIndex(ch.side) * 11 + 11);
      restyle(ch.side);
    }
  };

  const coords = (fx: Float64Array, fy: Float64Array, base: number): number[] => {
    const out = new Array<number>(22);
    for (let slot = 0; slot < 11; slot++) {
      const x = fx[base + slot]!;
      const y = fy[base + slot]!;
      out[2 * slot] = Math.round((x < 0 ? 0 : x > L ? L : x) * 10);
      out[2 * slot + 1] = Math.round((y < 0 ? 0 : y > W ? W : y) * 10);
    }
    return out;
  };

  const snapshot = (
    t: number,
    fx: Float64Array,
    fy: Float64Array,
    ballX: number,
    ballY: number,
  ): PositionFrame => ({
    t: Math.round(t * 10) / 10,
    ball: [Math.round(clamp(ballX, 0, L) * 10), Math.round(clamp(ballY, 0, W) * 10)],
    home: coords(fx, fy, 0),
    away: coords(fx, fy, 11),
  });

  // --- Adım adım ---
  const frames: PositionFrame[] = [];
  const snapshots: PositionFrame[] = [];
  let eIdx = 0;
  const ix = new Float64Array(N);
  const iy = new Float64Array(N);
  let prevBX = bx;
  let prevBY = by;
  let prevT = 0;

  processKeyframes(0);
  resetToKickoff(holder);
  moveBall(0, 0);
  let halfDone = false;

  if (!recordFrames) {
    // Hızlı yol (denge simülasyonu, testler): adım adım hareket yok; her olay anında oyuncular
    // doğrudan hedef konumlarında (takım şekli, baskı, duran top dizilişi), top izinde.
    let last = 0;
    for (; eIdx < eventTimes.length; eIdx++) {
      const te = eventTimes[eIdx]!;
      const now = Math.min(end, Math.max(last, te));
      last = now;
      applyTimeline(now);
      processKeyframes(now);
      if (!halfDone && now >= half) {
        halfDone = true;
        resetToKickoff(holder);
      }
      computeTargets(now);
      px.set(tx);
      py.set(ty);
      moveBall(now, 0);
      snapshots.push(snapshot(te, px, py, bx, by));
    }
    return { frames, snapshots };
  }

  const steps = Math.floor(end / dt);

  for (let i = 0; i <= steps; i++) {
    const now = i * dt;
    if (i > 0) {
      prevX.set(px);
      prevY.set(py);
      prevBX = bx;
      prevBY = by;
      applyTimeline(now);
      processKeyframes(now);
      if (!halfDone && now >= half) {
        halfDone = true;
        resetToKickoff(holder);
      }
      computeTargets(now);
      move(now);
      moveBall(now, dt);
    } else {
      prevX.set(px);
      prevY.set(py);
      prevBX = bx;
      prevBY = by;
    }
    // Olay anlık görüntüleri: önceki adım ile bu adım arasında ara değer.
    while (eIdx < eventTimes.length && eventTimes[eIdx]! <= now + 1e-9) {
      const te = eventTimes[eIdx]!;
      const f = now > prevT ? clamp((te - prevT) / (now - prevT), 0, 1) : 1;
      for (let k = 0; k < N; k++) {
        ix[k] = prevX[k]! + (px[k]! - prevX[k]!) * f;
        iy[k] = prevY[k]! + (py[k]! - prevY[k]!) * f;
      }
      snapshots.push(snapshot(te, ix, iy, prevBX + (bx - prevBX) * f, prevBY + (by - prevBY) * f));
      eIdx++;
    }
    if (recordFrames) frames.push(snapshot(now, px, py, bx, by));
    prevT = now;
  }
  // Maç sonundan sonraki olaylar (yuvarlama) son konumu alır.
  while (eIdx < eventTimes.length) {
    snapshots.push(snapshot(eventTimes[eIdx]!, px, py, bx, by));
    eIdx++;
  }
  return { frames, snapshots };
}

/** `weights` içinde `slot`un büyükten küçüğe sırası (0 = en büyük); kaleci (0) hariç. */
function rankIn(weights: readonly number[], slot: number): number {
  const w = weights[slot]!;
  let rank = 0;
  for (let i = 1; i < weights.length; i++) {
    if (i === slot) continue;
    if (weights[i]! > w || (weights[i]! === w && i < slot)) rank++;
  }
  return rank;
}
