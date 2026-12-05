import type { Attributes, SetPieceOptions, TeamInstructions } from "@kagz/shared";
import { MODEL } from "./model";
import { applyOdds, crossSkill, passSkill, scale } from "./modifiers";

/**
 * Duran top talimatları (GAME_DESIGN › Paket 2 ayrıntıları). Saf fonksiyonlar; oran etkileri `s`
 * (EngineConfig.tacticStrength) ile ölçeklenir ve varsayılan seçenekte **tam olarak 1** döner.
 *
 * | Talimat           | Güçlü olduğu durum                                  | Bedeli                                         |
 * | ----------------- | --------------------------------------------------- | ---------------------------------------------- |
 * | Yakın direk       | çıkışı iyi kaleci (top önünden geçer)                | dar açı: kafa xG'si düşük                      |
 * | Uzak direk        | kafa gücü üstünlüğü                                  | kaleci uzun topu alır; havada zayıfsa boşa     |
 * | Kısa              | teknik takım, havada güçlü rakip (açık oyuna döner) | doğrudan gol şansı yok                          |
 * | Ceza yayı         | iyi uzaktan şutçu; alan savunması                   | düşük xG, blok; kesilirse kontra               |
 * | Alan savunması    | havada üstün rakip (alan korunur)                    | boştaki koşucu iyi vurur; kısa ve yay kornerleri |
 * | Adam savunması    | havada zayıf rakip; kısa ve yay kornerleri          | perdelemeyle kaçan koşucu; uzun hücumcu        |
 * | İleride adam bırak| kornerden kontra                                    | ceza sahasında bir eksik                       |
 * | Serbest vuruş: şut| iyi vurucu                                           | baraj, blok, top kaybı                          |
 * | Serbest vuruş: orta| hava hakimiyeti                                     | top kaybı                                      |
 */

const P = MODEL.setPieces;
const k = (coefficient: number, s: number) => coefficient * s;

/** Motorun kendi varsayılanları (shared `DEFAULT_SET_PIECE_OPTIONS` ile aynı; test karşılaştırır). */
export const NO_SET_PIECES: SetPieceOptions = {
  corners: "mixed",
  cornerDefense: "mixed",
  leaveForward: false,
  freeKicks: "mixed",
};

/** Talimatlardaki duran top seçenekleri; verilmeyen alan varsayılandır. */
export function setPiecesOf(ins: Partial<TeamInstructions>): SetPieceOptions {
  return {
    corners: ins.corners ?? NO_SET_PIECES.corners,
    cornerDefense: ins.cornerDefense ?? NO_SET_PIECES.cornerDefense,
    leaveForward: ins.leaveForward ?? NO_SET_PIECES.leaveForward,
    freeKicks: ins.freeKicks ?? NO_SET_PIECES.freeKicks,
  };
}

// --- Vurucu ---

/**
 * Havadan duran top ortasının (korner, kanattan serbest vuruş) başarı oranı çarpanı: vurucunun orta
 * becerisi, motorun seçtiği vurucunun ortalamasına (`takerPivot`) göre.
 */
export const takerOdds = (taker: Attributes): number =>
  scale(crossSkill(taker) - P.takerPivot, P.takerSkill);

// --- Uzun taç (GAME_DESIGN › Taç) ---

const T = MODEL.throwIn;

/**
 * Hücum bölgesinde kazanılan taçta uzun taç denenme olasılığı: takımın en iyi uzun taç atanının
 * gücüne (`longThrowSkill`) ve çizgiye yakınlığa göre (son bant tam, hücum bandı daha az).
 */
export function longThrowChance(skill: number, band: number): number {
  const base = Math.min(T.longMax, Math.max(0, (skill - T.longPivot) * T.longPerPoint));
  return band >= 4 ? base : band === 3 ? base * T.longFarFactor : 0;
}

/** Uzun taçla gelen topun kafaya ulaşma oranı çarpanı (korner ortasının oranına göre). */
export const longThrowOdds = (skill: number, band: number): number =>
  T.longOdds * scale(skill - T.longSkillPivot, T.longSkill) * (band >= 4 ? 1 : T.longFarOdds);

// --- Korner: havadan (karışık, yakın direk, uzak direk) ---

