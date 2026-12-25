import type { TeamInstructions } from "@kagz/shared";
import { blockDepth } from "./counters";
import type { FormationSlot } from "./formations";
import { MODEL, type RoleBias } from "./model";
import { clamp } from "./modifiers";

/**
 * Takımın oyun kimliği (GAME_DESIGN › Taktik farkları; motor 0.59.0, Burak isteği; öneri). Yeni taktik
 * ayarı yok: hepsi var olan talimatların birleşiminden çıkar. Yerleşim (`shape.ts`, `movement.ts`)
 * ve kararlar (`actions.ts`) aynı sayıları okur; ekranda görülen takım motorun oynattığı takımdır.
 *
 * | Kimlik   | Talimatlar                                  | Kazancı                      | Bedeli                          |
 * | -------- | ------------------------------------------- | ---------------------------- | ------------------------------- |
 * | Hücumcu  | anlayış 4–5                                 | bekler ve orta saha önde     | arkada az adam: kontraya açık   |
 * | Kontra   | derin blok + tempo / uzun pas / hemen ileri | az pasla, kalabalık çıkış    | oturmuş savunmaya az adamla     |
 * | Topa sahip | kısa pas + düşük tempo                    | bekler çizgide, üçgenler     | kaptırınca bekler önde kalır    |
 * | Savunmacı| derin blok, acelesiz                        | herkes topun arkasında       | topu uzaklaştırır, az adam çıkar |
 */

const I = MODEL.identity;
const dev3 = (v: number) => v - 3;

/**
 * Acele (−1 … 1): topu kazanan takım hemen ileri mi oynuyor, topu mu tutuyor (tempo, pas stili ve
 * "top kazanınca" talimatı). Dengede 0.
 */
function urge(ins: TeamInstructions): number {
  const order = ins.transition === "direct" ? I.urgeDirect : ins.transition === "hold" ? -1 : 0;
  return clamp(I.urge * (dev3(ins.tempo) + dev3(ins.passingStyle)) + order, -1, 1);
}

/**
 * Kontra hazırlığının (defansif anlayış ve derin hat; `counters.ts` › `counterChance`) geçerli payı
 * (0–1). Önceden (0.60.0'a kadar) geride bekleyen her takım kontra artısını tam alıyordu: topu tutan,
 * ağır tempolu savunmacı takım da kontracı kadar çıkıyordu.
 */
export const setupShare = (ins: TeamInstructions): number =>
  clamp(I.setupIdle + (1 - I.setupIdle) * urge(ins), 0, 1);

/**
 * Kontra niyeti (0–1): geride bekleyen (`blockDepth`) ve topu kazanınca acele eden takım. Yalnızca
 * derin duran (savunmacı) ya da yalnızca hızlı oynayan (direkt) takım kontracı sayılmaz.
 */
export function counterIntent(ins: TeamInstructions): number {
  const depth = Math.min(1, I.depth * blockDepth(ins.defensiveLine, ins.mentality));
  return depth * Math.max(0, urge(ins));
}

/**
 * Hattına göre yuva: hücuma katılım yükü buna bakar. Ön libero (`holding`) ayrı hattır (0.60.0):
 * önceden merkez orta saha sayılıyor, hücumcu takımın çapası da ceza sahasına kadar çıkıyordu.
 */
export function lineOf(
  slot: Pick<FormationSlot, "x" | "y">,
): "back" | "fullBack" | "holding" | "mid" | "front" {
  if (slot.x >= 0.45) return "front";
  if (slot.x >= 0.33) return "mid";
  if (slot.x >= 0.25) return "holding";
  return Math.abs(slot.y - 0.5) >= 0.3 ? "fullBack" : "back";
}

/**
 * Sabır (0–1): kısa pas ve düşük tempo birlikte (topa sahip olma oyunu). Bekler çizgide yükselir,
 * stoperler topun arkasında kalır.
 */
export const patience = (ins: TeamInstructions): number =>
  ins.passingStyle < 3 && ins.tempo < 3 ? (6 - ins.passingStyle - ins.tempo) / 4 : 0;

/**
 * Hücuma katılım (göreli x kayması): top orta sahayı geçtikçe hücumcu takımın bekleri bindirir, orta
 * sahası ceza sahasına yaklaşır; defansif takımda aynı oyuncular geride kalır. Dengede 0. `role`
 * yuvanın eğilimi ("yerinde kal" denen oyuncu katılmaz), `s` taktik gücüdür (0.60.0).
 */
export function commitment(
  slot: Pick<FormationSlot, "x" | "y">,
  role: Pick<RoleBias, "holds">,
  ins: TeamInstructions,
  ballX: number,
  s: number,
): number {
  const lean = dev3(ins.mentality);
  const patient = patience(ins);
  if (lean === 0 && patient === 0) return 0;
  const ramp = s * clamp((ballX - I.commitFrom) / (I.commitTo - I.commitFrom), 0, 1);
  const line = lineOf(slot);
  // "Yerinde kal" denen bek ya da oyuncu hücumcu takımda da ileri çıkmaz.
  if (role.holds || (line === "fullBack" && ins.fullBackRuns === "stay"))
    return Math.min(0, lean) * I.stay[line] * ramp;
  const share = lean > 0 ? I.commit : I.stay;
  return (lean * share[line] + patient * I.patient[line]) * ramp;
}

/** Kontraya çıkma oranının çarpanı (topu kendi yarısında kazanan takım). */
export const intentCounter = (intent: number, s: number): number =>
  1 + I.counterChance * intent * s;

/** Kontranın sürdüğü aksiyon sayısı: kontracı takım atağı sonuna kadar götürür. */
export const counterLength = (intent: number): number =>
  MODEL.counters.counterActions + (intent >= I.counterLong ? 1 : 0);

/**
 * Kontra dışında son üçte birde (bant 3–4) az adam: kontracı ve defansif takımın pas, çalım ve
 * ortasının oran çarpanı (hücumcu anlayışınki `modifiers.ts` › `attackSupport`). Orta sahada (bant 2)
 * defansif takımın topu isteyecek adamı azdır: topu rakibe bırakır (0.60.0).
 */
export const settledOdds = (band: number, ins: TeamInstructions, s: number): number =>
  band >= 3
    ? 1 / (1 + (I.settled * counterIntent(ins) + I.fewUp * Math.max(0, 3 - ins.mentality)) * s)
    : band === 2
      ? 1 / (1 + I.fewUpMid * Math.max(0, 3 - ins.mentality) * s)
      : 1;

/** Kontracının önde bekleyenleri geri gelmez: rakip ceza sahası önüne (bant 3) daha rahat ulaşır. */
export const outletGap = (toBand: number, defence: TeamInstructions, s: number): number =>
  toBand === 3 ? 1 + I.outletGap * counterIntent(defence) * s : 1;

/** Defansif anlayış topu kendi yarısında (bant 0–1) uzaklaştırır: uzun top ağırlığının çarpanı. */
export const clearFactor = (band: number, mentality: number, s: number): number =>
  band <= 1 && mentality < 3 ? 1 + I.clear * (3 - mentality) * s : 1;
