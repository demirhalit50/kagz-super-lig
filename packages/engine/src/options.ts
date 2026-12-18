import type { TacticOptions, TeamInstructions } from "@kagz/shared";
import { MODEL } from "./model";
import { applyOdds, scale } from "./modifiers";
import type { Band, Lane } from "./zones";

/**
 * Ayrıntılı talimatlar (GAME_DESIGN › Taktik ve maç motoru › Ayrıntılı talimatlar). Saf fonksiyonlar;
 * her etki `s` (EngineConfig.tacticStrength) ile ölçeklenir ve varsayılan seçenekte **tam olarak 1**
 * döner: talimat seçmeyen takımın maçı eskisiyle birebir aynı oynanır.
 *
 * | Talimat        | Güçlü olduğu durum                               | Bedeli                                      |
 * | -------------- | ------------------------------------------------ | ------------------------------------------- |
 * | Hemen ileri    | hücumcu, yüksek hat oynayan rakibe karşı kontra  | aceleyle top kaybı                          |
 * | Topu tut       | pres yapmayan rakip; kondisyon korunur           | yoğun preste kendi yarısında kayıp, kontra yok |
 * | Adam adama     | tekniği zayıf rakipten top kazanılır             | iyi çalımcı geçince boşluk; kondisyon       |
 * | Ofsayt tuzağı  | arkaya atılan topu keser (yüksek hat, iyi pozisyon alma) | bozulursa forvet kaleciyle karşı karşıya |
 * | Hücum yönü     | rakibin o taraftaki zayıf savunmacısı            | tahmin edilebilir: o koridorda başarı düşer |
 * | Kısa kurulum   | pres yapmayan rakibe karşı rahat çıkış           | yoğun preste geride top kaybı               |
 * | Uzun kurulum   | presi atlar, kafası iyi forvet                   | hava topu kaybı; ikinci top rakibe düşer    |
 * | Sert / dikkatli| sert: daha çok top kazanma                       | sert: faul, kart, penaltı                   |
 *
 * Ek seçenekler, paket 1 (GAME_DESIGN › Ek taktik seçenekleri):
 *
 * | Seçenek          | Güçlü olduğu durum                             | Bedeli                                        |
 * | ---------------- | ---------------------------------------------- | --------------------------------------------- |
 * | Hemen bas        | tekniği zayıf rakip topu hemen geri verir      | kondisyon erir; pres kırılırsa kontra yenir   |
 * | Yerine dön       | kontra oynayan rakip                           | rakip baskısız, rahatça oyun kurar            |
 * | Orta aç          | ceza sahasında hava hakimiyeti                 | uzun stopere çarpar, beklenen orta            |
 * | Araya pas        | yüksek hat                                     | riskli pas; derin blokta kaybolur             |
 * | Ceza sahasına gir| geniş savunan rakip; pozisyon kalitesi artar   | az şut; dar savunmada top kaybı               |
 */

const O = MODEL.options;
const k = (coefficient: number, s: number) => coefficient * s;

/** Motorun kendi varsayılanları (shared `DEFAULT_TACTIC_OPTIONS` ile aynı; test karşılaştırır). */
export const NO_OPTIONS: TacticOptions = {
  transition: "balanced",
  marking: "zone",
  offsideTrap: false,
  attackSide: "mixed",
  buildUp: "mixed",
  aggression: "normal",
  onLoss: "balanced",
  finalThird: "mixed",
};

/** Talimatlardaki seçenekler; verilmeyen alan varsayılandır. */
export function optionsOf(ins: Partial<TeamInstructions>): TacticOptions {
  return {
    transition: ins.transition ?? NO_OPTIONS.transition,
    marking: ins.marking ?? NO_OPTIONS.marking,
    offsideTrap: ins.offsideTrap ?? NO_OPTIONS.offsideTrap,
    attackSide: ins.attackSide ?? NO_OPTIONS.attackSide,
    buildUp: ins.buildUp ?? NO_OPTIONS.buildUp,
    aggression: ins.aggression ?? NO_OPTIONS.aggression,
    onLoss: ins.onLoss ?? NO_OPTIONS.onLoss,
    finalThird: ins.finalThird ?? NO_OPTIONS.finalThird,
  };
}

const sign = (plus: boolean, minus: boolean) => (plus ? 1 : minus ? -1 : 0);

// --- Top kazanınca ---

/** Kontraya çıkma oranının çarpanı: hemen ileri artırır, topu tut azaltır. */
export function transitionCounter(option: TacticOptions["transition"], s: number): number {
  if (option === "direct") return scale(1, k(O.transitionCounter, s));
  if (option === "hold") return scale(-1, k(O.holdCounter, s));
  return 1;
}

