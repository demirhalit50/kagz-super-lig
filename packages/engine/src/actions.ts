import { repeatLink } from "./pass-context";
import { openPlayReceiver } from "./pass-options";
import type { Side, Woodwork } from "@kagz/shared";
import {
  actionDuration,
  advance,
  attacking,
  clockSeconds,
  defending,
  emit,
  emitIds,
  eventMinute,
  kickTo,
  keyframe,
  owe,
  refreshMarking,
  scenarioSeconds,
  settle,
  successOdds,
  other,
  type MatchContext,
  type ShotSpot,
} from "./context";
import { moraleAfterGoal, tiredness } from "./condition";
import { noteChoice } from "./decision-log";
import { goalDifficulty } from "./difficulty";
import {
  aerialEffect,
  blockDepth,
  counterChance,
  effectivePressing,
  footraceChance,
  footraceEffect,
  lineEffect,
  longBallLineEffect,
  pressFreshness,
  stretchEffect,
  tempoBlockEffect,
  tempoBreakChance,
  widthEffect,
} from "./counters";
import {
  clearFactor,
  counterIntent,
  counterLength,
  intentCounter,
  outletGap,
  settledOdds,
} from "./identity";
import { ACTIONS, MODEL } from "./model";
import { numbersOdds } from "./numbers";
import {
  aerialSkill,
  applyOdds,
  clamp,
  cornerSuccess,
  crossDelivery,
  crossSuccess,
  dribbleSuccess,
  foulChance,
  keeperClaim,
  keeperErrorChance,
  keeperSweep,
  longThrowSkill,
  ownGoalChance,
  actionWeights,
  longBallBehindChance,
  longBallSuccess,
  passDirection,
  passSuccess,
  shotOutcome,
  shotXg,
  attackSupport,
  compactness,
  dribbleSkill,
  receiveSkill,
  touchLoss,
  type ChanceQuality,
  type ShotKind,
  aerialShotKind,
  publicShotKind,
  scale,
} from "./modifiers";
import {
  aggressionCard,
  aggressionFoul,
  aggressionIntimidate,
  aggressionWin,
  carefulBooked,
  buildUpLongBall,
  buildUpOdds,
  buildUpSecondBall,
  manBeatenChance,
  buildUpLongOdds,
  buildUpLongTarget,
  crossOdds,
  finalThirdForward,
  finalThirdIntoBox,
  finalThirdWeights,
  manMarkingOdds,
  onLossCounter,
  onLossCover,
  onLossOdds,
  openness,
  pressBrokenChance,
  sideOdds,
  sideWeight,
  throughChance,
  throughOdds,
  tightGap,
  tightSuccess,
  transitionCounter,
  transitionForward,
  transitionPassOdds,
  trapBeatenChance,
  trapCatchChance,
  trapQuality,
  workChance,
  workOdds,
} from "./options";
import {
  aerialCornerOdds,
  cornerHeaderXg,
  freeKickPlan,
  groundCornerChance,
  leaveCounterChance,
  longThrowChance,
  longThrowOdds,
  takerOdds,
} from "./set-pieces";
import {
  bylineCutback,
  buildTechniqueEdge,
  bylineDribble,
  crossDefenseOdds,
  crossDefenseOpenPlay,
  crossDefenseWeight,
  crossTypeOdds,
  crossWeight,
  defensiveWidth,
  doubleSuccess,
  dribbleLossCounter,
  dribbleStyleOdds,
  dribbleStylePass,
  dribbleWeight,
  earlyShotXg,
  exposeOdds,
  fastKeeperChance,
  forceLaneWeight,
  forceOdds,
  freeRolePassOdds,
  fullBackCounter,
  fullBackOdds,
  hardCard,
  hardFoul,
  hardInjury,
  hardTackleOdds,
  keeperHold,
  keeperPassOdds,
  narrowOdds,
  passMoreCreate,
  passMorePassOdds,
  patientChance,
  patientOdds,
  pressOnOdds,
  shotWeight,
  targetLongWeight,
  targetOdds,
  targetPickWeight,
  targetShare,
  wasteCard,
  wasteForward,
  wasteSeconds,
  wasteShot,
  wasting,
} from "./play-style";
import {
  BALL_SPEED,
  blockOutPoint,
  cornerPoint,
  GOAL_NET_DEPTH,
  goalKickSpot,
  missOutPoint,
  OUT_TOUCH,
  woodworkPoint,
  PITCH_L,
  PITCH_W,
  toAbs,
  touchlinePoint,
  type BallPhase,
  type Keyframe,
} from "./positions";
import {
  haste,
  highPressWin,
  highRegainChance,
  pressBeatenChance,
  pressEscape,
  pressureChoice,
  pressureLevel,
  pressureShot,
  standOffChoice,
  standOffEntry,
  type PressureLevel,
} from "./pressure";
import { pickAction } from "./selector";
import { noteTactic } from "./tactic-log";
import {
  activeScenario,
  averageCondition,
  bestBenchFor,
  concedingRelief,
  fatigueBenchFor,
  longThrower,
  attackSpot,
  defendSpot,
  nearestOutfield,
  personalAt,
  pickAerialTarget,
  pickDefender,
  pickInterceptor,
  pickReceiver,
  pickSlot,
  refreshTeam,
  relayout,
  sendOff,
  setInstructions,
  setPieceTaker,
  setShape,
  substitute,
  targetMarkerAerial,
  targetSlot,
  teamFullBackRuns,
  type TeamState,
} from "./team";
import {
  airGeometry,
  boxSpot,
  geometryFactor,
  inBox,
  isWide,
  mirrorZone,
  PENALTY_SPOT,
  rangeSpot,
  runMetres,
  spotGeometry,
  zoneCenter,
  zoneKey,
  zoneNearest,
  zonePoint,
  type Band,
  type Lane,
  type SpotArea,
  type Zone,
} from "./zones";

/**
 * Aksiyonlar: seçilen olayın sonucunu belirler, olayları ve topun konumunu kaydeder.
 *
 * Top el değiştirmesi ("kayıp") üç yoldan olur: pas/uzun top/ortanın araya girilmesi
 * (`interception`), çalımın kesilmesi ve pası alan oyuncunun baskı altında topu kaybetmesi
 * (`tackle`). Kaybedilen ikili mücadele faulle de bitebilir (ceza sahası içinde hariç). Kaçan pas
 * ve uzun top yan çizgiden de çıkabilir (taç rakibin); top kapmada seken ya da savunmanın taca
 * uzaklaştırdığı topta taç topa sahip takımda kalır (GAME_DESIGN › Taç).
 */

/** Ortanın havada kaldığı süre (sn). */
const CROSS_FLIGHT = 2;

const BOX: Zone = { band: 4, lane: 1 };
const OWN_BOX: Zone = { band: 0, lane: 1 };

/**
 * Topun ayağa geldiği yer (`footSpot`; yalnızca görsel, takıma göreli): çalımla taşınan topun ileri
 * gittiği yol ve noktanın küçük sapması (boyda ve ende).
 */
const FOOT_SPOT = { stride: 0.1, jitterX: 0.03, jitterY: 0.04 } as const;

/** Topu yeni takıma verir. `zone` yeni takımın bakışındandır. */
function turnover(
  c: MatchContext,
  newHolder: number,
  zone: Zone,
  view: {
    phase?: BallPhase;
    place?: boolean;
    dead?: boolean;
    dribbleLoss?: boolean;
    /** Taç: oyun durdu, kontra ve "top kazanınca" talimatı yok. */
    restart?: boolean;
    /** Topun konacağı nokta (verilmezse bölgede görsel bir nokta). */
    point?: [number, number];
    /** Geçmişe tarihli kayıt anı (yalnızca görsel; aut). */
    at?: number;
    /** Bloklanan şut (yalnızca görsel; bkz. `Keyframe.block`). */
    block?: Keyframe["block"];
  } = {},
): void {
  c.pos = other(c.pos);
  c.holder = newHolder;
  c.zone = zone;
  c.quality = 0;
  c.onCounter = false;
  c.counter = 0;
  c.possessionDribbles = 0;
  // "Top kazanınca" talimatı sonraki birkaç aksiyonda geçerlidir.
  c.regainWindow = view.restart ? 0 : MODEL.options.transitionWindow;
  // "Top kaybedince" talimatı yalnızca açık oyunda (duran top ve kaleci topu hariç) geçerlidir.
  c.lossWindow = view.dead ? 0 : MODEL.options.lossWindow;
  c.beatenWindow = 0;
  // Kendi yarısında top kazanan takım kontraya çıkabilir (taktiklerin birbirini kesmesi).
  if (zone.band <= 2 && !view.restart) {
    const A = attacking(c);
    const D = defending(c);
    let chance = matchup(c, (s) =>
      counterChance(
        {
          regain: A.ins,
          lost: D.ins,
          forwardPace: A.attackPace[zoneKey(BOX)]!,
          defencePace: D.defPace[zoneKey(OWN_BOX)]!,
          lostWorkRate: D.workRate,
        },
        s,
      ),
    );
    // Hemen ileri kontrayı çoğaltır, topu tutmak azaltır.
    const transition = transitionCounter(A.opt.transition, c.cfg.tacticStrength);
    if (transition !== 1) chance = applyOdds(chance, transition);
    // Topu kaybeden takım yerine dönüyorsa kontra bulmak zorlaşır.
    const cover = view.dead ? 1 : onLossCounter(D.opt.onLoss, c.cfg.tacticStrength);
    if (cover !== 1) chance = applyOdds(chance, cover);
    // Açık oyunda: bindiren bekler arkada boşluk bırakır, serbest çalımda kaybedilen top kontraya döner.
    if (!view.dead) {
      const exposed =
        fullBackCounter(teamFullBackRuns(D), c.cfg.tacticStrength) *
        (view.dribbleLoss ? dribbleLossCounter(D.ps.dribbling, c.cfg.tacticStrength) : 1);
      if (exposed !== 1) chance = applyOdds(chance, exposed);
    }
    // Geride bekleyip çıkmaya hazır takım (kontra kimliği) daha sık ve daha uzun kontra oynar.
    const intent = counterIntent(A.ins);
    if (intent > 0) chance = applyOdds(chance, intentCounter(intent, strength(c)));
    if (c.rng.chance(chance)) c.counter = counterLength(intent);
  } else if (zone.band >= 3 && !view.restart && !view.dead) {
    // Önde kapan pres: rakip yerleşmeden kaleye. Yalnızca yoğun preste rastgele sayı tüketir.
    const A = attacking(c);
    const fast = highRegainChance(A.ins.pressing, freshness(A), strength(c));
    if (fast > 0 && c.rng.chance(fast)) c.counter = MODEL.counters.counterActions;
  }
  // Rakip ceza sahasında kazanılan top (kesilen kaleci pası, savunmacıdan kapılan top): yeri
  // sıradaki kararı belirler; topu kazanan oraya taşır.
  // Başka bölgede top, onu kazanan oyuncunun savunmada durduğu yere en yakın noktada kazanılır.
  const stood = (): [number, number] => {
    const [bx, by] = ballSpot(c) ?? zoneCenter(zone);
    return defendSpot(attacking(c), newHolder, bx, by);
  };
  const point = (): [number, number] => {
    if (inBox(zone)) return boxArrival(c, view.point ? relative(c, view.point) : stood());
    const near = view.point ? relative(c, view.point) : stood();
    return rangeArrival(c, near) ?? view.point ?? footSpot(c, near);
  };
  c.spot = null;
  keyframe(c, view.place ? view.point : point(), view);
}

/** Taktik gücü (EngineConfig.tacticStrength): talimatların ve seçeneklerin etkisi. */
const strength = (c: MatchContext) => c.cfg.tacticStrength;

/**
 * Taktiklerin birbirini kesmesi tablosundaki bir etki (`counters.ts`), analistin karşı taktik
 * etkisiyle (GAME_DESIGN › Analist › Maça küçük etki). Etki büyüdükçe hangi takımın işine
 * yarıyorsa o takımın `counterBoost`'u uygulanır: karşı taktiği tutan takımın kazancı hücumda da
 * savunmada da büyür, bedeli büyümez; rakibin talimatları (markaj, sertlik, ofsayt tuzağı...)
 * bundan etkilenmez. `effect` taktik gücüne göre değeri verir; yüksek değer topa sahip takımın
 * lehinedir (`attackWantsHigh` false ise düşük değer). Rastgele sayı tüketmez; iki takımda da
 * bonus yoksa düz taktik gücüyle aynıdır.
 */
function matchup(c: MatchContext, effect: (s: number) => number, attackWantsHigh = true): number {
  const s = c.cfg.tacticStrength;
  const base = effect(s);
  const attack = attacking(c).counterBoost;
  const defence = defending(c).counterBoost;
  if (attack === 1 && defence === 1) return base;
  const larger = Math.max(attack, defence);
  const probe = effect(s * larger);
  if (probe === base) return base;
  const boost = probe > base === attackWantsHigh ? attack : defence;
  if (boost === 1) return base;
  return boost === larger ? probe : effect(s * boost);
}

/** Savunan takımın etkin savunma genişliği (genişlik talimatı ve paket 3 savunma genişliği). */
const defWidth = (c: MatchContext) => {
  const D = defending(c);
  return defensiveWidth(D.ins, D.ps.defensiveWidth, strength(c));
};

/** Topa sahip takımın gözünden skor farkı. */
const lead = (c: MatchContext) => c.score[c.pos] - c.score[other(c.pos)];

/** Rakibin topa sahip oyuncuya verdiği görevler (paket 3: sert gir, pres yap); `pass`: pas mı. */
function orderOdds(c: MatchContext, pass: boolean): number {
  const A = attacking(c);
  const a = A.attrs[c.holder]!;
  return (
    (!pass && A.hardOn[c.holder] ? hardTackleOdds(a.mental.composure, strength(c)) : 1) *
    (A.pressedOn[c.holder] ? pressOnOdds(a.physical.stamina, strength(c)) : 1)
  );
}

