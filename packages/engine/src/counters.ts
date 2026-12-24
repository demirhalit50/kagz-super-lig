import type { Attributes, TeamInstructions } from "@kagz/shared";
import { setupShare } from "./identity";
import { MODEL } from "./model";
import { applyOdds, clamp, directness, longBallLine, passSkill, scale } from "./modifiers";
import type { Band } from "./zones";

/**
 * Taktiklerin birbirini kesmesi (GAME_DESIGN › Taktik ve maç motoru). Saf fonksiyonlar; her etki
 * `s` (EngineConfig.tacticStrength) ile çarpılır: s = 0 eşleşmeleri kapatır, 1 orta büyüklüktür.
 *
 * | Taktik              | Güçlü                                   | Bedeli                                   |
 * | ------------------- | --------------------------------------- | ---------------------------------------- |
 * | Yüksek hat          | rakibi kendi yarısına hapseder          | arkaya atılan top, hızlı forvet          |
 * | Yoğun pres          | teknikçe zayıf, kısa pasla çıkan rakip  | kondisyon biter, etkisi düşer            |
 * | Geniş oyun + orta   | dar savunan rakip, iyi kafacı forvet    | havada güçlü savunma                     |
 * | Derin blok + kontra | hücumcu, yüksek hat oynayan rakip       | rakip de geride bekleyince yol kapanır   |
 * | Yüksek tempo        | yoğun pres yapan rakip                  | alçak blok, kondisyon çabuk biter        |
 * | Düşük tempo         | alçak blokta bekleyen rakip             | yoğun pres yapan rakip                   |
 */

const C = MODEL.counters;
const dev3 = (v: number) => v - 3;

/** Bir katsayıyı güçle ölçekler. */
const k = (coefficient: number, s: number) => coefficient * s;

// --- Yoğun pres ---

/**
 * Presleyen takımın yorgunluğu: ortalama saha oyuncusu kondisyonu `pressFreshAt` üstünde 1,
 * `pressSpentAt` altında 0. Yoğun pres kondisyonu hızlı bitirdiği için etkisi maç ilerledikçe düşer.
 */
export function pressFreshness(averageCondition: number): number {
  return clamp((averageCondition - C.pressSpentAt) / (C.pressFreshAt - C.pressSpentAt), 0, 1);
}

/**
 * Etkin pres düzeyi (1–5 ölçeğinde, ondalıklı). Dengeden yoğun olan kısım:
 * - teknikçe zayıf topa sahip oyuncuya, kısa pasla ve düşük tempoyla çıkan takıma karşı büyür,
 *   yüksek tempoyla oynayan takıma karşı küçülür (top pres gelmeden çıkar),
 * - presleyen takım yoruldukça küçülür,
 * - presleyen takımın ortalama çalışkanlığıyla (`workRate`, verilmezse ortalama) büyür ya da küçülür.
 * Düşük pres (3'ün altı, alçak blok): rakip kendi yarısında rahat dolaşır, ama blok kendi ceza
 * sahası önünde (`band`: topa sahip takımın gözünden bant 3–4) yerini korur ve orada eksiğin
 * `lowBlockHold` kadarını kapatır. Bant verilmezse orta saha sayılır.
 */
export function effectivePressing(
  pressing: number,
  holder: Attributes,
  victim: TeamInstructions,
  averageCondition: number,
  s: number,
  workRate: number = MODEL.pivot.outfield,
  band: Band = 2,
): number {
  const extra = dev3(pressing);
  if (extra < 0) return band >= 3 ? 3 + extra * (1 - clamp(k(C.lowBlockHold, s), 0, 1)) : pressing;
  if (extra === 0) return pressing;
  const vulnerability = Math.min(
    1 + (C.pressStack - 1) * s,
    scale(-(passSkill(holder) - MODEL.pivot.outfield), k(C.pressTechnique, s)) *
      scale(-dev3(victim.passingStyle), k(C.pressShortPassing, s)) *
      // Tempo presi kırar: hızlı dolaşan top pres gelmeden çıkar, yavaş kuran takım top kaptırır.
      scale(-dev3(victim.tempo), k(C.pressTempo, s)),
  );
  const fatigue = 1 - s * (1 - pressFreshness(averageCondition));
  // Yoğun pres koşu ister: çalışkan takımda daha etkili, tembel takımda daha az.
  const effort = scale(workRate - MODEL.pivot.outfield, k(MODEL.effort.press, s));
  return 3 + extra * vulnerability * clamp(fatigue, 0, 1) * effort;
}