/** Top kazanıldıktan sonraki pencerede ileri pas payına eklenen miktar. */
export function transitionForward(option: TacticOptions["transition"], s: number): number {
  if (option === "direct") return k(O.transitionForward, s);
  if (option === "hold") return -k(O.holdForward, s);
  return 0;
}

/**
 * Topu kaybeden takımın açıklığı (−1 … 1): savunma hattı ve hücum anlayışı dengeden ne kadar
 * öndeyse o kadar açık (arkası boş), ne kadar gerideyse o kadar kapalı. Dengede 0.
 */
export const openness = (defensiveLine: number, mentality: number): number =>
  (defensiveLine - 3 + (mentality - 3)) / 4;

/**
 * Pencere içinde pas / uzun top başarı çarpanı.
 * - Hemen ileri: aceleyle oynanır, başarı düşer. Bedel rakibin açıklığına (`open`, `openness`)
 *   bağlıdır: hücumcu ve yüksek hat oynayan rakibin arkasında boşluk vardır, dikine top yerini
 *   bulur; derinde bekleyen kalabalık blok aceleyle atılan topu keser (motor 0.52.0).
 * - Topu tut: güvenli pas; kendi yarısında (bant 0–2) rakip pres düşükse rahat çıkılır, yoğunsa
 *   top kaybedilir.
 */
export function transitionPassOdds(
  option: TacticOptions["transition"],
  from: Band,
  pressing: number,
  s: number,
  open = 0,
): number {
  if (option === "direct")
    return scale(-1, k(O.transitionRush * Math.max(0, 1 - O.rushOpen * open), s));
  if (option === "hold") {
    const press = pressing - 3;
    // Kendi yarısında: pres düşükse rahat çıkılır (holdEase), yoğunsa top kaybedilir (holdPress).
    const own = from > 2 ? 1 : scale(-press, k(press < 0 ? O.holdEase : O.holdPress, s));
    return scale(1, k(O.holdCalm, s)) * own;
  }
  return 1;
}

// --- Markaj ---

/**
 * Adam adama markajda ikili mücadelenin hücumcu lehine oran çarpanı: yakın takip savunana avantaj
 * verir (`manEdge`); tekniği zayıf oyuncu ezilir, çok iyi olan adamından kurtulur. `skill`: mücadeledeki özellik (top
 * kontrolü ya da çalım), 1–20.
 */
export function manMarkingOdds(option: TacticOptions["marking"], skill: number, s: number): number {
  if (option !== "man") return 1;
  return scale(skill - MODEL.pivot.outfield - O.manEdge, k(O.manSkill, s));
}

/** Adam adama markajda adamını geçen oyuncunun pozisyon kalitesinin artma olasılığı. */
export function manBeatenChance(option: TacticOptions["marking"], s: number): number {
  return option === "man" ? Math.min(1, k(O.manBeaten, s)) : 0;
}

// --- Ofsayt tuzağı ---

/**
 * Tuzağın kalitesi (oran çarpanı): savunmanın pozisyon alması ve hattın yüksekliğiyle artar.
 * 1'in üstü tuzağın tuttuğu, altı bozulduğu yöne.
 */
export function trapQuality(linePositioning: number, defensiveLine: number, s: number): number {
  return (
    scale(linePositioning - MODEL.pivot.outfield, k(O.trapPositioning, s)) *
    scale(defensiveLine - 3, k(O.trapLine, s))
  );
}

/** Arkaya atılan topta forvetin ofsayta düşme olasılığı. */
export const trapCatchChance = (quality: number): number => applyOdds(O.trapCatch, quality);

/** Tuzak tutmadıysa forvetin savunmanın arkasında tek başına kalma olasılığı. */
export const trapBeatenChance = (quality: number): number => applyOdds(O.trapBeaten, 1 / quality);

// --- Hücum yönü ---

/** Seçilen hücum yönünün koridoru (0 sol, 1 merkez, 2 sağ); karışıkta null. */
export function focusLane(option: TacticOptions["attackSide"]): Lane | null {
  return option === "left" ? 0 : option === "center" ? 1 : option === "right" ? 2 : null;
}

/** Pasın gideceği koridorun ağırlık çarpanı. */
export function sideWeight(option: TacticOptions["attackSide"], lane: Lane): number {
  return focusLane(option) === lane ? O.sideBias : 1;
}