/** Savunan takımın topa sahip oyuncuya uyguladığı etkin pres. */
function pressingOn(c: MatchContext): number {
  const A = attacking(c);
  const D = defending(c);
  const condition = averageCondition(D);
  return matchup(
    c,
    (s) =>
      effectivePressing(
        D.ins.pressing,
        A.attrs[c.holder]!,
        A.ins,
        condition,
        s,
        D.workRate,
        c.zone.band,
      ),
    false,
  );
}

/** Kontra atakta pas ve uzun topun başarı çarpanı (yerine dönen takıma karşı daha düşük). */
const counterOdds = (c: MatchContext) =>
  c.onCounter
    ? MODEL.counters.counterSuccess * onLossCover(defending(c).opt.onLoss, strength(c))
    : 1;

/** Kontracı ve defansif takım kontra dışında oturmuş savunmaya az adamla gider (`identity.ts`). */
const settled = (c: MatchContext, band: number): number =>
  c.onCounter ? 1 : settledOdds(band, attacking(c).ins, strength(c));

/**
 * Ayrıntılı talimatların topla yapılan aksiyona etkisi (hücum eden lehine oran çarpanı): hücum
 * yönü seçildiyse o koridorda savunma hazırdır; yakın markajdaki oyuncu zorlanır. Varsayılanlarda 1.
 */
function optionOdds(c: MatchContext, to: Zone): number {
  const A = attacking(c);
  const D = defending(c);
  const there = zoneKey(mirrorZone(to));
  return (
    sideOdds(A.opt.attackSide, to.band, to.lane, D.defPositioning[there]!, strength(c)) *
    (c.holder === A.markedSlot ? tightSuccess(strength(c)) : 1) *
    // Rakibin yakın markaj görevlisinin bıraktığı boşluk.
    tightGap(D.gaps[there]!, strength(c)) *
    // Paket 3: çift markaj, savunmadan çekilen oyuncunun boşluğu, bek bindirmesi, pres yönü.
    (c.holder === A.doubleMarkedSlot ? doubleSuccess(strength(c)) : 1) *
    exposeOdds(D.exposure[there]!, strength(c)) *
    fullBackOdds(teamFullBackRuns(A), to.band, to.lane, defWidth(c), strength(c)) *
    forceOdds(
      D.ps.pressDirection,
      to.band,
      to.lane,
      D.ps.pressDirection === "balanced"
        ? 0
        : buildTechniqueEdge(A.attackTechnique, D.attackTechnique, to.band, to.lane),
      strength(c),
    )
  );
}

/**
 * Kendi yarısından çıkışta "top kazanınca" ve "oyun kurulumu" talimatlarının pas / uzun top
 * başarısına etkisi (rakibin etkin presine göre). Varsayılanlarda 1.
 */
function buildOdds(c: MatchContext, from: Band, pressing: number): number {
  const A = attacking(c);
  const D = defending(c);
  return (
    transitionPassOdds(
      c.inTransition ? A.opt.transition : "balanced",
      from,
      pressing,
      strength(c),
      openness(D.ins.defensiveLine, D.ins.mentality),
    ) * buildUpOdds(A.opt.buildUp, from, pressing, strength(c))
  );
}

/**
 * "Top kaybedince" talimatının (topu az önce kaybeden, şimdi savunan takımın) topla yapılan
 * aksiyona etkisi: hemen basan takım baskı kurar (`skill`: baskı altındaki oyuncunun tekniği),
 * yerine dönen takım rakibi kendi yarısında rahat bırakır. Pencere dışında ve varsayılanda 1.
 */
function lossOdds(c: MatchContext, skill: number, forward: boolean): number {
  if (!c.afterLoss) return 1;
  return onLossOdds(defending(c).opt.onLoss, { skill, forward }, strength(c));
}

/**
 * Pres kırıldı: hemen basan takıma karşı pencere içinde ileri oynayan (pas ya da çalım) takım
 * boş alana çıkar; atak kontraya döner. Yalnızca rakip hemen basıyorsa rastgele sayı tüketir.
 */
function breakPress(c: MatchContext): void {
  if (!c.afterLoss || c.zone.band > 3) return;
  const broken = pressBrokenChance(defending(c).opt.onLoss, strength(c));
  if (broken > 0 && c.rng.chance(broken)) {
    c.counter = Math.max(c.counter, MODEL.counters.counterActions);
  }
}

/**
 * Presi kıran tempo (GAME_DESIGN › Tempo): yüksek tempolu takım yoğun pres yapan rakibe karşı kendi
 * yarısından ya da orta sahadan ileri oynayınca, önde yakalanan rakibe karşı atak kontraya
 * dönebilir. Yalnızca tempo ve pres dengenin üstündeyse rastgele sayı tüketir.
 */
function tempoBreak(c: MatchContext): void {
  if (c.zone.band > 2 || c.counter > 0) return;
  const D = defending(c);
  const chance = tempoBreakChance(
    attacking(c).ins.tempo - 3,
    (D.ins.pressing - 3) * pressFreshness(averageCondition(D)),
    strength(c),
  );
  if (chance > 0 && c.rng.chance(chance)) c.counter = MODEL.counters.counterActions;
}

/** Takımın pres tazeliği (0–1): yorulan takımın presi zayıflar. */
const freshness = (T: TeamState): number => pressFreshness(averageCondition(T));

/**
 * Pres geçildi mi (`pressure.ts`): yoğun pres yapan takım kendi yarı sahasına dönemeden ileri pasla
 * ya da çalımla geçilince birkaç aksiyon arkası boş kalır. Yalnızca yoğun preste rastgele sayı
 * tüketir. `t`: geçildiği an; basan oyuncu ekranda o andan sonra geride kalır.
 */
function beatPress(c: MatchContext, by: "pass" | "dribble", player: number, t: number): void {
  const D = defending(c);
  const chance = pressBeatenChance(
    D.ins.pressing,
    by,
    pressEscape(attacking(c).attrs[player]!, by),
    freshness(D),
    strength(c),
  );
  if (chance <= 0 || !c.rng.chance(chance)) return;
  c.beatenWindow = MODEL.pressure.beatenActions;
  if (by === "pass") c.beaten.push({ t, side: other(c.pos) });
}

/** Kırılan presin boşluğunda ceza sahasına giren daha net pozisyon bulur. */
function beatenQuality(c: MatchContext): void {
  if (c.beatenWindow <= 0 || c.quality === 2 || !inBox(c.zone)) return;
  if (c.rng.chance(MODEL.pressure.beatenQuality)) c.quality = (c.quality + 1) as ChanceQuality;
}

/**
 * Ofsayt tuzağı (savunan takımın talimatı): arkaya atılan topta forvet ofsayta düşebilir; tuzak
 * tutmazsa savunmanın arkasında tek başına kalabilir. Dönüş: `"offside"`, `"through"` ya da null.
 * Yalnızca tuzak açıkken rastgele sayı tüketir.
 */
function offsideTrap(c: MatchContext): "offside" | "through" | null {
  const D = defending(c);
  if (!D.opt.offsideTrap || strength(c) <= 0) return null;
  const quality = trapQuality(
    D.defPositioning[zoneKey(OWN_BOX)]!,
    D.ins.defensiveLine,
    strength(c),
  );
  if (c.rng.chance(trapCatchChance(quality))) return "offside";
  return c.rng.chance(trapBeatenChance(quality)) ? "through" : null;
}

/**
 * Tutmayan arkaya top ofsayt mı (GAME_DESIGN › Ofsayt): savunma hattı yükseldikçe artar. Tuzaktan
 * bağımsızdır; hücumun gol şansını değiştirmez (zaten kaybedilen toplardan seçilir).
 */
function caughtOffside(c: MatchContext, type: "pass" | "longBall"): boolean {
  const line = defending(c).ins.defensiveLine - 3;
  return c.rng.chance(MODEL.offside[type] * (1 + MODEL.offside.line * line * strength(c)));
}

/**
 * Ofsayt: atak biter, savunan takım topu serbest vuruşla kullanır. `offside` olayı topa koşan
 * (ofsayta düşen) oyuncuyu taşır.
 */
function offside(c: MatchContext, to: Zone, type: "pass" | "longBall", duration: number): void {
  const A = attacking(c);
  const D = defending(c);
  const from = c.zone;
  emit(c, type, c.pos, c.holder);
  advance(c, duration);
  c.zone = to;
  c.stats.offsides[c.pos]++;
  emit(c, "offside", c.pos, pickReceiver(A, to, c.rng, c.holder));
  const taker = pickInterceptor(D, mirrorZone(to), c.rng, mirrorZone(from));
  turnover(c, taker, mirrorZone(to), { phase: "freeKick", place: true, dead: true });
  // Duran toptan kontra çıkmaz.
  c.counter = 0;
  // Faulde olduğu gibi `freeKick` olayı vuruş anındadır: oyuncular bu sürede yerini alır.
  advance(c, c.rng.range(...MODEL.duration.foul));
  settle(c);
  emit(c, "freeKick", c.pos, c.holder);
  wasteTime(c);
  c.deadBall = true;
}

/** Yüksek hattın arkasına sarkan forvet hız yarışını kazanırsa kaleciyle karşı karşıya kalır. */
function behindLineQuality(c: MatchContext, receiver: number, base: ChanceQuality): ChanceQuality {
  const D = defending(c);
  const p = matchup(c, (s) =>
    footraceChance(
      attacking(c).attrs[receiver]!.physical.pace,
      D.defPace[zoneKey(OWN_BOX)]!,
      D.ins.defensiveLine,
      s,
    ),
  );
  return c.rng.chance(p) ? 2 : base;
}

/** Autta kaleci topu vuruştan en çok bu kadar önce yerine koyar (sn; yalnızca görsel). */
const GOAL_KICK_WAIT = 3;

/**
 * Aut atışı: top kalecinin kale alanına konduğu an (auttan sonraki ölü top süresinin içinde,
 * vuruştan en çok `GOAL_KICK_WAIT` sn önce) ve topun yeri. `outAt`: topun çizgiden çıktığı an.
 */
interface GoalKick {
  outAt: number;
  /** Topun çıktığı yer, şutu çekenin bakışıyla (takıma göreli y). */
  outFy: number;
}

/**
 * Kaleci topu alır (aut, kurtarış): savunan takımın kalecisi, kendi ceza sahasında. Kaleci
 * dağıtımı (paket 3): hızlı çıkaran takım öne çıkmış rakibe kontra bulur, yavaşlatan topu bekletir.
 *
 * Autta kaleci topu kale alanına koyar ve `goalKick` olayı yazılır; top vuruştan birkaç saniye
 * önce yerinde bekler. Bekleyiş zaten geçen ölü top süresinin içindedir: maç saati, top sahipliği
 * ve rastgele sayılar autsuz hâliyle aynıdır (sonuç ve istatistikler değişmez).
 */
function keeperBall(c: MatchContext, goalKick: GoalKick | null = null): void {
  const placeAt = goalKick ? c.t - Math.min(GOAL_KICK_WAIT, (c.t - goalKick.outAt) / 2) : c.t;
  turnover(
    c,
    0,
    OWN_BOX,
    goalKick
      ? {
          phase: "goalKick",
          place: true,
          dead: true,
          point: goalKickSpot(other(c.pos), goalKick.outFy),
          at: placeAt,
        }
      : { dead: true },
  );
  // Aut (sözleşme › `goalKick`): ardından kalecinin `pass` / `longBall` olayı gelir. Devre ya da
  // maç bittiyse aut kullanılmaz.
  if (goalKick && c.t < c.limit) emit(c, "goalKick", c.pos, 0, { at: placeAt });
  const A = attacking(c);
  const D = defending(c);
  if (!goalKick) {
    const fast = fastKeeperChance(
      A.ps.keeperDistribution,
      D.ins.defensiveLine,
      D.ins.mentality,
      strength(c),
    );
    if (fast > 0 && c.rng.chance(fast)) {
      c.counter = Math.max(c.counter, MODEL.counters.counterActions);
    }
  }
  const hold = keeperHold(A.ps.keeperDistribution, strength(c));
  if (hold > 0) {
    advance(c, hold);
    c.counter = 0;
  }
  wasteTime(c);
}

/**
 * Zaman geçir (paket 3, yalnızca öndeyken): ölü topta süre geçer; topu bekleten oyuncu sarı kart
 * görebilir (kartı olan oyuncu ikinci kez görmez: dikkatlidir).
 */
function wasteTime(c: MatchContext): void {
  const A = attacking(c);
  if (!wasting(A.ps, lead(c))) return;
  const seconds = wasteSeconds(strength(c));
  if (seconds > 0) advance(c, seconds);
  const card = wasteCard(strength(c));
  if (card > 0 && !A.booked[c.holder] && c.rng.chance(card)) caution(c, A, c.holder);
}

/** Topun kale ağzında yana sapması (şut noktasına göre; görsel). */
const netOffset = (c: MatchContext) => {
  const y = c.lastShot ? (c.lastShot.y - 0.5) * 0.3 : 0;
  return y < -0.04 ? -0.04 : y > 0.04 ? 0.04 : y;
};

/**
 * Pasın gideceği koridor: genişlik talimatı kanatları, mevcut koridor süreklilik kazanır. Kısa pas
 * (`short`) kanattan öbür kanada geçmez (yalnızca komşu koridor): sahanın öbür ucuna 60 m'lik
 * "kısa pas" kısa pas isabetiyle tutuyordu. Kanat değiştirme uzun topla olur.
 */
function pickLane(c: MatchContext, current: Lane, short = false): Lane {
  const A = attacking(c);
  const wide = 1 + 0.2 * (A.ins.width - 3);
  // Hücum yönü talimatı seçilen koridoru öne çıkarır.
  const w = [
    wide * sideWeight(A.opt.attackSide, 0),
    1.2 * sideWeight(A.opt.attackSide, 1),
    wide * sideWeight(A.opt.attackSide, 2),
  ];
  w[current] = w[current]! * 1.6;
  // Pres yönü (paket 3): savunan takım rakibi kendi yarısında bir koridora zorlar.
  const press = defending(c).ps.pressDirection;
  if (press !== "balanced" && c.zone.band <= 2) {
    for (const lane of [0, 1, 2] as const)
      w[lane] = w[lane]! * forceLaneWeight(press, lane, strength(c));
  }
  if (short && isWide(current)) {
    // Uzak kanat listeden çıkar (ağırlığı 0 yapmak kayan nokta yuvarlamasında son öğeye düşebilir).
    const near: readonly Lane[] = current === 0 ? [0, 1] : [1, 2];
    return c.rng.weighted(near, [w[near[0]!]!, w[near[1]!]!]);
  }
  return c.rng.weighted([0, 1, 2] as const, w);
}

