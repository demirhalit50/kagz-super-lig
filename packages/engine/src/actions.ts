import type { Side } from "@kagz/shared";
import {
  actionDuration,
  advance,
  attacking,
  defending,
  emit,
  keyframe,
  successOdds,
  other,
  type MatchContext,
} from "./context";
import { moraleAfterGoal } from "./condition";
import { MODEL } from "./model";
import {
  cornerSuccess,
  crossSuccess,
  dribbleSuccess,
  foulChance,
  longBallBehindChance,
  longBallSuccess,
  passDirection,
  passSuccess,
  shotOutcome,
  shotXg,
  touchLoss,
  type ShotKind,
} from "./modifiers";
import { cornerPoint, PITCH_L, PITCH_W } from "./positions";
import { chooseAction } from "./selector";
import { pickAerialTarget, pickDefender, pickReceiver } from "./team";
import { inBox, isWide, mirrorZone, zoneKey, type Band, type Lane, type Zone } from "./zones";

/**
 * Aksiyonlar: seçilen olayın sonucunu belirler, olayları ve topun konumunu kaydeder.
 *
 * Top el değiştirmesi ("kayıp") üç yoldan olur: pas/uzun top/ortanın araya girilmesi
 * (`interception`), çalımın kesilmesi ve pası alan oyuncunun baskı altında topu kaybetmesi
 * (`tackle`). Kaybedilen ikili mücadele faulle de bitebilir (ceza sahası içinde hariç).
 */

const BOX: Zone = { band: 4, lane: 1 };
const OWN_BOX: Zone = { band: 0, lane: 1 };

/** Topu yeni takıma verir. `zone` yeni takımın bakışındandır. */
function turnover(c: MatchContext, newHolder: number, zone: Zone): void {
  c.pos = other(c.pos);
  c.holder = newHolder;
  c.zone = zone;
  c.quality = 0;
  keyframe(c);
}

/** Kaleci topu alır (aut, kurtarış): savunan takımın kalecisi, kendi ceza sahasında. */
const keeperBall = (c: MatchContext) => turnover(c, 0, OWN_BOX);

/** Pasın gideceği koridor: genişlik talimatı kanatları, mevcut koridor süreklilik kazanır. */
function pickLane(c: MatchContext, current: Lane): Lane {
  const wide = 1 + 0.2 * (attacking(c).ins.width - 3);
  const w = [wide, 1.2, wide];
  w[current] = w[current]! * 1.6;
  return c.rng.weighted([0, 1, 2] as const, w);
}

export function kickoff(c: MatchContext, side: Side): void {
  c.pos = side;
  c.zone = { band: 2, lane: 1 };
  c.quality = 0;
  c.holder = pickReceiver(attacking(c), c.zone, c.rng);
  keyframe(c, [PITCH_L / 2, PITCH_W / 2]);
  emit(c, "kickoff", side, c.holder);
  advance(c, 2);
}

/** Maçın bir adımı: topa sahip oyuncu için bir aksiyon seçilir ve oynanır. */
export function step(c: MatchContext): void {
  const A = attacking(c);
  const action = chooseAction(
    {
      zone: c.zone,
      quality: c.quality,
      player: A.attrs[c.holder]!,
      role: A.bias[c.holder]!,
      ins: A.ins,
      isKeeper: c.holder === 0,
    },
    c.rng,
  );
  switch (action) {
    case "pass":
      return pass(c);
    case "longBall":
      return longBall(c);
    case "dribble":
      return dribble(c);
    case "cross":
      return cross(c);
    case "shot":
      return shoot(c, "foot");
  }
}

// --- Pas ---

function pass(c: MatchContext): void {
  const A = attacking(c);
  const D = defending(c);
  const from = c.zone;
  let to: Zone;
  if (from.band === 4) {
    // Son bantta pas: ceza sahasına geri çevrim / yan pas ya da hücum bandına geri.
    const intoBox = MODEL.direction.intoBox[isWide(from.lane) ? 1 : 0];
    to = c.rng.chance(intoBox) ? BOX : { band: 3, lane: pickLane(c, from.lane) };
  } else {
    const dir = passDirection(from.band, A.ins, A.bias[c.holder]!);
    const r = c.rng.next();
    const band =
      r < dir.forward ? from.band + 1 : r < dir.forward + dir.back ? from.band - 1 : from.band;
    to = { band: band as Band, lane: pickLane(c, from.lane) };
  }

  const p = passSuccess({
    from: from.band,
    to: to.band,
    passer: A.attrs[c.holder]!,
    pressing: D.ins.pressing,
    defPositioning: D.defPositioning[zoneKey(mirrorZone(to))]!,
    tempo: A.ins.tempo,
    homeOdds: successOdds(c),
  });
  const duration = actionDuration(c);

  if (c.rng.chance(p)) {
    const receiver = pickReceiver(A, to, c.rng, c.holder);
    emit(c, "pass", c.pos, c.holder, { target: receiver });
    advance(c, duration);
    c.holder = receiver;
    // Hücum bandından ya da kanattan ceza sahasına giden pas (ara pas, geri çevrim) iyi pozisyon.
    c.quality = inBox(to) && from.band >= 3 ? 1 : 0;
    c.zone = to;
    keyframe(c);
    receiveUnderPressure(c);
    return;
  }
  const interceptor = pickDefender(D, mirrorZone(to), c.rng);
  emit(c, "pass", c.pos, c.holder);
  advance(c, duration * 0.6);
  c.zone = to;
  emit(c, "interception", other(c.pos), interceptor);
  turnover(c, interceptor, mirrorZone(to));
}

