import type { TeamInstructions } from "@kagz/shared";
import { blockDepth } from "./counters";
import type { FormationSlot } from "./formations";
import { MODEL } from "./model";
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
 * Kontra niyeti (0–1): geride bekleyen (`blockDepth`) ve topu kazanınca acele eden takım. Yalnızca
 * derin duran (savunmacı) ya da yalnızca hızlı oynayan (direkt) takım kontracı sayılmaz.
 */
export function counterIntent(ins: TeamInstructions): number {
  const depth = Math.min(1, I.depth * blockDepth(ins.defensiveLine, ins.mentality));
  const order = ins.transition === "direct" ? I.urgeDirect : ins.transition === "hold" ? -1 : 0;
  const urge = I.urge * (dev3(ins.tempo) + dev3(ins.passingStyle)) + order;
  return depth * clamp(urge, 0, 1);
}

/** Hattına göre yuva: hücuma katılım yükü ve kontra koşusu buna bakar. */
export function lineOf(
  slot: Pick<FormationSlot, "x" | "y">,
): "back" | "fullBack" | "mid" | "front" {
  if (slot.x >= 0.45) return "front";
  if (slot.x >= 0.25) return "mid";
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
 * sahası ceza sahasına yaklaşır; defansif takımda aynı oyuncular geride kalır. Dengede 0.
 */
export function commitment(
  slot: Pick<FormationSlot, "x" | "y">,
  ins: TeamInstructions,
  ballX: number,
): number {
  const lean = dev3(ins.mentality);
  const patient = patience(ins);
  if (lean === 0 && patient === 0) return 0;
  const ramp = clamp((ballX - I.commitFrom) / (I.commitTo - I.commitFrom), 0, 1);
  const line = lineOf(slot);
  // "Yerinde kal" denen bek hücumcu takımda da bindirmez.
  if (line === "fullBack" && ins.fullBackRuns === "stay")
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
 * ortasının oran çarpanı (hücumcu anlayışınki `modifiers.ts` › `attackSupport`).
 */
export const settledOdds = (band: number, ins: TeamInstructions, s: number): number =>
  band >= 3
    ? 1 / (1 + (I.settled * counterIntent(ins) + I.fewUp * Math.max(0, 3 - ins.mentality)) * s)
    : 1;

/** Kontracının önde bekleyenleri geri gelmez: rakip ceza sahası önüne (bant 3) daha rahat ulaşır. */
export const outletGap = (toBand: number, defence: TeamInstructions, s: number): number =>
  toBand === 3 ? 1 + I.outletGap * counterIntent(defence) * s : 1;

/** Defansif anlayış topu kendi yarısında (bant 0–1) uzaklaştırır: uzun top ağırlığının çarpanı. */
export const clearFactor = (band: number, mentality: number, s: number): number =>
  band <= 1 && mentality < 3 ? 1 + I.clear * (3 - mentality) * s : 1;