export function kickoff(c: MatchContext, side: Side): void {
  c.pos = side;
  c.counter = 0;
  c.onCounter = false;
  c.lossWindow = 0;
  c.beatenWindow = 0;
  c.possessionDribbles = 0;
  c.deadBall = false;
  c.zone = { band: 2, lane: 1 };
  c.quality = 0;
  c.holder = pickReceiver(attacking(c), c.zone, c.rng);
  keyframe(c, [PITCH_L / 2, PITCH_W / 2], { phase: "kickoff", place: true });
  emit(c, "kickoff", side, c.holder);
  advance(c, 2);
}

/** Maçın bir adımı: topa sahip oyuncu için bir aksiyon seçilir ve oynanır. */
export function step(c: MatchContext): void {
  const deadBall = c.deadBall;
  c.deadBall = false;
  c.onCounter = c.counter > 0;
  if (c.onCounter) c.counter--;
  c.inTransition = c.regainWindow > 0;
  if (c.inTransition) c.regainWindow--;
  c.afterLoss = c.lossWindow > 0;
  if (c.afterLoss) c.lossWindow--;
  c.pressBeaten = c.beatenWindow > 0;
  if (c.pressBeaten) c.beatenWindow--;
  const A = attacking(c);
  const D = defending(c);
  const s = strength(c);
  const finalThird = finalThirdWeights(A.opt.finalThird, c.zone.band, inBox(c.zone));
  const weights = actionWeights({
    zone: c.zone,
    quality: c.quality,
    player: A.attrs[c.holder]!,
    role: A.bias[c.holder]!,
    ins: A.ins,
    isKeeper: c.holder === 0,
    counter: c.onCounter,
    longBallFactor:
      buildUpLongBall(A.opt.buildUp, c.zone.band) *
      targetLongWeight(A.ps.targetForward, c.zone.band, s) *
      clearFactor(c.zone.band, A.ins.mentality, s),
    crossFactor:
      finalThird.cross *
      crossWeight(A.ps.crossType, c.zone.band, s) *
      crossDefenseWeight(D.ps.crossDefense, s) *
      standOffChoice(D.ins.pressing, c.zone.band, "cross", s, haste(A.ins.tempo)),
    shotFactor:
      finalThird.shot *
      shotWeight(A.ps.shooting, inBox(c.zone), c.quality, s) *
      (wasting(A.ps, lead(c)) ? wasteShot(s) : 1) *
      standOffChoice(D.ins.pressing, c.zone.band, "shot", s, haste(A.ins.tempo)),
    dribbleFactor:
      dribbleWeight(A.ps.dribbling, s) *
      bylineDribble(A.ps.crossType, c.zone.band, isWide(c.zone.lane), s),
  });
  // Serbest vuruşu kullanan topa ikinci kez dokunamaz: sürmez. Direkt şut kararı `foul`'da verildi.
  if (deadBall) weights.dribble = weights.shot = 0;
  // Son bantlarda aksiyonu topun geldiği yerin çekimi seçer (`arrive`): sıra pas, …, şut olduğundan
  // ceza sahasında kaleyi iyi gören yerdeki oyuncu vurur, yanda kalan pas verir. Çekim tekdüze
  // olduğu için oranlar ağırlıklarla aynıdır.
  const spot = takeSpot(c);
  // Baskı kararı değiştirir: dibinde rakip olan sürmez, pas arar ya da acele vurur.
  if (spot) for (const a of ACTIONS) weights[a] *= pressureChoice(spot.pressure, a);
  const roll = spot ? spot.rank : c.rng.next();
  const action = pickAction(weights, roll);
  // Ölçüm (`cli/audit.ts`): kayıt kapalıyken hiçbir şey yapmaz, rastgele sayı tüketmez.
  noteChoice(weights, action);
  switch (action) {
    case "pass":
      return pass(c, deadBall);
    case "longBall":
      return longBall(c);
    case "dribble":
      return dribble(c);
    case "cross":
      return cross(c);
    case "shot":
      return shoot(c, "foot", 1, spot?.point ?? undefined, spot?.pressure);
  }
}

/**
 * Top açık oyunda bir oyuncunun ayağına geldi: konumu kaydeder. Ceza sahasında topun yeri sonucu
 * etkiler (aksiyonu o seçer, şut oradan çekilir); bu yüzden sırası olay akışından (`c.rng`) çekilir
 * ve `c.spot`'a yazılır. Son bandın dışındaki şut adayında da öyledir (`rangeArrival`); başka
 * yerde nokta yalnızca görseldir.
 *
 * `run`: pasın çıktığı bölge ve geçen süre. Alıcı şutunu çekeceği yere o sürede koşamıyorsa top
 * ayağına biraz geç gelir (`runIn`); yoksa ekranda şut, koşunun yarısından çıkıyordu.
 */
function arrive(c: MatchContext, run?: { from: Zone; spent: number }): void {
  const from = ballSpot(c);
  const box = inBox(c.zone);
  c.spot = null;
  // Top çalımla taşındıysa oyuncu topun son yerinden ileri çıkar (ceza sahasında yerinde kalır);
  // pasta alıcı dizilişteki yerindedir: ceza sahasında top oradayken, başka bölgede top pasörün
  // ayağındayken durduğu yer (ekranda oyuncular topun o anki yerine göre dizilir).
  const near: readonly [number, number] =
    !run && from
      ? [from[0] + (box ? 0 : FOOT_SPOT.stride), from[1]]
      : attackSpot(attacking(c), c.holder, box || !from ? zoneCenter(c.zone)[0] : from[0]);
  const at = box ? boxArrival(c, near) : rangeArrival(c, near);
  // `boxArrival` ve `rangeArrival` yazar.
  const point = (c as MatchContext).spot?.point;
  if (run && point) runIn(c, run.from, point, run.spent);
  // Son üçte birde pas alıcının önüne atılır: yoksa geriden gelen oyuncu topu hep bölgenin başında
  // alır ve uzaktan şutlar hep aynı çizgiden (~33 m) çıkar.
  keyframe(c, at ?? footSpot(c, near, !!run && c.zone.band === 3));
}

/**
 * Topu ceza sahasında (ya da şut yerinde) alacak oyuncunun koşusu: pas ya da orta çıkarken
 * dizilişte durduğu yerden topu alacağı yere, `MODEL.duration.run` hızıyla. Geçen süre
 * (`spent`) yetmezse eksiği eklenir (en çok `max` sn). Top yeni kazanıldıysa oyuncu henüz savunma
 * yerindedir: uzun kontra koşusu uzun sürer.
 */
function runIn(c: MatchContext, from: Zone, to: ShotSpot, spent: number): void {
  const R = MODEL.duration.run;
  const [bx, by] = zoneCenter(from);
  const start =
    c.regainWindow >= MODEL.options.transitionWindow - 2
      ? defendSpot(attacking(c), c.holder, bx, by)
      : attackSpot(attacking(c), c.holder, bx);
  const need = runMetres(start, [to.x, to.y]) / R.speed + R.settle;
  if (need > spent) advance(c, Math.min(need - spent, R.max));
}

/**
 * Topun ayağa geldiği yer (yalnızca görsel): bölgenin içinde, oyuncunun durduğu yere (`near`,
 * takıma göreli) en yakın nokta, küçük bir sapmayla. Önceden bölgede rastgele bir noktaydı: oyuncu
 * oraya yetişemeden sıradaki karar veriliyor, top ekranda motorun topundan uzakta görünüyordu.
 * `lead`: top oyuncunun önüne, bölgenin derinliğinde rastgele bir yere atılır (gerisine değil).
 * Görsel akıştan hep iki sayı çekilir (eski rastgele noktayla aynı): direk gibi öteki görsel
 * seçimler değişmez.
 */
function footSpot(
  c: MatchContext,
  near: readonly [number, number],
  lead = false,
): [number, number] {
  const u = c.vis.next();
  const v = c.vis.next();
  const x = lead
    ? Math.max(near[0], zonePoint(c.zone, u, 0.5)[0])
    : near[0] + (u - 0.5) * FOOT_SPOT.jitterX;
  return toAbs(c.pos, ...zoneNearest(c.zone, x, near[1] + (v - 0.5) * FOOT_SPOT.jitterY));
}

/** Mutlak nokta (desimetre), topa sahip takıma göreli. */
function relative(c: MatchContext, [x, y]: readonly [number, number]): [number, number] {
  return c.pos === "home" ? [x / PITCH_L, y / PITCH_W] : [1 - x / PITCH_L, 1 - y / PITCH_W];
}

/** Topun son kayıtlı yeri, topa sahip takıma göreli (kayıt yoksa belirsiz). */
function ballSpot(c: MatchContext): [number, number] | undefined {
  const k = c.keyframes.at(-1);
  return k ? relative(c, [k.x, k.y]) : undefined;
}

/**
 * Ceza sahasında topun yerini çeker, `c.spot`'a yazar ve noktayı (mutlak, desimetre) döndürür.
 * Sıra (`rank`) olay akışından gelir ve kararı belirler; `near` (oyuncunun durduğu yer) yalnızca
 * kaleyi aynı açıyla gören yerlerden hangisinin seçileceğini belirler (top oyuncunun yanına gelsin,
 * ekranda ceza sahasının öbür ucuna ışınlanmasın).
 */
function boxArrival(c: MatchContext, near?: readonly [number, number]): [number, number] {
  const rank = c.rng.next();
  // Karşı karşıya kalan oyuncu kaleye biraz daha yaklaşır; öbürleri açıyı bulduğu yerden vurur.
  const point = boxPoint(c, rank, c.quality === 2 ? "through" : "open", near);
  c.spot = { rank, point, side: c.pos, holder: c.holder, pressure: pressed(c, point.at) };
  return point.at;
}

/**
 * Şut yerinde topu alan oyuncuya baskı (`pressure.ts`). Baskı ekranda da görünür: en yakın savunmacı
 * o ana kadar oraya çıkar, dibinde ya da birkaç adım ötede durur (`CloseDown`).
 */
function pressed(c: MatchContext, at: readonly [number, number]): PressureLevel {
  const D = defending(c);
  const here = mirrorZone(c.zone);
  const level = pressureLevel(
    {
      box: inBox(c.zone),
      pressing: D.ins.pressing,
      reading: D.defPositioning[zoneKey(here)]! - MODEL.pivot.outfield,
      quality: c.quality,
      beaten: c.beatenWindow > 0,
      haste: haste(attacking(c).ins.tempo),
      s: strength(c),
    },
    c.rng.next(),
  );
  if (level > 0) {
    const gap = MODEL.pressure.closeGap[level]!;
    c.closeDowns.push({ t: c.t, side: other(c.pos), x: at[0], y: at[1], gap });
  }
  return level;
}

/** Ceza sahasında bir vuruş yeri: sonuca giren nokta hücrenin ortası, içindeki yer görsel. */
function boxPoint(
  c: MatchContext,
  rank: number,
  area: SpotArea,
  near?: readonly [number, number],
): ShotSpot {
  const [x, y] = boxSpot(rank, 0.5, 0.5, near, area);
  const at = toAbs(c.pos, ...boxSpot(rank, c.vis.next(), c.vis.next(), near, area));
  return { x, y, at };
}

/**
 * Ceza sahası dışında, son iki bantta topu alan oyuncunun sıradaki kararının çekimi: büyükse
 * (`MODEL.shot.candidate`) oyuncu şut adayıdır ve top şutun çekileceği yere gelir. Önceden şut
 * kararı top başka yerdeyken veriliyor, şut noktası bölgede yeniden çekiliyordu: ekranda top şuttan
 * önce ortalama 7 m öteye sıçrıyordu. Aday değilse null (yer yalnızca görsel: `footSpot`).
 */
function rangeArrival(c: MatchContext, near: readonly [number, number]): [number, number] | null {
  if (c.zone.band < 3) return null;
  const rank = c.rng.next();
  let point: ShotSpot | null = null;
  if (rank >= MODEL.shot.candidate) {
    const [x, y] = rangeSpot(c.zone, c.rng.next(), c.rng.next(), near);
    point = { x, y, at: toAbs(c.pos, x, y) };
  }
  c.spot = {
    rank,
    point,
    side: c.pos,
    holder: c.holder,
    pressure: point ? pressed(c, point.at) : 1,
  };
  return point ? point.at : null;
}

/** Topun ayağa geldiği yerin kaydı, hâlâ aynı oyuncunun ayağındaysa; her adımda tüketilir. */
function takeSpot(c: MatchContext): MatchContext["spot"] {
  const spot = c.spot;
  c.spot = null;
  return spot && spot.side === c.pos && spot.holder === c.holder ? spot : null;
}

// --- Pas ---