/**
 * Atakların yığıldığı koridorda (orta saha ve ilerisi) hücum eden lehine oran çarpanı:
 * - merkezde tahmin edilebilirlik (savunma hazırdır), kanatta sayısal üstünlük,
 * - yalnız bırakma: başarı, rakibin o koridordaki savunmasının okumasına (`defPositioning`) daha
 *   duyarlı olur. Ölçü, okumanın o banttaki referans düzeyidir (`MODEL.defence.level`; maçın
 *   ortalaması oraya çekilir): ortalama savunmaya karşı etkisiz, zayıfsa kazandırır, güçlüyse
 *   ataklar tıkanır. (0.35.0'dan önce ölçü pivottu; ortalama okuma pivotun ~1 puan üstünde
 *   olduğu için ortalama savunma "güçlü" sayılıyor, hücum yönü zayıf kanada karşı bile
 *   kazandırmıyordu.)
 */
export function sideOdds(
  option: TacticOptions["attackSide"],
  band: Band,
  lane: Lane,
  defPositioning: number,
  s: number,
): number {
  if (band < 2 || focusLane(option) !== lane) return 1;
  // Savunanın kendi bakışındaki bant (hücumun 4. bandı savunanın kendi ceza sahasıdır).
  const reference = MODEL.defence.level[MODEL.defence.level.length - 1 - band]!;
  return (
    (lane === 1 ? scale(-1, k(O.sidePredictableCenter, s)) : scale(1, k(O.sideOverloadWing, s))) *
    scale(reference - defPositioning, k(O.sideIsolation, s))
  );
}

// --- Oyun kurulumu ---

/**
 * Uzun kurulumda kendi ceza sahasından atılan uzun top forvetlere gider (bir bant ileri): sonucu
 * forvetlerin ve rakip stoperlerin hava gücü belirler.
 */
export const buildUpLongTarget = (option: TacticOptions["buildUp"], from: Band): boolean =>
  option === "long" && from === 0;

/** Kaleci ve kendi ceza sahasındaki oyuncunun uzun top ağırlığı çarpanı. */
export function buildUpLongBall(option: TacticOptions["buildUp"], band: Band): number {
  if (band > 0) return 1;
  return option === "short" ? O.buildShort : option === "long" ? O.buildLong : 1;
}

/**
 * Kısa kurulumda kendi savunma üçlüsünde (bant 0–1) hücum eden lehine oran çarpanı: kısa paslaşan
 * savunma topu daha az kaybeder (`buildBase`, presten bağımsız); rakip pres dengeden düşükse rahat
 * çıkılır, yoğunsa kaleci ve stoperler hata yapar (`buildPress`). Kısa kurulum kalecinin uzun
 * topunu da keser; 0.47.0'a kadar yalnızca pres farkı sayılıyordu ve dengi rakibe karşı zarardı.
 */
export function buildUpOdds(
  option: TacticOptions["buildUp"],
  band: Band,
  pressing: number,
  s: number,
): number {
  return option === "short" && band <= 1
    ? scale(1, k(O.buildBase, s)) * scale(-(pressing - 3), k(O.buildPress, s))
    : 1;
}

/**
 * Uzun kurulumda kendi savunma üçlüsünden (bant 0–1) atılan uzun topun oran çarpanı: uzun top
 * daha çok kaybedilir ama presi atlar (rakip ne kadar önde basıyorsa arkası o kadar boştur) ve
 * hava topuna dayanır (`aerialEdge`: hedef bölgede hücumcuların kafa gücü − savunmacılarınki).
 */
export function buildUpLongOdds(
  option: TacticOptions["buildUp"],
  band: Band,
  pressing: number,
  aerialEdge: number,
  s: number,
): number {
  if (option !== "long" || band > 1) return 1;
  return (
    scale(-1, k(O.buildLongCost, s)) *
    scale(pressing - 3, k(O.buildSkip, s)) *
    scale(aerialEdge, k(O.buildAerial, s))
  );
}

/**
 * Uzun kurulumun bedeli (ikinci top): kendi savunma üçlüsünden (bant 0–1) atılan uzun top havada
 * kaybedilince savunmacının kafası topu ileri gönderir; rakip atağa bir bant ileriden (orta
 * sahadan) hızlı hücumla başlar. Dönen olasılık hava üstünlüğüne bağlıdır (`defenceEdge`: rakip
 * savunma hattının, yani kendi ceza sahasını savunanların kafa gücü − topun atıldığı bölgedeki
 * hücumcularınki): eşitken tabandır, havada güçlü stoperlere karşı artar, kafası iyi forvetlerle
 * azalır. Uzun kurulum seçmeyen takımda 0'dır (rastgele sayı tüketilmez: maçı eskisiyle birebir
 * aynı oynanır).
 */