// --- Tempo ---

/**
 * Savunan takımın ne kadar derinde beklediği (0–1): savunma hattı ve oyun anlayışı dengenin ne kadar
 * altındaysa o kadar derin. Hat 1 ve anlayış 1 tam derin blok (1); ikisinden biri 1, öteki dengede
 * yarım (0,5); dengede ya da önde 0.
 */
export function blockDepth(defensiveLine: number, defenceMentality: number): number {
  return clamp((6 - defensiveLine - defenceMentality) / 4, 0, 1);
}

/**
 * Tempo ve alçak blok: son üçte bire (hedef bant 3–4) pasın başarı çarpanı. Derinde bekleyen
 * savunmaya karşı sabırlı (düşük tempolu) takım boşluğu bulur, aceleci (yüksek tempolu) takım
 * bloğa çarpar. Rakip derinde değilse etkisizdir.
 */
export function tempoBlockEffect(
  tempo: number,
  defensiveLine: number,
  defenceMentality: number,
  to: Band,
  s: number,
): number {
  if (to < 3) return 1;
  return scale(-dev3(tempo) * blockDepth(defensiveLine, defenceMentality), k(C.tempoBlock, s));
}

/**
 * Presi kıran tempo: yüksek tempolu takımın yoğun pres yapan rakibe karşı kendi yarısından ileri
 * oynadığında atağın kontraya dönme olasılığı. `tempoExtra` ve `pressExtra` dengenin üstündeki
 * puanlardır (pres, presleyen takımın tazeliğiyle çarpılmış); biri 0 ise olasılık 0.
 */
export function tempoBreakChance(tempoExtra: number, pressExtra: number, s: number): number {
  if (tempoExtra <= 0 || pressExtra <= 0) return 0;
  return clamp(k(C.tempoBreak, s) * tempoExtra * pressExtra, 0, 1);
}

// --- Savunma hattı ---

/**
 * Pas başarısına savunma hattının etkisi (savunan takımın hattı):
 * - yüksek hat rakibin kendi yarısına (bant 1–2) ileri pasını zorlaştırır (hapseder),
 * - ceza sahasına (bant 4) giriş yüksek hatta kolaylaşır (boşluk), derin hatta zorlaşır (kalabalık),
 * - ceza sahası çevresine (bant 3) pas derin hatta kolaylaşır (bloğun önü boş kalır).
 */
export function lineEffect(from: Band, to: Band, defensiveLine: number, s: number): number {
  const line = dev3(defensiveLine);
  if (to === 4) return scale(line, k(C.lineSpace, s));
  // Derin hattın önünde (ceza sahası çevresi) boşluk kalır: derin blok topu oraya bırakır.
  if (to === 3) return scale(-line, k(C.lineFront, s));
  if (to > from && to <= 2) return scale(-line, k(C.lineTrap, s));
  return 1;
}

/**
 * Uzun topun savunan takımın hattına göre başarı çarpanı: derin hatta koşacak boşluk yoktur,
 * yüksek hattın arkası boştur (yüksek hat `longBall.highLineShare` kadar sayılır). Etki uzun topu
 * atan takımın doğrudan oyun ağırlığıyla büyür.
 */
export function longBallLineEffect(
  defensiveLine: number,
  passingStyle: number,
  s: number,
  ownLine = 3,
): number {
  return scale(
    longBallLine(defensiveLine, ownLine) * directness(passingStyle),
    k(C.longBallLine, s),
  );
}

/**
 * Savunma hattının arkasındaki koşu alanı (hız yarışının ağırlığı): dengeli hatta
 * `speed.footraceBase`, hat yükseldikçe hat başına +0,5; hat 2'de tabanın yarısı, hat 1'de 0.
 */
export function lineExposure(defensiveLine: number): number {
  const base = MODEL.speed.footraceBase;
  const line = dev3(defensiveLine);
  return Math.max(0, line >= 0 ? base + line / 2 : base * (1 + line / 2));
}