function pass(c: MatchContext, deadBall = false): void {
  const A = attacking(c);
  const D = defending(c);
  const from = c.zone;
  let to: Zone;
  if (from.band === 4) {
    // Son bantta pas: ceza sahasına geri çevrim / yan pas ya da hücum bandına geri.
    const intoBox =
      MODEL.direction.intoBox[isWide(from.lane) ? 1 : 0] + finalThirdIntoBox(A.opt.finalThird);
    to = c.rng.chance(intoBox) ? BOX : { band: 3, lane: pickLane(c, from.lane, true) };
  } else {
    const dir = { ...passDirection(from.band, A.ins, A.bias[c.holder]!) };
    if (c.onCounter)
      dir.forward = Math.min(1 - dir.back, dir.forward + MODEL.counters.counterForward);
    // Top kazanınca: hemen ileri oynayan takım dikine, topu tutan takım yana ve geriye oynar.
    const push =
      (c.inTransition ? transitionForward(A.opt.transition, strength(c)) : 0) +
      // Son bölge: araya pas ve ceza sahasına gir, hücum bandından dikine oynatır.
      finalThirdForward(A.opt.finalThird, from.band) -
      // Zaman geçiren (önde) takım topu ayağında tutar.
      (wasting(A.ps, lead(c)) ? wasteForward(strength(c)) : 0);
    if (push !== 0) dir.forward = clamp(dir.forward + push, 0.05, 1 - dir.back - 0.05);
    if (deadBall && from.band === 3) {
      const keep = MODEL.restart.freeKickRetreat;
      dir.back *= keep;
      dir.forward = 1 - dir.back - (1 - dir.back / keep - dir.forward) * keep;
    }
    const r = c.rng.next();
    const band =
      r < dir.forward ? from.band + 1 : r < dir.forward + dir.back ? from.band - 1 : from.band;
    to = { band: band as Band, lane: pickLane(c, from.lane, true) };
  }

  const pressing = pressingOn(c);
  const there = zoneKey(mirrorZone(to));
  const p = passSuccess({
    from: from.band,
    to: to.band,
    passer: A.attrs[c.holder]!,
    pressing,
    defPositioning: D.defPositioning[there]!,
    tempo: A.ins.tempo,
    passingStyle: A.ins.passingStyle,
    // Boşa çıkan arkadaşlar ↔ pas yolunu kapatan rakipler (çalışkanlık). Ceza sahasına girişte
    // belirleyici olan pozisyon alma ve hızdır; orada sayılmaz.
    workRateEdge: to.band < 4 ? A.attackWorkRate[zoneKey(to)]! - D.defWorkRate[there]! : 0,
    // Kanada ileri pas koşu yoluna atılır: hız yarışı.
    paceEdge:
      to.band > from.band && isWide(to.lane) ? A.attackPace[zoneKey(to)]! - D.defPace[there]! : 0,
    homeOdds:
      successOdds(c) *
      counterOdds(c) *
      optionOdds(c, to) *
      buildOdds(c, from.band, pressing) *
      (c.pressBeaten && to.band > from.band
        ? scale(1, MODEL.pressure.beatenPass * strength(c))
        : 1) *
      (inBox(to) ? standOffEntry(D.ins.pressing, A.ins.passingStyle, strength(c)) : 1) *
      lossOdds(c, A.attrs[c.holder]!.technical.passing, to.band > from.band) *
      // Son bölge: araya pas rakip hattına, ceza sahasına giriş rakibin savunma genişliğine göre.
      (from.band === 3 && to.band === 4
        ? throughOdds(A.opt.finalThird, D.ins.defensiveLine, strength(c))
        : 1) *
      (inBox(to) && from.band >= 3 ? workOdds(A.opt.finalThird, defWidth(c), strength(c)) : 1) *
      compactness(to.band, D.ins.mentality) *
      attackSupport(to.band, A.ins.mentality) *
      settled(c, to.band) *
      outletGap(to.band, D.ins, strength(c)) *
      numbersOdds(A.formation, D.formation, to, strength(c)) *
      matchup(c, (s) => lineEffect(from.band, to.band, D.ins.defensiveLine, s)) *
      // Tempo: alçak blokta bekleyen rakibe son üçte birde sabırlı oyun kazanır, acele kaybeder.
      matchup(c, (s) =>
        tempoBlockEffect(A.ins.tempo, D.ins.defensiveLine, D.ins.mentality, to.band, s),
      ) *
      (inBox(to)
        ? matchup(c, (s) => widthEffect("center", defWidth(c), s) * stretchEffect(A.ins.width, s))
        : 1) *
      // Dar savunma: merkezden son üçte bire / ceza sahasına pas kapanır, kanattan açılır.
      (to.band >= 3
        ? narrowOdds(D.ps.defensiveWidth, isWide(inBox(to) ? from.lane : to.lane), strength(c))
        : 1) *
      // Paket 3: kaleci dağıtımı, rakibin presi, serbest dolaşan oyuncu, ortaya karşı, sabırlı oyun.
      (c.holder === 0 ? keeperPassOdds(A.ps.keeperDistribution, strength(c)) : 1) *
      orderOdds(c, true) *
      (personalAt(A, c.holder)?.freeRole
        ? freeRolePassOdds(A.attrs[c.holder]!.mental.vision, strength(c))
        : 1) *
      (personalAt(A, c.holder)?.focus === "passMore"
        ? passMorePassOdds(A.attrs[c.holder]!.mental.vision, strength(c))
        : 1) *
      dribbleStylePass(A.ps.dribbling, strength(c)) *
      crossDefenseOpenPlay(D.ps.crossDefense, to.band, to.lane, false, strength(c)) *
      (inBox(to) && from.band >= 3 ? patientOdds(A.ps.shooting, D.ins.mentality, strength(c)) : 1) *
      // Arkaya atılan pas: hız yarışı ve rakip kalecinin çıkışı.
      (to.band === 4 && from.band < 4
        ? matchup(c, (s) =>
            footraceEffect(
              A.attackPace[zoneKey(to)]!,
              D.defPace[zoneKey(mirrorZone(to))]!,
              D.ins.defensiveLine,
              s,
            ),
          ) * keeperSweep(D.attrs[0]!)
        : 1),
  });
  const duration = actionDuration(c);
  kickTo(c, BALL_SPEED.pass, c.t);
  // Arkaya atılan pas (son banda dışarıdan): ofsayt tuzağı.
  const trap = to.band === 4 && from.band < 4 ? offsideTrap(c) : null;
  if (trap === "offside") return offside(c, to, "pass", duration * 0.6);

  if (c.rng.chance(p)) {
    const incoming = c.keyframes.at(-1),
      last = c.keyframes.at(-2);
    const previous =
      c.pending.at(-1)?.type === "pass" &&
      incoming?.side === c.pos &&
      incoming.holder === c.holder &&
      incoming.speed === BALL_SPEED.pass &&
      last?.side === c.pos &&
      last.phase === "open" &&
      !last.place
        ? last.holder
        : -1;
    const receiver = openPlayReceiver(
      A,
      D,
      from,
      to,
      c.holder,
      previous,
      c.inTransition,
      c.rng,
      deadBall ? undefined : duration,
      !deadBall && previous > 0 && repeatLink(c.pending, from, to),
      !deadBall && c.onCounter,
    );
    const passerSlot = c.holder;
    emit(c, "pass", c.pos, c.holder, { target: receiver });
    // Ceza sahasına giden pas sert ve dikinedir: alıcı topu bekletmeden vurabilsin.
    const spent = inBox(to) ? duration * MODEL.duration.boxPass : duration;
    const kickedAt = c.t;
    advance(c, spent);
    c.holder = receiver;
    // Hücum bandından ya da kanattan ceza sahasına giden pas (ara pas, geri çevrim) iyi pozisyon;
    // kontrada ceza sahasına giriş de iyi pozisyondur.
    c.quality = inBox(to) && (from.band >= 3 || c.onCounter) ? 1 : 0;
    if (to.band === 4 && from.band === 3) c.quality = behindLineQuality(c, receiver, c.quality);
    // Tuzak bozuldu: forvet savunmanın arkasında (ceza sahasında kaleciyle karşı karşıya).
    if (trap === "through") c.quality = inBox(to) ? 2 : 1;
    // Son bölge: tutan ara pası forveti savunmanın arkasında bırakabilir; sabırla ceza sahasına
    // giren takım daha net pozisyon bulur. Yalnızca talimat seçiliyse rastgele sayı tüketir.
    if (from.band === 3 && to.band === 4 && c.quality < 2) {
      const through = throughChance(A.opt.finalThird, D.ins.defensiveLine, strength(c));
      if (through > 0 && c.rng.chance(through)) c.quality = inBox(to) ? 2 : 1;
    }
    if (inBox(to) && from.band >= 3 && c.quality < 2) {
      const worked = workChance(A.opt.finalThird, strength(c));
      if (worked > 0 && c.rng.chance(worked)) c.quality = (c.quality + 1) as ChanceQuality;
    }
    // Sabırlı oyun (paket 3): ceza sahasına pasla giren daha net pozisyon bulur.
    if (inBox(to) && from.band >= 3 && c.quality < 2) {
      const patient = patientChance(A.ps.shooting, strength(c));
      if (patient > 0 && c.rng.chance(patient)) c.quality = (c.quality + 1) as ChanceQuality;
    }
    // Daha çok pas (oyuncu talimatı): vizyonu iyi pasör arkadaşını daha iyi pozisyona sokar.
    if (
      inBox(to) &&
      from.band >= 3 &&
      c.quality < 2 &&
      personalAt(A, passerSlot)?.focus === "passMore"
    ) {
      const create = passMoreCreate(A.attrs[passerSlot]!.mental.vision, strength(c));
      if (create > 0 && c.rng.chance(create)) c.quality = (c.quality + 1) as ChanceQuality;
    }
    if (to.band > from.band) {
      breakPress(c);
      tempoBreak(c);
      if (from.band <= 2) beatPress(c, "pass", passerSlot, kickedAt);
    }
    c.zone = to;
    beatenQuality(c);
    arrive(c, { from, spent });
    receiveUnderPressure(c);
    return;
  }
  // Tutmayan arkaya pas: koşan oyuncu ofsayta düşmüş olabilir.
  if (to.band === 4 && from.band < 4 && caughtOffside(c, "pass")) {
    return offside(c, to, "pass", duration * 0.6);
  }
  emit(c, "pass", c.pos, c.holder);
  if (c.rng.chance(outChance(MODEL.throwIn.passOut, to))) {
    advance(c, duration * 0.6);
    return throwIn(c, mirrorZone(to), false);
  }
  // Pası, top pasörün ayağındayken düştüğü yere en yakın duran savunmacı keser.
  const interceptor = pickInterceptor(D, mirrorZone(to), c.rng, mirrorZone(from));
  advance(c, duration * 0.6);
  c.zone = to;
  emit(c, "interception", other(c.pos), interceptor);
  turnover(c, interceptor, mirrorZone(to));
}

function longBall(c: MatchContext): void {
  const A = attacking(c);
  const D = defending(c);
  const from = c.zone.band;
  let band = Math.min(4, from + 2) as Band;
  // Uzun kurulum: kendi ceza sahasından atılan top forvetlere gider.
  if (buildUpLongTarget(A.opt.buildUp, c.zone.band)) band = 3;
  // Kontra doğrudan oyundur: uzun top hattın arkasına, koşu yoluna atılır.
  const style = c.onCounter ? 5 : A.ins.passingStyle;
  if (
    band < 4 &&
    c.rng.chance(longBallBehindChance(D.ins.defensiveLine, style, A.ins.defensiveLine))
  ) {
    band = (band + 1) as Band;
  }
  const to: Zone = { band, lane: pickLane(c, c.zone.lane) };
  // Hedef forvet (paket 3): uzun top ona atılır; sonucu onun kafa gücü belirler.
  const target = A.ps.targetForward ? targetSlot(A) : -1;
  const toTarget = target >= 0 && target !== c.holder;
  const p = longBallSuccess({
    to: band,
    passer: A.attrs[c.holder]!,
    receiverAerial: A.attackAerial[zoneKey(to)]!,
    defenderAerial: D.defAerial[zoneKey(mirrorZone(to))]!,
    defensiveLine: D.ins.defensiveLine,
    passingStyle: style,
    ownLine: A.ins.defensiveLine,
    homeOdds:
      successOdds(c) *
      counterOdds(c) *
      optionOdds(c, to) *
      transitionPassOdds(
        c.inTransition ? A.opt.transition : "balanced",
        c.zone.band,
        pressingOn(c),
        strength(c),
        openness(D.ins.defensiveLine, D.ins.mentality),
      ) *
      buildUpLongOdds(
        A.opt.buildUp,
        c.zone.band,
        pressingOn(c),
        A.attackAerial[zoneKey(to)]! - D.defAerial[zoneKey(mirrorZone(to))]!,
        strength(c),
      ) *
      matchup(c, (s) => longBallLineEffect(D.ins.defensiveLine, style, s, A.ins.defensiveLine)) *
      numbersOdds(A.formation, D.formation, to, strength(c)) *
      (to.band >= 3 ? narrowOdds(D.ps.defensiveWidth, isWide(to.lane), strength(c)) : 1) *
      (c.holder === 0 ? keeperPassOdds(A.ps.keeperDistribution, strength(c)) : 1) *
      (toTarget
        ? targetOdds(
            true,
            aerialSkill(A.attrs[target]!) -
              (targetMarkerAerial(D) ?? D.defAerial[zoneKey(mirrorZone(to))]!),
            strength(c),
          )
        : 1) *
      (band === 4
        ? matchup(c, (s) =>
            footraceEffect(
              A.attackPace[zoneKey(to)]!,
              D.defPace[zoneKey(mirrorZone(to))]!,
              D.ins.defensiveLine,
              s,
            ),
          ) * keeperSweep(D.attrs[0]!)
        : 1),
  });
  const duration = actionDuration(c) + MODEL.duration.longBallExtra;
  kickTo(c, BALL_SPEED.longBall, c.t);
  // Hattın arkasına atılan uzun top: ofsayt tuzağı.
  const trap = band === 4 ? offsideTrap(c) : null;
  if (trap === "offside") return offside(c, to, "longBall", duration);

  if (c.rng.chance(p)) {
    const receiver =
      toTarget && targetShare(strength(c)) > 0 && c.rng.chance(targetShare(strength(c)))
        ? target
        : pickReceiver(A, to, c.rng, c.holder);
    emit(c, "longBall", c.pos, c.holder, { target: receiver });
    advance(c, duration);
    c.holder = receiver;
    c.quality = inBox(to) ? 1 : 0;
    if (band === 4) c.quality = behindLineQuality(c, receiver, c.quality);
    if (trap === "through") c.quality = inBox(to) ? 2 : 1;
    const start = c.zone;
    c.zone = to;
    arrive(c, { from: start, spent: duration });
    receiveUnderPressure(c, true);
    return;
  }
  if (band === 4 && caughtOffside(c, "longBall")) return offside(c, to, "longBall", duration);
  emit(c, "longBall", c.pos, c.holder);
  if (c.rng.chance(outChance(MODEL.throwIn.longBallOut, to))) {
    advance(c, duration);
    return throwIn(c, mirrorZone(to), false);
  }
  const winner = pickInterceptor(D, mirrorZone(to), c.rng, mirrorZone(c.zone));
  advance(c, duration);
  c.zone = to;
  emit(c, "interception", other(c.pos), winner);
  // Uzun kurulumun bedeli: forvetlere atılan top havada kaybedilince ikinci top rakibe orta sahada
  // düşebilir (hattın arkasına atılan top koşu yarışıdır; ona uygulanmaz). Kafayla uzaklaştırmayı
  // savunma hattı yapar: ölçü, kendi ceza sahasını savunanların (stoperlerin) hava gücüdür.
  const second =
    band === 3
      ? buildUpSecondBall(
          A.opt.buildUp,
          from,
          D.defAerial[zoneKey(OWN_BOX)]! - A.attackAerial[zoneKey(to)]!,
          strength(c),
        )
      : 0;
  if (second > 0 && c.rng.chance(second)) return secondBall(c, winner, mirrorZone(to));
  turnover(c, winner, mirrorZone(to));
}