export function buildUpSecondBall(
  option: TacticOptions["buildUp"],
  from: Band,
  defenceEdge: number,
  s: number,
): number {
  if (option !== "long" || from > 1) return 0;
  return applyOdds(Math.min(1, k(O.buildSecondBall, s)), scale(defenceEdge, O.buildSecondAerial));
}

// --- Sertlik ---

const hardness = (option: TacticOptions["aggression"]) =>
  sign(option === "hard", option === "careful");

/** İkili mücadelede savunan lehine oran çarpanı (sert: daha çok top kazanılır). */
export function aggressionWin(option: TacticOptions["aggression"], s: number): number {
  return scale(hardness(option), k(O.aggressionWin, s));
}

/**
 * Sert oynayan takım teknik rakibi yıldırır: `skill` topa sahip oyuncunun o aksiyondaki tekniğidir
 * (top kontrolü, çalım). Ortalamanın üstündeki oyuncuya karşı savunan lehine ek oran çarpanı;
 * sert değilse ve ortalama altı oyuncuda tam olarak 1.
 */
export function aggressionIntimidate(
  option: TacticOptions["aggression"],
  skill: number,
  s: number,
): number {
  if (option !== "hard") return 1;
  return scale(Math.max(0, skill - MODEL.pivot.outfield), k(O.aggressionIntimidate, s));
}

/** Kaybedilen ikili mücadelenin faulle bitme oranının çarpanı. */
export function aggressionFoul(option: TacticOptions["aggression"], s: number): number {
  return scale(hardness(option), k(O.aggressionFoul, s));
}

/** Faulün kartla bitme oranının çarpanı. */
export function aggressionCard(option: TacticOptions["aggression"], s: number): number {
  return scale(hardness(option), k(O.aggressionCard, s));
}

/**
 * Dikkatli oynayan takımda kartı olan oyuncu faulden kart görmez (ikinci sarı ve doğrudan kırmızı):
 * kartlı oyuncunun kart olasılığının çarpanı. Taktik gücü 1 ve üstünde 0; dikkatli değilse 1.
 */
export function carefulBooked(option: TacticOptions["aggression"], s: number): number {
  return option === "careful" ? Math.max(0, 1 - s) : 1;
}

// --- Kondisyon ---

/**
 * Seçeneklerin saha oyuncularının kondisyon kaybına etkisi (adam adama ve hemen basmak yorar, topu
 * tutmak dinlendirir).
 */
export function optionsDrain(options: TacticOptions, s: number): number {
  return (
    (options.marking === "man" ? 1 + k(O.manDrain, s) : 1) *
    (options.transition === "hold" ? 1 - k(O.holdRest, s) : 1) *
    (options.onLoss === "press" ? 1 + k(O.pressDrain, s) : 1)
  );
}

// --- Top kaybedince (paket 1) ---

/** Topu kaybeden takımın talimatına göre rakibin kontraya çıkma oranının çarpanı. */
export function onLossCounter(option: TacticOptions["onLoss"], s: number): number {
  return option === "regroup" ? scale(-1, k(O.regroupCounter, s)) : 1;
}

/** Yerine dönen takıma karşı çıkılan kontrada pas ve uzun topun oran çarpanı (savunma yerindedir). */
export function onLossCover(option: TacticOptions["onLoss"], s: number): number {
  return option === "regroup" ? scale(-1, k(O.regroupCover, s)) : 1;
}

/**
 * Top kaybından hemen sonraki pencerede, topu kazanan takım lehine oran çarpanı (pas, çalım, top
 * kontrolü). `option` topu KAYBEDEN takımın talimatıdır.
 * - Hemen bas: baskı altındaki oyuncunun tekniğine (`skill`, 1–20) göre; zayıfsa topu geri verir.
 * - Yerine dön: savunma yerleşir, ileri oynamak (`forward`: ileri pas, çalım) zorlaşır; ama topa
 *   baskı yoktur, rakip yan ve geri paslarla rahatça topa sahip olur.
 */
export function onLossOdds(
  option: TacticOptions["onLoss"],
  play: { skill: number; forward: boolean },
  s: number,
): number {
  if (option === "press") {
    return scale(play.skill - MODEL.pivot.outfield - O.pressEdge, k(O.pressSkill, s));
  }
  if (option === "regroup") {
    return play.forward ? scale(-1, k(O.regroupBlock, s)) : scale(1, k(O.regroupEase, s));
  }
  return 1;
}