/**
 * Hattın arkasına atılan topta hız yarışı: forvet savunma hattından hızlıysa başarı artar, yavaşsa
 * düşer. Hat yükseldikçe arkadaki alan ve etki büyür; ceza sahasına gömülü hatta (1) etkisizdir.
 */
export function footraceEffect(
  receiverPace: number,
  linePace: number,
  defensiveLine: number,
  s: number,
): number {
  return scale((receiverPace - linePace) * lineExposure(defensiveLine), k(C.footrace, s));
}

/** Hız yarışını kazanan forvetin kaleciyle karşı karşıya kalma (net pozisyon) olasılığı. */
export function footraceChance(
  receiverPace: number,
  linePace: number,
  defensiveLine: number,
  s: number,
): number {
  if (dev3(defensiveLine) <= 0 || s <= 0) return 0;
  return applyOdds(C.footraceChance, footraceEffect(receiverPace, linePace, defensiveLine, s * 3));
}

// --- Genişlik ---

export type WidthSituation = "cross" | "wing" | "center";

/**
 * Savunan takımın genişliği (dar savunma = düşük genişlik): ortaları ve kanat oyununu
 * kolaylaştırır, merkezi zorlaştırır. Geniş savunmada tersi.
 */
export function widthEffect(situation: WidthSituation, defenceWidth: number, s: number): number {
  const narrow = -dev3(defenceWidth);
  switch (situation) {
    case "cross":
      return scale(narrow, k(C.narrowCross, s));
    case "wing":
      return scale(narrow, k(C.narrowWing, s));
    case "center":
      return scale(-narrow, k(C.narrowCenter, s));
  }
}

/**
 * Hücum genişliği: geniş oynayan takım savunmayı açar, merkezden ceza sahasına giriş ve merkezde
 * çalım kolaylaşır; dar oynayan takımda savunma derli toplu kalır, merkez zorlaşır.
 */
export function stretchEffect(attackWidth: number, s: number): number {
  return scale(dev3(attackWidth), k(C.stretch, s));
}

/** Hava hakimiyetinin orta, korner ve kafa vuruşuna ek etkisi (kafa gücü farkı). */
export function aerialEffect(attackAerial: number, defenceAerial: number, s: number): number {
  return scale(attackAerial - defenceAerial, k(C.aerial, s));
}

// --- Kontra ---

export interface CounterInput {
  /** Topu kazanan takımın talimatları. */
  regain: TeamInstructions;
  /** Topu kaybeden takımın talimatları. */
  lost: TeamInstructions;
  /** Kazanan takımın forvet hızı ve kaybeden takımın savunma hızı. */
  forwardPace: number;
  defencePace: number;
  /** Kaybeden takımın ortalama çalışkanlığı (geri koşu); verilmezse ortalama. */
  lostWorkRate?: number;
}

/**
 * Kendi yarısında top kazanan takımın kontraya çıkma olasılığı. Defansif ve derin takım kontraya
 * hazırdır (acelesi varsa; `identity.ts` › `setupShare`); hücumcu ve yüksek hat oynayan rakip açık
 * verir; hızlı forvet yarışı kazanır; topu kaybeden takım çalışkansa geri koşar, kontra zorlaşır.
 * İki takım da derin oynarsa kontra neredeyse hiç çıkmaz.
 */
export function counterChance(i: CounterInput, s: number): number {
  // Pay yalnızca artıyı küçültür: öne çıkmış takımın kontra eksiği tam kalır.
  const share = setupShare(i.regain);
  const ready = (setup: number) => (setup > 0 ? setup * share : setup);
  return applyOdds(
    C.counterBase,
    scale(ready(-dev3(i.regain.mentality)), k(C.counterSetup, s)) *
      scale(ready(-dev3(i.regain.defensiveLine)), k(C.counterSetupLine, s)) *
      scale(dev3(i.lost.mentality), k(C.counterExposureMentality, s)) *
      scale(dev3(i.lost.defensiveLine), k(C.counterExposure, s)) *
      scale(i.forwardPace - i.defencePace, k(C.counterPace, s)) *
      scale(
        -((i.lostWorkRate ?? MODEL.pivot.outfield) - MODEL.pivot.outfield),
        k(MODEL.effort.trackBack, s),
      ),
  );
}