/**
 * İkinci top: havadaki topu kazanan savunmacı (`winner`, kendi bakışından `zone` bölgesinde) kafayla
 * ileri gönderir; top bir bant ilerideki takım arkadaşına düşer ve atak oradan başlar.
 */
function secondBall(c: MatchContext, winner: number, zone: Zone): void {
  const D = defending(c);
  const forward: Zone = { band: (zone.band + 1) as Band, lane: zone.lane };
  // Görsel: uzun top önce kafaya çıkan savunmacıya (dizilişte durduğu yere) gelir, oradan ileri
  // seker.
  const [bx, by] = ballSpot(c) ?? zoneCenter(c.zone);
  const [hx, hy] = zoneNearest(zone, ...defendSpot(D, winner, 1 - bx, 1 - by));
  keyframe(c, toAbs(other(c.pos), hx, hy), { side: other(c.pos), holder: winner });
  const collector = pickReceiver(D, forward, c.rng, winner);
  kickTo(c, BALL_SPEED.pass, c.t);
  advance(c, MODEL.duration.secondBall);
  turnover(c, collector, forward);
  // Uzun top atan takım açılmıştır (forvetler ileride, orta saha atlandı): ikinci top hızlı hücumdur.
  c.counter = Math.max(c.counter, MODEL.counters.counterActions);
}

/** Pası alan oyuncu baskı altında topu kaybedebilir (top kontrolü ↔ pres). */
function receiveUnderPressure(c: MatchContext, longBall = false): void {
  const A = attacking(c);
  const D = defending(c);
  const s = strength(c);
  const pressing = pressingOn(c);
  let p = touchLoss(
    c.zone.band,
    A.attrs[c.holder]!,
    pressing,
    longBall,
    D.defWorkRate[zoneKey(mirrorZone(c.zone))]!,
  );
  // Ayrıntılı talimatlar (top kaybı oranının çarpanı): sert takım topu daha çok kazanır; adam
  // adama markaj tekniği zayıf oyuncuyu ezer; kısa kurulum yoğun preste hata yaptırır; yakın
  // markajdaki oyuncu topu saklayamaz.
  const options =
    ((aggressionWin(D.opt.aggression, s) *
      aggressionIntimidate(D.opt.aggression, receiveSkill(A.attrs[c.holder]!), s)) /
      (manMarkingOdds(D.opt.marking, receiveSkill(A.attrs[c.holder]!), s) *
        buildUpOdds(A.opt.buildUp, c.zone.band, pressing, s) *
        lossOdds(c, receiveSkill(A.attrs[c.holder]!), false) *
        (c.holder === A.markedSlot ? tightSuccess(s) : 1) *
        (c.holder === A.doubleMarkedSlot ? doubleSuccess(s) : 1) *
        orderOdds(c, false))) *
    highPressWin(pressing, c.zone.band, s);
  if (options !== 1) p = applyOdds(p, options);
  if (!c.rng.chance(p)) return;
  loseDuel(c, pickDefender(D, mirrorZone(c.zone), c.rng));
}

// --- İkili mücadele ve faul ---

function dribble(c: MatchContext): void {
  const A = attacking(c);
  const D = defending(c);
  const defender = pickDefender(D, mirrorZone(c.zone), c.rng);
  const p = dribbleSuccess({
    band: c.zone.band,
    attacker: A.attrs[c.holder]!,
    defender: D.attrs[defender]!,
    defenderRole: D.bias[defender]!,
    pressing: pressingOn(c),
    wide: isWide(c.zone.lane),
    homeOdds:
      ((successOdds(c) *
        optionOdds(c, c.zone) *
        lossOdds(c, dribbleSkill(A.attrs[c.holder]!), true) *
        manMarkingOdds(D.opt.marking, dribbleSkill(A.attrs[c.holder]!), strength(c)) *
        // Paket 3: serbest çalım, rakibin sert girmesi, ortayı engelleyen bekler.
        dribbleStyleOdds(
          A.ps.dribbling,
          dribbleSkill(A.attrs[c.holder]!),
          A.attrs[c.holder]!.physical.pace - D.attrs[defender]!.physical.pace,
          isWide(c.zone.lane),
          strength(c),
        ) *
        orderOdds(c, false) *
        crossDefenseOpenPlay(D.ps.crossDefense, c.zone.band, c.zone.lane, true, strength(c))) /
        (aggressionWin(D.opt.aggression, strength(c)) *
          aggressionIntimidate(D.opt.aggression, dribbleSkill(A.attrs[c.holder]!), strength(c)))) *
      compactness(c.zone.band, D.ins.mentality) *
      attackSupport(c.zone.band, A.ins.mentality) *
      settled(c, c.zone.band) *
      numbersOdds(A.formation, D.formation, c.zone, strength(c)) *
      (c.zone.band >= 3
        ? matchup(c, (s) =>
            isWide(c.zone.lane)
              ? widthEffect("wing", defWidth(c), s)
              : widthEffect("center", defWidth(c), s) * stretchEffect(A.ins.width, s),
          )
        : 1),
  });
  if (!c.rng.chance(p)) return loseDuel(c, defender, true);

  duel(c, other(c.pos), defender);
  emit(c, "dribble", c.pos, c.holder, { target: defender, targetSide: other(c.pos) });
  c.possessionDribbles++;
  c.beaten.push({
    t: c.t,
    side: other(c.pos),
    idx: (c.pos === "home" ? 11 : 0) + defender,
  });
  advance(c, actionDuration(c));
  breakPress(c);
  if (c.zone.band <= 3) beatPress(c, "dribble", c.holder, c.t);
  const z = c.zone;
  const cutsInside = A.bias[c.holder]!.inside > 0;
  if (z.band === 4) {
    if (inBox(z)) {
      c.quality = 2; // ceza sahasında adam geçildi: net pozisyon
    } else if (cutsInside) {
      c.zone = BOX; // ters ayaklı kanat çizgiden içe kat eder
      c.quality = 1;
    } else {
      c.quality = 0; // çizgiye indi: orta ya da geri çevrim
    }
  } else if (z.band === 3 && isWide(z.lane) && cutsInside) {
    c.zone = { band: 3, lane: 1 };
    c.quality = 0;
  } else {
    c.zone = { band: (z.band + 1) as Band, lane: z.lane };
    c.quality = inBox(c.zone) ? 1 : 0;
  }
  // Adam adama markajda adamını geçen oyuncunun arkası boştur.
  const beaten = manBeatenChance(D.opt.marking, strength(c));
  if (beaten > 0 && c.zone.band >= 3 && c.quality < 2 && c.rng.chance(beaten)) {
    c.quality = (c.quality + 1) as ChanceQuality;
  }
  beatenQuality(c);
  arrive(c);
}

/** Şutun kalenin hangi yarısına gittiği (korner yanı; ortaya yakınsa belli değil). */
function shotSide(c: MatchContext): 0 | 2 | null {
  const y = c.lastShot?.y;
  if (y === undefined || Math.abs(y - 0.5) < 0.05) return null;
  return y < 0.5 ? 0 : 2;
}

/**
 * İkili mücadelenin yeri (görsel): topu taşıyanın son kayıttaki noktası. Son kayıt topu
 * taşıyana ait değilse (top kimsede değil) null: bölgede bir nokta seçilir.
 */
function duelPoint(c: MatchContext): [number, number] | null {
  const last = c.keyframes.at(-1);
  return last && last.holder >= 0 && !last.place ? [last.x, last.y] : null;
}

/** İkili mücadeleyi görsel harekete yazar: savunmacı o ana kadar topa koşar (sonucu etkilemez). */
function duel(c: MatchContext, side: Side, slot: number): void {
  const base = (s: Side) => (s === "home" ? 0 : 11);
  c.duels.push({
    t: c.t,
    idx: base(side) + slot,
    ...(c.holder >= 0 ? { carrier: base(c.pos) + c.holder } : {}),
  });
}

/** Topa sahip oyuncu ikili mücadeleyi kaybetti: faul ya da top kaybı. */
function loseDuel(c: MatchContext, defender: number, fromDribble = false): void {
  const D = defending(c);
  let p =
    foulChance({
      zone: c.zone,
      defender: D.attrs[defender]!,
      defenderRole: D.bias[defender]!,
      pressing: D.ins.pressing,
    }) * (D.booked[defender] ? MODEL.discipline.bookedCaution : 1);
  // Sert oynayan takım daha çok faul yapar, dikkatli oynayan daha az.
  const hardness = aggressionFoul(D.opt.aggression, strength(c));
  if (hardness !== 1) p = applyOdds(p, hardness);
  // Rakibe sert gir (paket 3): hedefe daha çok faul yapılır.
  if (attacking(c).hardOn[c.holder]) p = applyOdds(p, hardFoul(strength(c)));
  if (c.rng.chance(p)) return foul(c, defender);
  duel(c, other(c.pos), defender);
  emit(c, "tackle", other(c.pos), defender, { target: c.holder, targetSide: c.pos });
  advance(c, actionDuration(c) * 0.5);
  // Top kapmada top yan çizgiden dışarı seker: taç topu kaybeden takımın.
  if (c.rng.chance(outChance(MODEL.throwIn.tackleOut, c.zone))) return throwIn(c, c.zone, true);
  // Top mücadelenin olduğu yerde kalır (önceden bölgede rastgele bir noktaya zıplıyordu).
  const at = duelPoint(c);
  turnover(c, defender, mirrorZone(c.zone), {
    ...(fromDribble ? { dribbleLoss: true } : {}),
    ...(at ? { point: at } : {}),
  });
}

function foul(c: MatchContext, defender: number): void {
  const fouler = other(c.pos);
  c.spot = null;
  c.beatenWindow = 0;
  c.stats.fouls[fouler]++;
  duel(c, fouler, defender);
  emit(c, "foul", fouler, defender, { target: c.holder, targetSide: c.pos });
  // Sert girilen oyuncuya (paket 3) yapılan faul daha çok kartla ve sakatlıkla biter.
  const hard = attacking(c).hardOn[c.holder]!;
  const carded = book(c, defending(c), defender, hard ? hardCard(strength(c)) : 1);
  injure(c, attacking(c), c.holder, MODEL.injury.perFoul * (hard ? hardInjury(strength(c)) : 1));
  // Kartla biten faul kavganın kıvılcımı olabilir (yalnızca girdide kavga ayarı varsa).
  if (carded) brawl(c, defender);
  advance(c, c.rng.range(...MODEL.duration.foul));
  // Duraklamalar (kart, sakatlık, kavga, penaltı hazırlığı, bekleyen oyuncu değişikliği) burada geçer.
  if (inBox(c.zone)) owe(c, MODEL.stoppage.pause.penalty);
  settle(c);
  c.quality = 0;
  const z = c.zone;
  const A = attacking(c);
  if (inBox(z)) {
    // Ceza sahası içinde faul: penaltıyı seçilen penaltıcı, yoksa sahadaki en iyi şutçu kullanır.
    c.holder = setPieceTaker(A, "penalty");
    emit(c, "penalty", c.pos, c.holder);
    keyframe(c, toAbs(c.pos, ...PENALTY_SPOT), { phase: "penalty", place: true });
    return shoot(c, "penalty");
  }
  // Serbest vuruş talimatı (paket 2): hücum bandının ortasında direkt şut ya da orta, kanatta orta.
  // Topu vurucu kullanır (seçilen serbest vuruşçu, yoksa motor seçer); kısa oynanırsa faul yapılan.
  const plan = freeKickPlan(A.sp.freeKicks);
  let play: "shot" | "cross" | null = null;
  if (z.band === 3 && z.lane === 1) {
    if (c.rng.chance(plan.centralShot)) play = "shot";
    else if (plan.centralCross > 0 && c.rng.chance(plan.centralCross)) play = "cross";
  } else if (z.band >= 3 && isWide(z.lane) && c.rng.chance(plan.wideCross)) {
    play = "cross";
  }
  if (play) c.holder = setPieceTaker(A, play === "shot" ? "freeKickShot" : "freeKickCross");
  emit(c, "freeKick", c.pos, c.holder);
  // Serbest vuruş faulün olduğu yerden (önceden bölgede rastgele bir noktadan).
  const at = duelPoint(c);
  keyframe(c, at ?? undefined, { phase: "freeKick", place: true });
  if (play === "shot") {
    // Sonuca giren nokta olay akışından; ekranda top konduğu yerden vurulur (önceden vuruş anında
    // başka bir noktaya sıçrıyordu).
    const [x, y] = rangeSpot(z, c.rng.next(), c.rng.next());
    return shoot(c, "freeKick", 1, { x, y, at: at ?? toAbs(c.pos, x, y) });
  }
  if (play === "cross") return setPieceDelivery(c, false);
  wasteTime(c);
  c.deadBall = true;
}

// --- Orta ve duran toplar ---