function longBall(c: MatchContext): void {
  const A = attacking(c);
  const D = defending(c);
  let band = Math.min(4, c.zone.band + 2) as Band;
  if (band < 4 && c.rng.chance(longBallBehindChance(D.ins.defensiveLine))) {
    band = (band + 1) as Band;
  }
  const to: Zone = { band, lane: pickLane(c, c.zone.lane) };
  const p = longBallSuccess({
    to: band,
    passer: A.attrs[c.holder]!,
    receiverAerial: A.attackAerial[zoneKey(to)]!,
    defenderAerial: D.defAerial[zoneKey(mirrorZone(to))]!,
    defensiveLine: D.ins.defensiveLine,
    homeOdds: successOdds(c),
  });
  const duration = actionDuration(c) + MODEL.duration.longBallExtra;

  if (c.rng.chance(p)) {
    const receiver = pickReceiver(A, to, c.rng, c.holder);
    emit(c, "longBall", c.pos, c.holder, { target: receiver });
    advance(c, duration);
    c.holder = receiver;
    c.quality = inBox(to) ? 1 : 0;
    c.zone = to;
    keyframe(c);
    receiveUnderPressure(c);
    return;
  }
  const winner = pickDefender(D, mirrorZone(to), c.rng);
  emit(c, "longBall", c.pos, c.holder);
  advance(c, duration);
  c.zone = to;
  emit(c, "interception", other(c.pos), winner);
  turnover(c, winner, mirrorZone(to));
}

/** Pası alan oyuncu baskı altında topu kaybedebilir (top kontrolü ↔ pres). */
function receiveUnderPressure(c: MatchContext): void {
  const A = attacking(c);
  const D = defending(c);
  if (!c.rng.chance(touchLoss(c.zone.band, A.attrs[c.holder]!, D.ins.pressing))) {
    return;
  }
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
    pressing: D.ins.pressing,
    homeOdds: successOdds(c),
  });
  if (!c.rng.chance(p)) return loseDuel(c, defender);

  emit(c, "dribble", c.pos, c.holder, { target: defender, targetSide: other(c.pos) });
  advance(c, actionDuration(c));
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
  keyframe(c);
}

/** Topa sahip oyuncu ikili mücadeleyi kaybetti: faul ya da top kaybı. */
function loseDuel(c: MatchContext, defender: number): void {
  const D = defending(c);
  const p = foulChance({
    zone: c.zone,
    defender: D.attrs[defender]!,
    defenderRole: D.bias[defender]!,
    pressing: D.ins.pressing,
  });
  if (c.rng.chance(p)) return foul(c, defender);
  emit(c, "tackle", other(c.pos), defender, { target: c.holder, targetSide: c.pos });
  advance(c, actionDuration(c) * 0.5);
  turnover(c, defender, mirrorZone(c.zone));
}

function foul(c: MatchContext, defender: number): void {
  const fouler = other(c.pos);
  c.stats.fouls[fouler]++;
  emit(c, "foul", fouler, defender, { target: c.holder, targetSide: c.pos });
  advance(c, c.rng.range(...MODEL.duration.foul));
  emit(c, "freeKick", c.pos, c.holder);
  c.quality = 0;
  const z = c.zone;
  if (z.band === 3 && z.lane === 1 && c.rng.chance(MODEL.restart.freeKickShot)) {
    return shoot(c, "freeKick");
  }
  if (z.band >= 3 && isWide(z.lane) && c.rng.chance(MODEL.restart.freeKickCross)) {
    return setPieceDelivery(c);
  }
  keyframe(c);
}

// --- Orta ve duran toplar ---