/** Hemen basan takımın presi kırılınca (ileri pas ya da çalım) rakibin kontraya dönme olasılığı. */
export function pressBrokenChance(option: TacticOptions["onLoss"], s: number): number {
  return option === "press" ? Math.min(1, k(O.pressBroken, s)) : 0;
}

// --- Son bölge (paket 1) ---

/** Son üçte birde (bant 3–4) orta ve ceza sahası dışından şut ağırlığı çarpanları. */
export function finalThirdWeights(
  option: TacticOptions["finalThird"],
  band: Band,
  inBox: boolean,
): { cross: number; shot: number } {
  if (band < 3) return { cross: 1, shot: 1 };
  if (option === "cross") return { cross: O.crossMore, shot: 1 };
  if (option === "workIntoBox") return { cross: O.workCross, shot: inBox ? 1 : O.workShot };
  return { cross: 1, shot: 1 };
}

/** Hücum bandından (bant 3) ileri pas payına eklenen miktar. */
export function finalThirdForward(option: TacticOptions["finalThird"], band: Band): number {
  if (band !== 3) return 0;
  return option === "throughBall" ? O.throughForward : option === "workIntoBox" ? O.workForward : 0;
}

/** Son banttan (bant 4) pasın ceza sahasına gitme olasılığına eklenen miktar. */
export const finalThirdIntoBox = (option: TacticOptions["finalThird"]): number =>
  option === "workIntoBox" ? O.workBox : 0;

/**
 * Orta aç: ortanın hücum eden lehine oran çarpanı. Hava topuna dayanır (`aerialEdge`: ceza
 * sahasında hücumcuların kafa gücü − savunmacılarınki) ve beklenir.
 */
export function crossOdds(
  option: TacticOptions["finalThird"],
  aerialEdge: number,
  s: number,
): number {
  if (option !== "cross") return 1;
  return scale(aerialEdge, k(O.crossAerial, s)) * scale(-1, k(O.crossPredictable, s));
}

/** Araya pas: hücum bandından son banda atılan pasın oran çarpanı (rakip hattına göre). */
export function throughOdds(
  option: TacticOptions["finalThird"],
  defensiveLine: number,
  s: number,
): number {
  if (option !== "throughBall") return 1;
  return scale(defensiveLine - 3, k(O.throughLine, s)) * scale(-1, k(O.throughRisk, s));
}

/** Araya pas tutunca forvetin savunmanın arkasında kalma olasılığı: yüksek hatta artar. */
export function throughChance(
  option: TacticOptions["finalThird"],
  defensiveLine: number,
  s: number,
): number {
  if (option !== "throughBall") return 0;
  const line = Math.max(0, 1 + O.throughChanceLine * (defensiveLine - 3));
  return Math.min(1, k(O.throughChance, s) * line);
}

/** Ceza sahasına gir: ceza sahasına pasın oran çarpanı (rakibin savunma genişliğine göre). */
export function workOdds(
  option: TacticOptions["finalThird"],
  defensiveWidth: number,
  s: number,
): number {
  if (option !== "workIntoBox") return 1;
  return scale(defensiveWidth - 3, k(O.workWidth, s)) * scale(-1, k(O.workCrowd, s));
}

/** Ceza sahasına pasla giren oyuncunun pozisyon kalitesinin artma olasılığı. */
export function workChance(option: TacticOptions["finalThird"], s: number): number {
  return option === "workIntoBox" ? Math.min(1, k(O.workQuality, s)) : 0;
}

// --- Yakın markaj ---

/** Markajdaki oyuncunun topu alma ağırlığı çarpanı. */
export const tightReceive = (s: number): number => Math.max(0, 1 - k(O.tightReceive, s));
/** Markajdaki oyuncunun pas, çalım ve top kontrolünde hücum eden lehine oran çarpanı. */
export const tightSuccess = (s: number): number => scale(-1, k(O.tightSuccess, s));
/** Markajı yapan oyuncunun kondisyon kaybı çarpanı. */
export const tightDrain = (s: number): number => 1 + k(O.tightDrain, s);
/** Markajı yapan oyuncunun kendi bölgesindeki savunma ağırlığı çarpanı. */
export const tightVacate = (s: number): number => Math.max(0, 1 - k(O.tightVacate, s));
/**
 * Markajı yapan oyuncunun bıraktığı boşluk: `share` o oyuncunun bölgedeki savunma ağırlığındaki
 * payıdır (0–1); rakibin o bölgedeki başarı oranı bu kadar artar. Pay 0 iken tam olarak 1.
 */
export const tightGap = (share: number, s: number): number => 1 + share * k(O.tightGap, s);