function cross(c: MatchContext): void {
  const A = attacking(c);
  const D = defending(c);
  const aerialEdge = A.attackAerial[zoneKey(BOX)]! - D.defAerial[zoneKey(OWN_BOX)]!;
  const low = A.ps.crossType === "lowCross";
  // Hedef forvet (paket 3): havadan ortada hedef odur.
  const target = A.ps.targetForward && !low ? targetSlot(A) : -1;
  const toTarget = target >= 0 && target !== c.holder;
  const p = crossSuccess({
    band: c.zone.band,
    crosser: A.attrs[c.holder]!,
    attackAerial: A.attackAerial[zoneKey(BOX)]!,
    defenceAerial: D.defAerial[zoneKey(OWN_BOX)]!,
    keeper: D.attrs[0]!,
    homeOdds:
      successOdds(c) *
      optionOdds(c, c.zone) *
      crossOdds(
        A.opt.finalThird,
        A.attackAerial[zoneKey(BOX)]! - D.defAerial[zoneKey(OWN_BOX)]!,
        strength(c),
      ) *
      compactness(c.zone.band, D.ins.mentality) *
      attackSupport(c.zone.band, A.ins.mentality) *
      settled(c, c.zone.band) *
      numbersOdds(A.formation, D.formation, BOX, strength(c)) *
      matchup(
        c,
        (s) =>
          widthEffect("cross", defWidth(c), s) *
          aerialEffect(A.attackAerial[zoneKey(BOX)]!, D.defAerial[zoneKey(OWN_BOX)]!, s),
      ) *
      narrowOdds(D.ps.defensiveWidth, true, strength(c)) *
      // Paket 3: orta tipi, rakibin ortaya karşı talimatı, hedef forvet.
      crossTypeOdds(
        A.ps.crossType,
        c.zone.band,
        A.attackPace[zoneKey(BOX)]! - D.defPace[zoneKey(OWN_BOX)]!,
        aerialEdge,
        blockDepth(D.ins.defensiveLine, D.ins.mentality),
        strength(c),
      ) *
      crossDefenseOdds(D.ps.crossDefense, aerialEdge, strength(c)) *
      (toTarget
        ? targetOdds(
            true,
            aerialSkill(A.attrs[target]!) -
              (targetMarkerAerial(D) ?? D.defAerial[zoneKey(OWN_BOX)]!),
            strength(c),
          )
        : 1),
  });
  // İyi orta adrese gelir: vuruşun xG'si ortayı yapanın becerisine de bağlıdır.
  const delivery = crossDelivery(A.attrs[c.holder]!);
  kickTo(c, BALL_SPEED.cross, c.t);
  if (c.rng.chance(p)) {
    // Çizgiye in (paket 3): çizgiden yapılan orta çoğu zaman geri çevrimdir. Yalnızca talimat
    // seçiliyse rastgele sayı tüketir.
    const cutback = bylineCutback(
      A.ps.crossType,
      c.zone.band,
      dribbleSkill(A.attrs[c.holder]!),
      blockDepth(D.ins.defensiveLine, D.ins.mentality),
      strength(c),
    );
    if (low || (cutback > 0 && c.rng.chance(cutback))) {
      // Yerden kesilen orta: ceza sahasındaki arkadaş ilk vuruşla, ayakla vurur (kafa vuruşundan
      // biraz iyi bir pozisyon; net pozisyon değil). Geri çevrim: ceza sahasına koşan arkadaş
      // ayakla, iyi pozisyondan vurur.
      const receiver = pickReceiver(A, BOX, c.rng, c.holder);
      emit(c, "cross", c.pos, c.holder, { target: receiver });
      const from = c.zone;
      c.holder = receiver;
      c.zone = BOX;
      c.quality = low ? 0 : 1;
      return shoot(c, "foot", delivery, meetBall(c, "through", from));
    }
    const header = toTarget
      ? pickSlot(
          A.aerialTargets.map((w, i) => (i === target ? w * targetPickWeight(strength(c)) : w)),
          c.rng,
          c.holder,
        )
      : pickAerialTarget(A, c.rng, c.holder);
    emit(c, "cross", c.pos, c.holder, { target: header });
    const from = c.zone;
    c.holder = header;
    c.zone = BOX;
    c.quality = 0;
    const spot = meetBall(c, "air", from);
    return shoot(
      c,
      aerialShotKind(c.rng.next(), A.attrs[header]!, c.cfg.aerialShots, "header"),
      delivery,
      spot,
    );
  }
  emit(c, "cross", c.pos, c.holder);
  advance(c, 2);
  if (c.rng.chance(MODEL.restart.crossCorner)) {
    return corner(c, undefined, isWide(c.zone.lane) ? (c.zone.lane as 0 | 2) : null);
  }
  clearance(c);
}

/**
 * Ortayla (`from` bölgesinden) gelen topa ilk vuruşun yeri: vuran (`c.holder`) dizilişte bulunduğu
 * tarafta, oraya koşar; top 2 saniyede ya da koşu bitince gelir. Önceden yer ceza sahasında rastgele
 * bir noktaydı ve vuran yetişemediği için kafa ekranda 20–40 m'den çıkabiliyordu.
 */
function meetBall(c: MatchContext, area: SpotArea, from: Zone): ShotSpot {
  const near = attackSpot(attacking(c), c.holder, zoneCenter(BOX)[0]);
  const spot = boxPoint(c, c.rng.next(), area, near);
  advance(c, CROSS_FLIGHT);
  runIn(c, from, spot, CROSS_FLIGHT);
  keyframe(c, spot.at);
  // Ortaya bir savunmacı da çıkar (yalnızca görsel; sonuca ortanın kendi kuralı bakar).
  c.closeDowns.push({ t: c.t, side: other(c.pos), x: spot.at[0], y: spot.at[1], gap: 1.2 });
  return spot;
}

/** Savunma topu ceza sahasından uzaklaştırır. */
function clearance(c: MatchContext): boolean {
  const clearer = pickInterceptor(defending(c), OWN_BOX, c.rng);
  c.zone = BOX;
  if (c.rng.chance(ownGoalChance(defending(c).attrs[clearer]!))) {
    ownGoal(c, clearer);
    return false;
  }
  emit(c, "interception", other(c.pos), clearer);
  // Savunma topu taca uzaklaştırır: taç hücum eden takımın, ceza sahasının çevresinde.
  if (c.rng.chance(MODEL.throwIn.clearOut)) {
    throwIn(c, { band: c.rng.chance(0.5) ? 4 : 3, lane: c.rng.chance(0.5) ? 0 : 2 }, true);
    return false;
  }
  turnover(c, clearer, OWN_BOX);
  return true;
}

// --- Taç ---

/** Kaçan topun yan çizgiden çıkma olasılığı (kanat ya da orta koridor). */
const outChance = (odds: readonly [number, number], to: Zone) => odds[isWide(to.lane) ? 0 : 1];

/**
 * Taç (GAME_DESIGN › Taç): top yan çizgiden çıktı. `keep`: tacı topa sahip takım atar (top kapmada
 * seken top, savunmanın uzaklaştırması); değilse top rakibe geçer (kaçan pas, uzun top). `zone`
 * tacı atacak takımın bakışından; orta koridordaysa top bir kenardan çıkar. Hücum bölgesinde
 * takımın iyi bir uzun taç atanı varsa top ceza sahasına fırlatılabilir.
 *
 * Olaylar (sözleşme › `throwIn`): top atanın eline geçince `throwIn`, kısa bir bekleyişten sonra
 * atışın kendisi aynı oyuncunun `pass` olayı (araya girilirse hedefsiz `pass` ve `interception`),
 * uzun taçta `longThrow`.
 */
function throwIn(c: MatchContext, zone: Zone, keep: boolean): void {
  const lane: 0 | 2 = zone.lane === 1 ? (c.rng.chance(0.5) ? 0 : 2) : zone.lane;
  const at: Zone = { band: zone.band, lane };
  const side = keep ? c.pos : other(c.pos);
  const team = keep ? attacking(c) : defending(c);
  // Top çizgiden çıkar (görsel; seken top da yuvarlanarak gider), atılana kadar oyun durur.
  const fx = zonePoint(at, c.vis.next(), 0.5)[0];
  const out = touchlinePoint(side, fx, lane, true);
  const hold = MODEL.duration.throwHold;
  const wait = c.rng.range(...MODEL.duration.throwIn) - hold;
  if (keep || !lastTouch(c, out, c.t + wait)) {
    if (!c.pendingKick) kickTo(c, BALL_SPEED.pass);
    keyframe(c, out, { phase: "out", holder: -1 });
  }
  advance(c, wait);
  settle(c);
  const best = at.band >= 3 ? longThrower(team) : -1;
  const longOdds = best >= 0 ? longThrowChance(longThrowSkill(team.attrs[best]!), at.band) : 0;
  const long = longOdds > 0 && c.rng.chance(longOdds);
  const thrower = long ? best : pickReceiver(team, at, c.rng);
  const view = {
    phase: long ? ("longThrow" as const) : ("throwIn" as const),
    place: true,
    dead: true,
    restart: true,
    point: touchlinePoint(side, fx, lane),
  };
  if (keep) {
    c.holder = thrower;
    c.zone = at;
    c.quality = 0;
    c.onCounter = false;
    c.counter = 0;
    c.regainWindow = 0;
    c.lossWindow = 0;
    c.beatenWindow = 0;
    c.possessionDribbles = 0;
    keyframe(c, view.point, view);
  } else {
    turnover(c, thrower, at, view);
  }
  // Zaman geçirme (ve kartı) taçtan önce: `throwIn` ile atışı ardışık kalır (3D tekrar eşler).
  wasteTime(c);
  emit(c, "throwIn", c.pos, c.holder);
  advance(c, hold);
  if (long) return longThrow(c);
  const A = attacking(c);
  const receiver = pickReceiver(A, at, c.rng, c.holder);
  kickTo(c, BALL_SPEED.throwIn, c.t);
  if (c.rng.chance(applyOdds(MODEL.throwIn.success, successOdds(c)))) {
    emit(c, "pass", c.pos, c.holder, { target: receiver });
    advance(c, MODEL.duration.throwFlight);
    c.holder = receiver;
    keyframe(c);
    return;
  }
  const interceptor = pickInterceptor(defending(c), mirrorZone(at), c.rng);
  emit(c, "pass", c.pos, c.holder);
  advance(c, MODEL.duration.throwFlight);
  emit(c, "interception", other(c.pos), interceptor);
  turnover(c, interceptor, mirrorZone(at));
}

/**
 * Kaçan pas ya da uzun top taca çıkarken topun yolu (yalnızca görsel; sonucu ve saati etkilemez):
 * top boşluğa değil, çizginin dibindeki takım arkadaşına gider; o kontrol edemez ve top ondan sekip
 * `out` noktasından çıkar (son dokunan pası atan takım: taç rakibin). Önceden top vuranın ayağından
 * çizgiye dümdüz gidiyordu: oyuncu topu durduk yere taca atmış görünüyordu. `before` taç atışının
 * hazırlığının başladığı an. Dönüş: yol yazıldı mı (vuran zaten çizginin dibindeyse ya da top
 * zamanında çıkamayacaksa yazılmaz, top doğrudan çıkar).
 */
function lastTouch(c: MatchContext, out: [number, number], before: number): boolean {
  const kick = c.pendingKick;
  const from = c.keyframes.at(-1);
  if (!kick || kick.at === undefined || !from) return false;
  const T = OUT_TOUCH;
  const run = T.runMin + T.runSpan * c.vis.next();
  const drift = (c.vis.next() - 0.5) * 2 * T.drift;
  const path = Math.hypot(from.x - out[0], from.y - out[1]);
  if (path < run + T.minPass) return false;
  // Pasın yolu üstünde, çizgiden çıkacağı yerin `run` kadar gerisinde; boyuna biraz kayar (top
  // arkadaşa değince yön değiştirir).
  const f = run / path;
  const tx = clamp(out[0] + (from.x - out[0]) * f + drift, 0, PITCH_L);
  const ty = out[1] + (from.y - out[1]) * f;
  const reach = Math.hypot(tx - from.x, ty - from.y) / 10;
  const roll = Math.hypot(out[0] - tx, out[1] - ty) / 10 / T.roll;
  // Uzak kanada giden top zamanında çıkabilsin diye gerekirse daha sert vurulur (en çok `maxSpeed`).
  const room = before - T.margin - roll - kick.at;
  if (room <= 0 || reach / room > T.maxSpeed) return false;
  const speed = Math.max(kick.speed, reach / room);
  const touchAt = kick.at + reach / speed;
  // Arkadaş: dizilişte o noktaya en yakın duran oyuncu (topa yetişebilsin).
  const [rx, ry] =
    c.pos === "home" ? [tx / PITCH_L, ty / PITCH_W] : [1 - tx / PITCH_L, 1 - ty / PITCH_W];
  const receiver = nearestOutfield(attacking(c), rx, ry, c.holder);
  if (receiver < 0) return false;
  kickTo(c, speed, kick.at);
  keyframe(c, [Math.round(tx), Math.round(ty)], { holder: receiver, at: touchAt, stray: true });
  kickTo(c, T.roll, touchAt);
  keyframe(c, out, { phase: "out", holder: -1, at: touchAt + roll });
  return true;
}

/**
 * Uzun taç: top ceza sahasına korner ortası gibi gider; kafaya ulaşma oranı atanın gücüne ve
 * çizgiye uzaklığa bağlı. Ulaşırsa kafa (ya da vole) şutu, ulaşmazsa savunma uzaklaştırır.
 */