function cross(c: MatchContext): void {
  const A = attacking(c);
  const D = defending(c);
  const p = crossSuccess({
    band: c.zone.band,
    crosser: A.attrs[c.holder]!,
    attackAerial: A.attackAerial[zoneKey(BOX)]!,
    defenceAerial: D.defAerial[zoneKey(OWN_BOX)]!,
    keeper: D.attrs[0]!.goalkeeping,
    homeOdds: successOdds(c),
  });
  if (c.rng.chance(p)) {
    const target = pickAerialTarget(A, c.rng, c.holder);
    emit(c, "cross", c.pos, c.holder, { target });
    advance(c, 2);
    c.holder = target;
    c.zone = BOX;
    c.quality = 0;
    keyframe(c);
    return shoot(c, c.rng.chance(MODEL.cross.volley) ? "volley" : "header");
  }
  emit(c, "cross", c.pos, c.holder);
  advance(c, 2);
  if (c.rng.chance(MODEL.restart.crossCorner)) return corner(c);
  clearance(c);
}

/** Savunma topu ceza sahasından uzaklaştırır. */
function clearance(c: MatchContext): void {
  const clearer = pickDefender(defending(c), OWN_BOX, c.rng);
  c.zone = BOX;
  emit(c, "interception", other(c.pos), clearer);
  turnover(c, clearer, OWN_BOX);
}

function corner(c: MatchContext): void {
  c.stats.corners[c.pos]++;
  const lane = c.rng.chance(0.5) ? 0 : 2;
  c.zone = { band: 4, lane };
  c.quality = 0;
  c.holder = pickReceiver(attacking(c), c.zone, c.rng);
  keyframe(c, cornerPoint(c.pos, lane));
  emit(c, "corner", c.pos, c.holder);
  advance(c, c.rng.range(...MODEL.duration.corner));
  setPieceDelivery(c);
}

/** Korner ya da kanattan serbest vuruş: top ceza sahasına havadan gönderilir. */
function setPieceDelivery(c: MatchContext): void {
  const A = attacking(c);
  const D = defending(c);
  const p = cornerSuccess({
    attackAerial: A.attackAerial[zoneKey(BOX)]!,
    defenceAerial: D.defAerial[zoneKey(OWN_BOX)]!,
    keeper: D.attrs[0]!.goalkeeping,
    homeOdds: successOdds(c),
  });
  if (c.rng.chance(p)) {
    const header = pickAerialTarget(A, c.rng, c.holder);
    emit(c, "cross", c.pos, c.holder, { target: header });
    c.holder = header;
    c.zone = BOX;
    c.quality = 0;
    keyframe(c);
    return shoot(c, "cornerHeader");
  }
  emit(c, "cross", c.pos, c.holder);
  clearance(c);
}

// --- Şut ---

function shoot(c: MatchContext, kind: ShotKind): void {
  const A = attacking(c);
  const D = defending(c);
  const shooter = c.holder;
  const attributes = A.attrs[shooter]!;
  const defPositioning = D.defPositioning[zoneKey(mirrorZone(c.zone))]!;
  const xg = shotXg({
    kind,
    zone: c.zone,
    quality: c.quality,
    shooter: attributes,
    defPositioning,
    xgMultiplier: c.cfg.xgMultiplier,
  });
  c.quality = 0;
  c.stats.shots[c.pos]++;
  c.stats.xg[c.pos] = Math.round((c.stats.xg[c.pos] + xg) * 1000) / 1000;
  emit(c, "shot", c.pos, shooter, { xg });
  advance(c, 1);

  const o = shotOutcome({
    xg,
    kind,
    zone: c.zone,
    shooter: attributes,
    defPositioning,
    keeper: D.attrs[0]!.goalkeeping,
    homeOdds: successOdds(c),
  });
  if (c.rng.chance(o.block)) {
    const blocker = pickDefender(D, mirrorZone(c.zone), c.rng);
    emit(c, "block", other(c.pos), blocker);
    if (c.rng.chance(MODEL.restart.blockCorner)) return corner(c);
    return turnover(c, blocker, mirrorZone(c.zone));
  }
  if (c.rng.chance(o.goal)) {
    c.score[c.pos]++;
    A.morale = moraleAfterGoal(A.morale, true);
    D.morale = moraleAfterGoal(D.morale, false);
    c.stats.shotsOnTarget[c.pos]++;
    emit(c, "goal", c.pos, shooter, { xg });
    advance(c, c.rng.range(...MODEL.duration.goal));
    // Devrenin son saniyesinde atılan golden sonra santra yok: devre arası / maç sonu gelir.
    if (c.t < c.limit) kickoff(c, other(c.pos));
    return;
  }
  if (c.rng.chance(o.onTarget)) {
    c.stats.shotsOnTarget[c.pos]++;
    emit(c, "save", other(c.pos), 0);
    advance(c, 1);
    if (c.rng.chance(MODEL.restart.saveCorner)) return corner(c);
    return keeperBall(c);
  }
  emit(c, "miss", c.pos, shooter);
  advance(c, c.rng.range(...MODEL.duration.miss));
  keeperBall(c);
}