export interface AerialCornerInput {
  /** Hücum eden takımın korner talimatı ve savunan takımın korner savunması. */
  routine: SetPieceOptions["corners"];
  defense: SetPieceOptions["cornerDefense"];
  /** Savunan takım ileride adam bırakıyor mu. */
  leaveForward: boolean;
  /** Ceza sahasında hücumcuların kafa gücü − savunmacılarınki (1–20 ölçeğinde fark). */
  aerialEdge: number;
  /** Savunan kalecinin çıkış becerisinin merkezden (13) farkı. */
  keeperClaim: number;
}

/** Havadan kornerin (ortanın bir arkadaşa ulaşması) hücum eden lehine oran çarpanı. */
export function aerialCornerOdds(i: AerialCornerInput, s: number): number {
  let m = 1;
  if (i.routine === "nearPost") {
    // Top kalecinin önünden geçer: kalecinin çıkışı (`MODEL.corner.keeperClaim`) etkisizleşir.
    m *=
      scale(1, k(P.nearReach, s)) *
      scale(i.keeperClaim, k(MODEL.corner.keeperClaim * P.nearKeeper, s));
  } else if (i.routine === "farPost") {
    m *=
      scale(i.aerialEdge, k(P.farAerial, s)) *
      scale(-i.keeperClaim, k(P.farKeeper, s)) *
      scale(-1, k(P.farCost, s));
  }
  if (i.defense === "zone") {
    m *= scale(-1, k(P.zoneAerial, s)) * scale(-i.aerialEdge, k(P.zoneEdge, s));
  } else if (i.defense === "man") {
    m *= scale(i.aerialEdge, k(P.manEdge, s)) * scale(1, k(P.manSlip, s));
  }
  if (i.leaveForward) m *= scale(1, k(P.leaveCost, s));
  return m;
}

/** Havadan kornerde kafa vuruşunun xG oran çarpanı (yakın direk dar açı; alan boş koşucu; adam ikili). */
export function cornerHeaderXg(
  routine: SetPieceOptions["corners"],
  defense: SetPieceOptions["cornerDefense"],
  s: number,
): number {
  return (
    (routine === "nearPost" ? scale(-1, k(P.nearXg, s)) : 1) *
    (defense === "zone" ? scale(1, k(P.zoneFree, s)) : 1) *
    (defense === "man" ? scale(-1, k(P.manXg, s)) : 1)
  );
}

// --- Korner: yerden (kısa, ceza yayı) ---

/**
 * Kısa korner ya da ceza yayına geri pasın başarı olasılığı: taban × pasörün pas becerisi ×
 * savunma (alan boşluk bırakır, adam takip eder; ileride adam bırakan bir eksik savunur).
 * `odds`: ev sahibi avantajı, taktik uyumu gibi genel çarpanlar.
 */
export function groundCornerChance(
  routine: "short" | "edgeOfBox",
  passer: Attributes,
  defense: SetPieceOptions["cornerDefense"],
  leaveForward: boolean,
  odds: number,
  s: number,
): number {
  const base = routine === "short" ? P.shortBase : P.edgeBase;
  const skill = routine === "short" ? P.shortSkill : P.edgeSkill;
  return applyOdds(
    base,
    scale(passSkill(passer) - MODEL.pivot.outfield, skill) *
      (defense === "zone" ? scale(1, k(P.zoneGap, s)) : 1) *
      (defense === "man" ? scale(-1, k(P.manTrack, s)) : 1) *
      (leaveForward ? scale(1, k(P.leaveCost, s)) : 1) *
      odds,
  );
}

/** Kornerden sonra top uzaklaştırılınca, ileride adam bırakan takımın kontraya çıkma olasılığı. */
export const leaveCounterChance = (leaveForward: boolean, s: number): number =>
  leaveForward ? Math.min(1, k(P.leaveCounter, s)) : 0;

// --- Serbest vuruş ---

/**
 * Serbest vuruşta seçim olasılıkları: hücum bandının ortasında (`central`) direkt şut ve orta, kanatta
 * (`wide`, bant 3–4) orta. Karışıkta motorun taban değerleri (`MODEL.restart`).
 */
export function freeKickPlan(option: SetPieceOptions["freeKicks"]): {
  centralShot: number;
  centralCross: number;
  wideCross: number;
} {
  const R = MODEL.restart;
  if (option === "shoot") {
    return { centralShot: P.shootShot, centralCross: 0, wideCross: P.shootCross };
  }
  if (option === "cross") {
    return { centralShot: P.crossShot, centralCross: P.crossCentral, wideCross: P.crossWide };
  }
  return { centralShot: R.freeKickShot, centralCross: 0, wideCross: R.freeKickCross };
}