function longThrow(c: MatchContext): void {
  const A = attacking(c);
  const D = defending(c);
  const attackAerial = A.attackAerial[zoneKey(BOX)]!;
  const defenceAerial = D.defAerial[zoneKey(OWN_BOX)]!;
  const p = cornerSuccess({
    attackAerial,
    defenceAerial,
    keeper: D.attrs[0]!,
    homeOdds:
      successOdds(c) *
      matchup(c, (s) => aerialEffect(attackAerial, defenceAerial, s)) *
      longThrowOdds(longThrowSkill(A.attrs[c.holder]!), c.zone.band),
  });
  kickTo(c, BALL_SPEED.cross, c.t);
  if (c.rng.chance(p)) {
    const header = pickAerialTarget(A, c.rng, c.holder);
    emit(c, "longThrow", c.pos, c.holder, { target: header });
    advance(c, MODEL.duration.throwFlight);
    c.holder = header;
    c.zone = BOX;
    c.quality = 0;
    const spot = boxPoint(c, c.rng.next(), "air");
    keyframe(c, spot.at);
    return shoot(
      c,
      aerialShotKind(c.rng.next(), A.attrs[header]!, c.cfg.aerialShots, "cornerHeader"),
      1,
      spot,
    );
  }
  emit(c, "longThrow", c.pos, c.holder);
  advance(c, MODEL.duration.throwFlight);
  clearance(c);
}

/** Savunmacı topu kendi kalesine sokar; gol hücum eden takıma yazılır. */
function ownGoal(c: MatchContext, defender: number): void {
  c.lastShot = null;
  emit(c, "ownGoal", other(c.pos), defender);
  scoreGoal(c, defender, null, other(c.pos));
}

/**
 * Gol: skor, moral ve santra. `scorer` golü atan yuva; kendi kalesine golde rakip takımdan
 * (`scorerSide`). Golü kazanan her zaman topa sahip takımdır.
 */
function scoreGoal(c: MatchContext, scorer: number, xg: number | null, scorerSide?: Side): void {
  const A = attacking(c);
  const D = defending(c);
  c.score[c.pos]++;
  // "Erken gol yiyince" senaryosu (paket 2): ilk 20 dakikada yenen gol.
  if (clockSeconds(c) < MODEL.scenarios.earlyGoalBefore * 60) D.concededEarly = true;
  A.morale = moraleAfterGoal(A.morale, true);
  // Kaptan sahadaysa yenen golün moral düşüşü azalır (GAME_DESIGN › Vurucular ve kaptan).
  D.morale = moraleAfterGoal(D.morale, false, concedingRelief(D, c.cfg.captainMaxRelief));
  emit(c, "goal", c.pos, scorer, {
    ...(xg !== null ? { xg } : {}),
    ...(scorerSide ? { playerSide: scorerSide } : {}),
    ...(!scorerSide && c.lastShot ? { difficulty: goalDifficulty(c.lastShot) } : {}),
  });
  // Görsel: top ağlara (şuttan ya da kendi kalesine golde sekmeden).
  kickTo(c, BALL_SPEED.shot, scorerSide || !c.lastShot ? c.t : c.shotAt);
  keyframe(c, toAbs(c.pos, 1 + (GOAL_NET_DEPTH * 10) / PITCH_L, 0.5 + netOffset(c)), {
    phase: "goal",
    holder: -1,
  });
  advance(c, c.rng.range(...MODEL.duration.goal));
  owe(c, MODEL.stoppage.pause.goal);
  settle(c);
  updateScenarios(c);
  // Devrenin son saniyesinde atılan golden sonra santra yok: devre arası / maç sonu gelir.
  if (c.t < c.limit) kickoff(c, other(c.pos));
}

// --- Senaryo taktikleri ve oyuncu değişikliği (GAME_DESIGN › Senaryo taktikleri) ---

const sameInstructions = (a: TeamState["ins"], b: TeamState["ins"]) =>
  ([...new Set([...Object.keys(a), ...Object.keys(b)])] as (keyof TeamState["ins"])[]).every(
    (k) => a[k] === b[k],
  );

/**
 * Senaryoyu günceller (`team.ts` › `activeScenario`: skor, dakika ve eksik oyuncuya göre, öncelikle):
 * senaryonun talimatları asıl talimatların üstüne yazılır, formasyonu varsa diziliş değişir
 * (taktik uyumu o formasyonunki olur). Gol, kırmızı kart ve her maç dakikasında çağrılır. Talimat
 * ya da diziliş gerçekten değişirse `tacticChange` olayı yazılır.
 */
export function updateScenarios(c: MatchContext): void {
  for (const team of [c.teams.home, c.teams.away]) {
    // Canlı taktik değişikliğinden sonra senaryolar kapalı (GAME_DESIGN › Canlı taktik değişikliği).
    // Dakikası gelmiş ama uzun bir adım (penaltı, gol sevinci) yüzünden bekleyen emir de önce gelir.
    if (team.live || team.watched || c.orderDue(team.side)) continue;
    const diff = c.score[team.side] - c.score[other(team.side)];
    const scenario = activeScenario(team, diff, scenarioSeconds(c));
    if (scenario === team.scenario) continue;
    team.scenario = scenario;
    const target =
      scenario === "base"
        ? team.baseIns
        : { ...team.baseIns, ...(team.scenarios?.[scenario] ?? {}) };
    const reshaped = setShape(team, scenario);
    const changed = !sameInstructions(target, team.ins);
    if (changed) {
      setInstructions(team, target);
      c.insChanges.push({ t: c.t, side: team.side, ins: target });
    } else if (reshaped) relayout(team);
    if (reshaped) {
      c.shapeChanges.push({
        t: c.t,
        side: team.side,
        shape: (scenario === "base" ? undefined : team.shapes[scenario]) ?? team.baseShape,
      });
      refreshMarking(c);
    }
    if (changed || reshaped) {
      emit(c, "tacticChange", team.side, null);
      noteTactic(c, team);
    }
  }
}

export function makeSubstitution(
  c: MatchContext,
  team: TeamState,
  slot: number,
  benchIndex: number,
): void {
  const { outId, inId } = substitute(team, slot, benchIndex);
  c.subs.push({ t: c.t, side: team.side, slot, player: team.players[slot]! });
  emitIds(c, "substitution", team.side, inId, outId);
  refreshMarking(c);
  noteTactic(c, team);
  owe(c, MODEL.stoppage.pause.substitution);
}

/**
 * Her maç dakikasında oyuncu değişikliği kararları (en fazla `max` hak):
 * 1. sakat oyuncu hemen çıkar (yerine o mevkiye en uygun yedek),
 * 2. senaryo devredeyse kullanıcının listesi (dakikası gelmişse),
 * 3. 60. dakikadan sonra kondisyonu çok düşen oyuncu (bir hak sakatlık için saklanır).
 * Kırmızı kart gören oyuncunun yerine kimse giremez.
 */
export function manageSubstitutions(c: MatchContext): void {
  const S = MODEL.substitutions;
  // Dakikalar maç saatine göredir (eklenen süre geçen süreyi kaydırır; ilk yarının eklenen süresi
  // 45. dakikadan sayılmaz).
  const clockMinute = Math.floor(scenarioSeconds(c) / 60);
  for (const team of [c.teams.home, c.teams.away]) {
    // Menajer canlı izliyorsa değişiklikleri kendisi yapar (sakat oyuncu dahil).
    if (team.watched) continue;
    const onPitch = (slot: number) => team.sentOffAt[slot] === Infinity;
    for (let slot = 0; slot < team.players.length; slot++) {
      if (!team.injured[slot] || !onPitch(slot) || team.subsUsed >= S.max) continue;
      const b = bestBenchFor(team, slot);
      if (b >= 0) makeSubstitution(c, team, slot, b);
    }
    if (team.scenario !== "base" && !team.live) {
      (team.plans?.[team.scenario] ?? []).forEach((plan, i) => {
        const key = `${team.scenario}:${i}`;
        if (team.plansDone.has(key) || clockMinute < (plan.minute ?? S.scenarioMinute)) return;
        if (team.subsUsed >= S.max) return;
        team.plansDone.add(key);
        const slot = team.players.findIndex((p, k) => p.id === plan.outPlayerId && onPitch(k));
        const b = team.bench.findIndex((p, k) => p.id === plan.inPlayerId && !team.benchUsed[k]);
        if (slot >= 0 && b >= 0) makeSubstitution(c, team, slot, b);
      });
    }
    if (clockMinute >= S.fatigueMinute && team.subsUsed < S.max - S.reserveForInjury) {
      // En yorgun oyuncudan başlanır; mantıklı yedeği olmayan (kaleci, uygun mevkide ya da daha
      // iyi yedek yok) atlanır.
      const tired = [...team.players.keys()]
        .filter((k) => onPitch(k) && team.condition[k]! < S.fatigueBelow)
        .sort((a, b) => team.condition[a]! - team.condition[b]! || a - b);
      for (const slot of tired) {
        const b = fatigueBenchFor(team, slot);
        if (b < 0) continue;
        makeSubstitution(c, team, slot, b);
        break;
      }
    }
  }
}

// --- Kart ve sakatlık ---

/**
 * Faul yapan oyuncuya kart: ikinci sarı ya da doğrudan kırmızı oyundan atılır. Dönüş: kart çıktı mı
 * (kavganın kıvılcımı).
 */
function book(c: MatchContext, team: TeamState, slot: number, extra = 1): boolean {
  const D = MODEL.discipline;
  // Sert oynayan takımın faulleri daha çok kartla biter; derbide bütün kartlar artar.
  // Dikkatli oynayan takımda kartı olan oyuncu faulden kart görmez (GAME_DESIGN › Sertlik).
  const card =
    aggressionCard(team.opt.aggression, strength(c)) *
    c.cfg.cardMultiplier *
    extra *
    (team.booked[slot] ? carefulBooked(team.opt.aggression, strength(c)) : 1);
  if (c.rng.chance(D.straightRed * card)) {
    sendOffPlayer(c, team, slot);
    return true;
  }
  if (!c.rng.chance(D.yellow * (team.booked[slot] ? D.bookedCaution : 1) * card)) return false;
  caution(c, team, slot);
  return true;
}

/**
 * Kavga (GAME_DESIGN › Derbiler › Kavga): kartla biten faul kıvılcımdır. Maç başına olasılık
 * girdiden (`cfg.brawl.chance`, sunucu gerginlikten hesaplar) ortalama kıvılcım sayısına bölünür;
 * maçta en çok bir kavga. Başlatan, faulü yapanla faule uğrayan arasından soğukkanlılığı düşük
 * olan (ağırlıklı seçim); oyundan atılmış olan başlatamaz. Kavga sürer (oyuncular itişir), sonra
 * kartlar: başlatana `redChance` ile doğrudan kırmızı, yoksa sarı; karşısındakine sarı; toplam
 * `minCards`–`maxCards` olana dek sahadaki başka saha oyuncularına sarı (ikinci sarı kırmızıdır).
 * Girdide kavga ayarı yoksa rastgele sayı tüketmez: maç birebir aynı kalır.
 */
function brawl(c: MatchContext, fouler: number): void {
  const B = c.cfg.brawl;
  if (!B || B.chance <= 0 || c.brawls.length > 0) return;
  if (!c.rng.chance(B.chance / MODEL.brawl.sparksPerMatch)) return;
  const F = defending(c);
  const V = attacking(c);
  const victim = c.holder;
  const on = (team: TeamState, slot: number) => team.sentOffAt[slot] === Infinity;
  // Soğukkanlılığı düşük olan daha çok başlatır (1–20 ölçeği: ağırlık 21 − soğukkanlılık). Kaleci
  // kavgaya karışmaz: başlatmaz, kart görmez (kalesiz kalan takım olmaz).
  const temper = (team: TeamState, slot: number) =>
    slot !== 0 && on(team, slot) ? 21 - team.attrs[slot]!.mental.composure : 0;
  const wF = temper(F, fouler);
  const wV = temper(V, victim);
  if (wF + wV <= 0) return;
  const fromFouler = c.rng.chance(wF / (wF + wV));
  const [inst, instSlot, opp, oppSlot] = fromFouler
    ? [F, fouler, V, victim]
    : [V, victim, F, fouler];
  const t0 = c.t;
  emit(c, "brawl", inst.side, instSlot, { target: oppSlot, targetSide: opp.side });
  advance(c, c.rng.range(...MODEL.brawl.duration));
  owe(c, MODEL.stoppage.pause.brawl);

  const total = c.rng.int(B.minCards, B.maxCards);
  const idx = (team: TeamState, slot: number) => (team.side === "home" ? 0 : 11) + slot;
  const booked = [idx(inst, instSlot)];
  if (c.rng.chance(B.redChance)) sendOffPlayer(c, inst, instSlot);
  else caution(c, inst, instSlot);
  if (booked.length < total && oppSlot !== 0 && on(opp, oppSlot)) {
    booked.push(idx(opp, oppSlot));
    caution(c, opp, oppSlot);
  }
  while (booked.length < total) {
    // Sahadaki öteki saha oyuncularından (kaleci karışmaz), iki takımdan.
    const pool: [TeamState, number][] = [];
    for (const team of [c.teams.home, c.teams.away]) {
      for (let slot = 1; slot < team.players.length; slot++) {
        if (on(team, slot) && !booked.includes(idx(team, slot))) pool.push([team, slot]);
      }
    }
    if (pool.length === 0) break;
    const [team, slot] = c.rng.pick(pool);
    booked.push(idx(team, slot));
    caution(c, team, slot);
  }
  const parties = [idx(inst, instSlot), idx(opp, oppSlot)];
  c.brawls.push({ t0, t1: c.t, players: [...new Set([...parties, ...booked])] });
}

/** Sarı kart; ikinci sarıda oyuncu oyundan atılır. */
function caution(c: MatchContext, team: TeamState, slot: number): void {
  emit(c, "yellowCard", team.side, slot);
  owe(c, MODEL.stoppage.pause.yellowCard);
  if (team.booked[slot]) return sendOffPlayer(c, team, slot);
  team.booked[slot] = true;
}

function sendOffPlayer(c: MatchContext, team: TeamState, slot: number): void {
  emit(c, "redCard", team.side, slot);
  owe(c, MODEL.stoppage.pause.redCard);
  sendOff(team, slot, c.t);
  refreshMarking(c);
  noteTactic(c, team);
  // "10 kişi kalınca" senaryosu (paket 2) hemen devreye girer.
  updateScenarios(c);
}

/**
 * Sakatlık: yorgun oyuncuda olasılık artar; iyi kondisyoneri olan takımda azalır. Oyuncu değişikliği gelene kadar sakat oyuncu düşük
 * kondisyonla oynamaya devam eder; kaç maç yok olduğu sonuca yazılır.
 */
function injure(c: MatchContext, team: TeamState, slot: number, base: number): void {
  // Kondisyoner: takımın sakatlık riski çarpanı (antrenörsüz 1, sonuç birebir aynı).
  const p = base * (1 + tiredness(team.condition[slot]!)) * team.injuryRisk;
  if (!c.rng.chance(p)) return;
  const I = MODEL.injury;
  emit(c, "injury", team.side, slot);
  owe(c, MODEL.stoppage.pause.injury);
  team.condition[slot] = Math.min(team.condition[slot]!, I.conditionAfter);
  refreshTeam(team);
  team.injured[slot] = true;
  c.injuries.push({
    side: team.side,
    playerId: team.players[slot]!.id,
    minute: eventMinute(c.periods[c.periods.length - 1]!, c.t).minute,
    matches: c.rng.weighted(I.matches, I.weights),
  });
}

/** `deflection`: kornerden önce topun kale çizgisinin dışına gidişi (yalnızca görsel; blok). */
function corner(c: MatchContext, deflection?: (lane: 0 | 2) => void, side?: 0 | 2 | null): void {
  const A = attacking(c);
  c.stats.corners[c.pos]++;
  // Korner topun çıktığı yandan kullanılır (orta kanattan, şut kalenin o yarısından); belli
  // değilse yazı tura. Sayı her durumda çekilir: rastgele sayı akışı değişmez.
  const coin: 0 | 2 = c.rng.chance(0.5) ? 0 : 2;
  const lane = side ?? coin;
  deflection?.(lane);
  c.zone = { band: 4, lane };
  c.quality = 0;
  // Korneri seçilen kornerci, yoksa sahadaki en iyi ortacı kullanır (paket 2).
  c.holder = setPieceTaker(A, "corner");
  keyframe(c, cornerPoint(c.pos, lane), { phase: "corner", place: true });
  emit(c, "corner", c.pos, c.holder);
  advance(c, c.rng.range(...MODEL.duration.corner));
  settle(c);
  const routine = A.sp.corners;
  if (routine === "short" || routine === "edgeOfBox") return groundCorner(c, routine);
  setPieceDelivery(c, true);
}

/**
 * Korner ya da kanattan serbest vuruş: top ceza sahasına havadan gönderilir. Kornerde talimatlar
 * (yakın / uzak direk, rakibin alan / adam savunması, ileride adam) ortayı ve kafa vuruşunu etkiler.
 */
function setPieceDelivery(c: MatchContext, isCorner: boolean): void {
  const A = attacking(c);
  const D = defending(c);
  const attackAerial = A.attackAerial[zoneKey(BOX)]!;
  const defenceAerial = D.defAerial[zoneKey(OWN_BOX)]!;
  const routine = isCorner ? A.sp.corners : "mixed";
  const defense = isCorner ? D.sp.cornerDefense : "mixed";
  const p = cornerSuccess({
    attackAerial,
    defenceAerial,
    keeper: D.attrs[0]!,
    homeOdds:
      successOdds(c) *
      matchup(c, (s) => aerialEffect(attackAerial, defenceAerial, s)) *
      takerOdds(A.attrs[c.holder]!) *
      (isCorner
        ? aerialCornerOdds(
            {
              routine,
              defense,
              leaveForward: D.sp.leaveForward,
              aerialEdge: attackAerial - defenceAerial,
              keeperClaim: keeperClaim(D.attrs[0]!) - MODEL.pivot.keeper,
            },
            strength(c),
          )
        : 1),
  });
  kickTo(c, BALL_SPEED.cross);
  if (c.rng.chance(p)) {
    const header = pickAerialTarget(A, c.rng, c.holder);
    emit(c, "cross", c.pos, c.holder, { target: header });
    c.holder = header;
    c.zone = BOX;
    c.quality = 0;
    const spot = boxPoint(c, c.rng.next(), "air");
    keyframe(c, spot.at);
    const kind = aerialShotKind(c.rng.next(), A.attrs[header]!, c.cfg.aerialShots, "cornerHeader");
    // Korner talimatlarının xG çarpanı yalnızca kafaya: vole ve rövaşata tekniğe bağlı.
    return shoot(
      c,
      kind,
      kind === "cornerHeader" ? cornerHeaderXg(routine, defense, strength(c)) : 1,
      spot,
    );
  }
  emit(c, "cross", c.pos, c.holder);
  if (clearance(c) && isCorner) cornerCounter(c);
}

/**
 * Kısa korner (yakındaki arkadaşa pas; oyun son bantta açık oyunla sürer) ya da ceza yayına geri pas
 * (ilk vuruşla şut). Kesilirse top rakipte.
 */
function groundCorner(c: MatchContext, routine: "short" | "edgeOfBox"): void {
  const A = attacking(c);
  const D = defending(c);
  const to: Zone = routine === "short" ? { band: 4, lane: c.zone.lane } : { band: 3, lane: 1 };
  const p = groundCornerChance(
    routine,
    A.attrs[c.holder]!,
    D.sp.cornerDefense,
    D.sp.leaveForward,
    successOdds(c),
    strength(c),
  );
  kickTo(c, BALL_SPEED.pass, c.t);
  if (c.rng.chance(p)) {
    const receiver = pickReceiver(A, to, c.rng, c.holder);
    emit(c, "pass", c.pos, c.holder, { target: receiver });
    advance(c, 2);
    c.holder = receiver;
    c.zone = to;
    c.quality = 0;
    // Ceza yayında boştaki oyuncu ilk vuruşla vurur (iyi pozisyon); kısa kornerde oyun sürer.
    if (routine === "edgeOfBox") {
      c.quality = 1;
      const [x, y] = rangeSpot(to, c.rng.next(), c.rng.next());
      const spot: ShotSpot = { x, y, at: toAbs(c.pos, x, y) };
      keyframe(c, spot.at);
      return shoot(c, "foot", 1, spot);
    }
    keyframe(c);
    return;
  }
  const interceptor = pickInterceptor(D, mirrorZone(to), c.rng, mirrorZone(c.zone));
  emit(c, "pass", c.pos, c.holder);
  advance(c, 1);
  c.zone = to;
  emit(c, "interception", other(c.pos), interceptor);
  turnover(c, interceptor, mirrorZone(to));
  cornerCounter(c);
}

/**
 * Kornerden sonra top savunan takıma geçti (şimdi topa sahip): ileride adam bıraktıysa kontraya
 * çıkabilir. Yalnızca talimat seçiliyse rastgele sayı tüketir.
 */
function cornerCounter(c: MatchContext): void {
  const chance = leaveCounterChance(attacking(c).sp.leaveForward, strength(c));
  if (chance > 0 && c.rng.chance(chance)) {
    c.counter = Math.max(c.counter, MODEL.counters.counterActions);
  }
}

// --- Şut ---

/**
 * Şut; `xgFactor` duran top talimatlarının xG oran çarpanı (yoksa 1). `spot`: topun ayağa (ya da
 * kafaya) geldiği yer (bkz. `arrive`, `meetBall`); şut oradan çekilir ve xG o yerin uzaklığına ve
 * açısına bağlıdır. Yoksa (duran top, taçtan gelen top) bölgede bir nokta çekilir. `pressure`:
 * vuranın üstündeki baskı; dibinde rakip varsa şut kötü çıkar ve daha çok bloklanır.
 */
function shoot(
  c: MatchContext,
  kind: ShotKind,
  xgFactor = 1,
  spot?: ShotSpot,
  pressure?: PressureLevel,
): void {
  // Baskı yalnızca açık oyunda ayağa gelen topta sayılır; ötekilerin savunması kendi kuralında.
  const press = pressure === undefined ? null : pressureShot(pressure);
  const A = attacking(c);
  const D = defending(c);
  const shooter = c.holder;
  const attributes = A.attrs[shooter]!;
  const defPositioning = D.defPositioning[zoneKey(mirrorZone(c.zone))]!;
  // Şut noktası: penaltı noktası ya da bölgenin içinde bir nokta (xG ve zorluk puanı için).
  const [sx, sy] =
    kind === "penalty"
      ? PENALTY_SPOT
      : spot
        ? [spot.x, spot.y]
        : inBox(c.zone)
          ? boxSpot(c.rng.next())
          : rangeSpot(c.zone, c.rng.next(), c.rng.next());
  // Ceza sahasında xG vuruşun gerçek yerinden; havadan gelen topta ortalaması 1 olan çarpanla.
  const aerial = kind !== "foot" && kind !== "freeKick";
  const geometry =
    kind === "penalty"
      ? 1
      : !inBox(c.zone)
        ? geometryFactor(c.zone, sx, sy)
        : aerial
          ? airGeometry(sx, sy)
          : spotGeometry(sx, sy);
  keyframe(
    c,
    spot ? spot.at : toAbs(c.pos, sx, sy),
    kind === "penalty" || kind === "freeKick" ? { phase: kind, place: true } : {},
  );
  c.shotAt = c.t;
  // Karşı karşıya: ceza sahasında net pozisyondan ayak şutu (kalecinin çıkışı da belirleyici).
  const oneOnOne = kind === "foot" && c.quality === 2 && inBox(c.zone);
  const xg = shotXg({
    kind,
    zone: c.zone,
    quality: c.quality,
    shooter: attributes,
    defPositioning,
    geometry,
    xgMultiplier:
      c.cfg.xgMultiplier *
      xgFactor *
      (press?.xg ?? 1) *
      // Gördüğün yerde vur (paket 3): uzaktan şut şutçuya ve rakibin kalabalığına duyarlı.
      (kind === "foot"
        ? earlyShotXg(
            A.ps.shooting,
            inBox(c.zone),
            attributes.technical.shooting,
            D.ins.mentality,
            strength(c),
          )
        : 1) *
      (kind === "header" || kind === "cornerHeader"
        ? matchup(c, (s) =>
            aerialEffect(aerialSkill(attributes), D.defAerial[zoneKey(OWN_BOX)]!, s),
          )
        : 1),
  });
  c.quality = 0;
  c.lastShot = { kind, x: sx, y: sy, xg, dribbles: c.possessionDribbles };
  c.stats.shots[c.pos]++;
  c.stats.xg[c.pos] = Math.round((c.stats.xg[c.pos] + xg) * 1000) / 1000;
  emit(c, "shot", c.pos, shooter, { xg, shotKind: publicShotKind(kind) });
  advance(c, 1);

  const o = shotOutcome({
    xg,
    kind,
    zone: c.zone,
    shooter: attributes,
    defPositioning,
    keeper: D.attrs[0]!,
    oneOnOne,
    blockFactor: press?.block ?? 1,
    homeOdds: successOdds(c),
  });
  if (c.rng.chance(o.block)) {
    const blocker = pickInterceptor(D, mirrorZone(c.zone), c.rng);
    if (inBox(c.zone) && c.rng.chance(ownGoalChance(D.attrs[blocker]!))) {
      return ownGoal(c, blocker);
    }
    emit(c, "block", other(c.pos), blocker);
    kickTo(c, BALL_SPEED.shot, c.shotAt);
    // Top şut çizgisinde savunmacıya çarpar, oradan seker (yalnızca görsel: `c.vis`).
    const u = c.vis.next();
    const v = c.vis.next();
    const w = c.vis.next();
    const block = { shooter: c.pos, d: 1.2 + 2.3 * u, z: 0.2 + 0.8 * v };
    if (c.rng.chance(MODEL.restart.blockCorner)) {
      return corner(
        c,
        (lane) => keyframe(c, blockOutPoint(c.pos, lane, w), { phase: "out", holder: -1, block }),
        shotSide(c),
      );
    }
    return turnover(c, blocker, mirrorZone(c.zone), {
      block: { ...block, back: { r: 3 + 5 * v, spread: (w - 0.5) * 3 } },
    });
  }
  if (c.rng.chance(o.goal)) {
    c.stats.shotsOnTarget[c.pos]++;
    return scoreGoal(c, shooter, xg);
  }
  if (c.rng.chance(o.onTarget)) {
    c.stats.shotsOnTarget[c.pos]++;
    if (c.rng.chance(keeperErrorChance(D.attrs[0]!))) {
      emit(c, "keeperError", other(c.pos), 0);
      return scoreGoal(c, shooter, xg);
    }
    emit(c, "save", other(c.pos), 0);
    kickTo(c, BALL_SPEED.shot, c.shotAt);
    keyframe(c, toAbs(other(c.pos), 0.03, 0.5 - netOffset(c)), { side: other(c.pos), holder: 0 });
    advance(c, 1);
    if (c.rng.chance(MODEL.restart.saveCorner)) return corner(c, undefined, shotSide(c));
    return keeperBall(c);
  }
  // Direk (GAME_DESIGN › Direk): kaçan şutların bir kısmı yan direğe ya da üst direğe çarpar.
  // Görsel rastgelelikten seçilir: sonuç, istatistik ve sıradaki olaylar değişmez.
  const hit = c.vis.next();
  const woodwork: Woodwork | null =
    hit >= MODEL.woodwork.chance
      ? null
      : hit < MODEL.woodwork.chance * MODEL.woodwork.barShare
        ? "bar"
        : "post";
  emit(c, "miss", c.pos, shooter, woodwork ? { woodwork } : {});
  kickTo(c, BALL_SPEED.shot, c.shotAt);
  // Top kale çizgisinin dışına çıkar (direğe çarptıysa oradan sekerek); ardından aut.
  const outFy = (c.lastShot?.y ?? 0.5) >= 0.5 ? 0.6 : 0.4;
  keyframe(c, missOutPoint(c.pos, outFy), {
    phase: "out",
    holder: -1,
    ...(woodwork ? { via: woodworkPoint(c.pos, woodwork, outFy, c.vis.next()) } : {}),
  });
  const outAt = c.t;
  advance(c, c.rng.range(...MODEL.duration.miss));
  settle(c);
  keeperBall(c, { outAt, outFy });
}
