import type {
  AerialShotRates,
  Attributes,
  ShotKind as PublicShotKind,
  TeamInstructions,
} from "@kagz/shared";
import { MODEL, type Action, type RoleBias } from "./model";
import { inBox, isWide, type Band, type Zone } from "./zones";

/**
 * Olasılık çarpanları (Faz 1). Saf fonksiyonlar: aynı girdi her zaman aynı sonucu verir.
 *
 * Her başarı olasılığı "taban × çarpanlar" olarak hesaplanır. Çarpanlar olasılığa değil orana
 * (odds = p / (1 − p)) uygulanır: sonuç 0–1 dışına çıkmaz, çarpanlar sırasından bağımsız birleşir.
 * Yalnızca dört işlem kullanılır (trigonometri, log, üs yok) ki sonuç her platformda birebir aynı
 * olsun.
 */

export type ChanceQuality = 0 | 1 | 2;
export type ShotKind =
  "foot" | "header" | "volley" | "bicycle" | "freeKick" | "cornerHeader" | "penalty";

/** Olaya yazılan vuruş tipi (shared `ShotKind`): korner kafası da "kafa"dır. */
export const publicShotKind = (kind: ShotKind): PublicShotKind =>
  kind === "cornerHeader" ? "header" : kind;

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

const round3 = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Simetrik çarpan: fark 0 iken 1, +d iken (1 + k·d), −d iken 1 / (1 + k·d). Her zaman pozitif ve
 * farka göre monoton. Örn. k = 0,1: +5 → 1,5; −5 → 0,667.
 */
export function scale(delta: number, k: number): number {
  return delta >= 0 ? 1 + k * delta : 1 / (1 - k * delta);
}

/** Olasılığın oranını `m` ile çarpar. m = 1 etkisizdir; sonuç her zaman [0, 1] içindedir. */
export function applyOdds(p: number, m: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const odds = (p / (1 - p)) * m;
  return odds / (1 + odds);
}

/** Saha oyuncusu özelliğinin merkezden (10) farkı. */
const dev = (v: number) => v - MODEL.pivot.outfield;
/** Kaleci özelliğinin merkezden (13) farkı. */
const devKeeper = (v: number) => v - MODEL.pivot.keeper;
/** Takım talimatının dengeden (3) farkı: −2…+2. */
const dev3 = (v: number) => v - 3;

// --- Bileşik beceriler (1–20 ölçeğinde ağırlıklı ortalamalar) ---

export const passSkill = (a: Attributes): number =>
  (3 * a.technical.passing + a.mental.vision + a.mental.decisions + a.mental.composure) / 6;

/** Top kontrolü: ilk dokunuş, soğukkanlılık ve baskıdan dönerek çıkmak için çeviklik. */
export const receiveSkill = (a: Attributes): number =>
  (3 * a.technical.firstTouch + a.mental.composure + a.physical.agility) / 5;

export const dribbleSkill = (a: Attributes): number =>
  (3 * a.technical.dribbling + 2 * a.physical.agility + a.physical.pace + a.technical.firstTouch) /
  7;

export const tackleSkill = (a: Attributes): number =>
  (3 * a.technical.tackling + a.mental.positioning + a.physical.pace + a.physical.strength) / 6;

/**
 * Savunma okuması (kendi yarı sahasında): pas arası, şut baskısı, blok ve kanatta bire bir. Pozisyon
 * alma ve müdahale eşit ağırlıkta, biraz da karar verme (oyunu okuma). Rakip yarı sahada yerini
 * `pressSkill` alır (`MODEL.defence.deepShare`).
 */
export const defendSkill = (a: Attributes): number =>
  (2 * a.mental.positioning + 2 * a.technical.tackling + a.mental.decisions) / 5;

/**
 * Önde baskı okuması: rakibin yarı sahasında pas arası müdahaleyle değil koşuyla ve sezgiyle
 * yapılır. Çalışkanlık ağırlıklı; pozisyon alma, karar verme ve hız.
 */
export const pressSkill = (a: Attributes): number =>
  (2 * a.mental.workRate + a.mental.positioning + a.mental.decisions + a.physical.pace) / 5;

export const aerialSkill = (a: Attributes): number =>
  (3 * a.technical.heading + a.physical.strength + a.mental.positioning) / 5;

/** Vole ve rövaşata denemesi için teknik ve çeviklik (GAME_DESIGN › Vuruş tipi). */
export const acrobaticSkill = (a: Attributes): number =>
  (a.technical.firstTouch + a.technical.dribbling + 2 * a.physical.agility) / 4;

export const crossSkill = (a: Attributes): number =>
  (3 * a.technical.crossing + a.technical.passing) / 4;

/** Uzun taç gücü (GAME_DESIGN › Taç): kuvvet ağırlıklı, biraz da orta. */
export const longThrowSkill = (a: Attributes): number =>
  (3 * a.physical.strength + a.technical.crossing) / 4;

export const shotSkill = (a: Attributes, kind: ShotKind): number =>
  kind === "header" || kind === "cornerHeader"
    ? aerialSkill(a)
    : (3 * a.technical.shooting + 2 * a.mental.composure + a.technical.firstTouch) / 6;

/** Kalecinin saha özelliğinin (çeviklik, karar verme, soğukkanlılık) kaleci ortalamasından farkı. */
const devMind = (v: number) => v - MODEL.pivot.keeperMind;

/** Şut kurtarma: refleks ağırlıklı kalecilik becerisi + çeviklik (kaleci ölçeğinde, merkez 13). */
export const keeperSkill = (a: Attributes): number => {
  const g = a.goalkeeping;
  return (
    (2 * g.reflexes + g.gkPositioning + g.handling) / 4 +
    MODEL.keeperMind.agility * devMind(a.physical.agility)
  );
};

/** Çıkış (orta, korner, karşı karşıya): kaleden çıkma ve top tutma + karar verme. */
export const keeperClaim = (a: Attributes): number => {
  const g = a.goalkeeping;
  return (
    (2 * g.rushingOut + g.handling) / 3 + MODEL.keeperMind.decisions * devMind(a.mental.decisions)
  );
};

/**
 * Kalecinin arkaya atılan topu süpürmesi: savunmanın arkasına (son banda dışarıdan) atılan pas ve
 * uzun topun başarı oranına çarpan. Çıkışı iyi kaleci topa forvetten önce varır.
 */
export const keeperSweep = (keeper: Attributes): number =>
  scale(-devKeeper(keeperClaim(keeper)), MODEL.keeperMind.sweep);

/** Baskı altında (karşı karşıya, penaltı, hata): soğukkanlılığın beceriye katkısı. */
export const keeperNerve = (a: Attributes): number =>
  MODEL.keeperMind.composure * devMind(a.mental.composure);

// --- Aksiyon seçimi ---

export interface ActionInput {
  zone: Zone;
  quality: ChanceQuality;
  player: Attributes;
  role: RoleBias;
  ins: TeamInstructions;
  /** Kaleci topu yalnızca pas ya da uzun topla oyuna sokar. */
  isKeeper?: boolean;
  /** Kontra atak: uzun top ve hızlı ilerleme eğilimi artar. */
  counter?: boolean;
  /** Oyun kurulumu talimatının uzun top ağırlığına çarpanı (`options.ts`); verilmezse 1. */
  longBallFactor?: number;
  /** "Son bölge" talimatının orta ve şut ağırlığına çarpanları (`options.ts`); verilmezse 1. */
  crossFactor?: number;
  shotFactor?: number;
  /** Paket 3 çalım ve orta tipi talimatlarının çalım ağırlığına çarpanı (`play-style.ts`); verilmezse 1. */
  dribbleFactor?: number;
}

/** Topa sahip oyuncunun aksiyon ağırlıkları: bölge profili × özellikler × talimatlar × rol. */
export function actionWeights(i: ActionInput): Record<Action, number> {
  if (i.isKeeper) {
    const base = MODEL.actionWeights.central[0]!;
    return {
      pass: base.pass,
      longBall:
        base.longBall *
        scale(dev3(i.ins.passingStyle), MODEL.choice.longBallStyle) *
        i.role.longBall *
        (i.longBallFactor ?? 1),
      dribble: 0,
      cross: 0,
      shot: 0,
    };
  }
  const base = (isWide(i.zone.lane) ? MODEL.actionWeights.wide : MODEL.actionWeights.central)[
    i.zone.band
  ]!;
  const c = MODEL.choice;
  const a = i.player;
  const mentality = dev3(i.ins.mentality);

  let shot =
    base.shot *
    scale(mentality, c.shotMentality) *
    scale(dev(a.technical.shooting), c.shotSkill) *
    i.role.shot *
    c.shotQuality[i.quality]!;
  if (!inBox(i.zone)) shot *= scale(-dev(a.mental.decisions), c.longShotDecisions);
  shot *= i.shotFactor ?? 1;

  return {
    pass: base.pass,
    longBall:
      base.longBall *
      scale(dev3(i.ins.passingStyle), c.longBallStyle) *
      scale(dev(a.mental.vision), c.longBallVision) *
      i.role.longBall *
      (i.counter ? MODEL.counters.counterLongBall : 1) *
      (i.longBallFactor ?? 1),
    dribble:
      base.dribble *
      scale(dev(a.technical.dribbling), c.dribbleSkill) *
      scale(mentality, c.dribbleMentality) *
      i.role.dribble *
      (i.dribbleFactor ?? 1),
    cross:
      base.cross *
      scale(dev3(i.ins.width), c.crossWidth) *
      scale(dev(a.technical.crossing), c.crossSkill) *
      i.role.cross *
      (i.crossFactor ?? 1),
    shot,
  };
}

/** Kısa pasın ileri ve geri gitme olasılıkları (geri kalanı yatay). */
export function passDirection(
  band: Band,
  ins: TeamInstructions,
  role: RoleBias,
): { forward: number; back: number } {
  const d = MODEL.direction;
  const back = d.back[band];
  if (band === 4) return { forward: 0, back };
  const forward = clamp(
    d.forward[band] + d.mentality * dev3(ins.mentality) + d.tempo * dev3(ins.tempo) + role.forward,
    0.05,
    1 - back - 0.05,
  );
  return { forward, back };
}

// --- Başarı olasılıkları ---

export interface PassInput {
  from: Band;
  to: Band;
  passer: Attributes;
  /** Pas atan takımın pas stili talimatı (1 kısa – 5 uzun). Verilmezse dengeli. */
  passingStyle?: number;
  /** Savunan takımın pres talimatı (1–5). */
  pressing: number;
  /** Hedef bölgedeki savunmacıların ortalama pozisyon alması (1–20). */
  defPositioning: number;
  /** Pas atan takımın tempo talimatı (1–5). */
  tempo: number;
  /**
   * Hedef bölgede topu isteyenlerin çalışkanlığı − kapatanların çalışkanlığı (boşa çıkma ↔ pas
   * yolunu kapatma). Verilmezse 0.
   */
  workRateEdge?: number;
  /** Kanada ileri pasta koşanların hızı − karşılayanların hızı; başka pasta 0 (verilmezse 0). */
  paceEdge?: number;
  homeOdds: number;
}

export function passSuccess(i: PassInput): number {
  const P = MODEL.pass;
  const base = i.to > i.from ? P.forward[i.to] : P.lateral[i.from];
  return applyOdds(
    base,
    scale(dev(passSkill(i.passer)), P.skill) *
      scale(-dev3(i.pressing), P.pressing) *
      scale(-dev(i.defPositioning), P.positioning) *
      scale(-dev3(i.tempo), P.tempo) *
      scale(-dev3(i.passingStyle ?? 3), P.style) *
      scale(i.workRateEdge ?? 0, MODEL.effort.pass) *
      scale(i.paceEdge ?? 0, MODEL.speed.widePass) *
      i.homeOdds,
  );
}

export interface LongBallInput {
  to: Band;
  passer: Attributes;
  /** Hedef bölgedeki hücumcuların ve savunmacıların hava gücü (1–20). */
  receiverAerial: number;
  defenderAerial: number;
  /** Savunan takımın savunma hattı talimatı (1–5). */
  defensiveLine: number;
  /** Uzun topu atan takımın pas stili (1–5); verilmezse dengeli. */
  passingStyle?: number;
  /** Uzun topu atan takımın kendi savunma hattı (1–5); verilmezse dengeli. */
  ownLine?: number;
  homeOdds: number;
}

/**
 * Doğrudan oyun ağırlığı: uzun topu arkaya, koşu yoluna atan takım (pas stili 5) savunma hattının
 * yüksekliğine iki kat duyarlıdır; dengeli takım (3) bir kat, kısa paslı takım (1) hiç.
 */
export const directness = (passingStyle = 3): number => Math.max(0, 1 + dev3(passingStyle) / 2);

/**
 * Savunma hattının uzun topa açıklığı (hat − 3): derin hat tam sayılır (koşacak boşluk yok).
 * Yüksek hat `longBall.highLineShare` kadar sayılır (arkası boş, ama tam sayılınca yüksek hat nötr
 * rakibe karşı bile kaybettiriyordu); uzun topu atan takım geride bekliyorsa (`ownLine` < 3) hat
 * daha çok öne çıkmıştır: kendi hattının her kademesi için `longBall.highLineDeep` eklenir (en çok 1).
 */
export function longBallLine(defensiveLine: number, ownLine = 3): number {
  const line = dev3(defensiveLine);
  if (line <= 0) return line;
  const L = MODEL.longBall;
  return line * Math.min(1, L.highLineShare + L.highLineDeep * Math.max(0, 3 - ownLine));
}

export function longBallSuccess(i: LongBallInput): number {
  const L = MODEL.longBall;
  let m =
    scale(dev(passSkill(i.passer)), L.skill) *
    scale(i.receiverAerial - i.defenderAerial, L.aerial) *
    i.homeOdds;
  if (i.to === 4)
    m *= scale(longBallLine(i.defensiveLine, i.ownLine) * directness(i.passingStyle), L.highLine);
  return applyOdds(L.base[i.to], m);
}

/**
 * Uzun topun savunma hattının arkasına (bir bant daha ileri) gitme olasılığı: yüksek hatta artar;
 * doğrudan oynayan takım arkaya daha çok atar.
 */
export function longBallBehindChance(defensiveLine: number, passingStyle = 3, ownLine = 3): number {
  return clamp(
    MODEL.longBall.behindBase +
      MODEL.longBall.behindLine * longBallLine(defensiveLine, ownLine) * directness(passingStyle),
    0,
    1,
  );
}

/**
 * Pası alan oyuncunun baskı altında topu kaybetme olasılığı ("kayıp"). Uzun top daha zor.
 * `closing`: o bölgede kapatan savunmacıların çalışkanlığı (1–20; verilmezse ortalama).
 */
export function touchLoss(
  band: Band,
  receiver: Attributes,
  pressing: number,
  longBall = false,
  closing: number = MODEL.pivot.outfield,
): number {
  const T = MODEL.touch;
  return applyOdds(
    T.base[band],
    scale(-dev(receiveSkill(receiver)), T.skill) *
      scale(dev3(pressing), T.pressing) *
      scale(dev(closing), MODEL.effort.touch) *
      (longBall ? T.longBall : 1),
  );
}

/** Savunan takımın oyun anlayışına göre son üçte birdeki (bant 3–4) başarı çarpanı. */
export function compactness(band: Band, defenceMentality: number): number {
  return band >= 3 ? scale(dev3(defenceMentality), MODEL.defence.compactness) : 1;
}

/**
 * Hücumcu anlayışın hücum tarafı (topa sahip takımın anlayışı): takım son üçte bire (bant 3–4) daha
 * çok adamla gelir, pas, çalım ve orta başarı oranı dengeden her hücumcu puan için 1 + k ile çarpılır.
 * Defansif anlayışın hücum bedeli şut ve ileri pas seçimindedir; burada sayılmaz.
 */
export function attackSupport(band: Band, attackMentality: number): number {
  const m = dev3(attackMentality);
  return band >= 3 && m > 0 ? scale(m, MODEL.defence.support) : 1;
}

export interface DribbleInput {
  band: Band;
  attacker: Attributes;
  defender: Attributes;
  defenderRole: RoleBias;
  pressing: number;
  /** Kanat koridorunda mı: hız düellosu kanatta daha belirleyicidir. Verilmezse merkez. */
  wide?: boolean;
  homeOdds: number;
}

export function dribbleSuccess(i: DribbleInput): number {
  const D = MODEL.duel;
  const S = MODEL.speed;
  return applyOdds(
    D.base[i.band],
    (scale(dribbleSkill(i.attacker) - tackleSkill(i.defender), D.skill) / i.defenderRole.tackle) *
      scale(-dev3(i.pressing), D.pressing) *
      scale(
        i.attacker.physical.pace - i.defender.physical.pace,
        i.wide ? S.wideDribble : S.centralDribble,
      ) *
      i.homeOdds,
  );
}

export interface FoulInput {
  /** Topu kaybeden takımın bölgesi. */
  zone: Zone;
  defender: Attributes;
  defenderRole: RoleBias;
  pressing: number;
}

/**
 * Kaybedilen ikili mücadelenin faulle bitme olasılığı. Ceza sahası içinde savunmacılar daha dikkatli:
 * olasılık dışarıdakinin bir kesri ve faul penaltıdır.
 */
export function foulChance(i: FoulInput): number {
  const F = MODEL.foul;
  const p = applyOdds(
    F.base[i.zone.band],
    scale(-dev(i.defender.technical.tackling), F.tackling) *
      scale(dev3(i.pressing), F.pressing) *
      i.defenderRole.foul,
  );
  return inBox(i.zone) ? p * MODEL.penalty.foulFactor : p;
}

/** Uzaklaştırma ya da blokta topun savunmacının kendi kalesine girme olasılığı. */
export function ownGoalChance(defender: Attributes): number {
  const O = MODEL.ownGoal;
  return applyOdds(O.perTouch, scale(-dev(defender.mental.composure), O.composure));
}

/** Kurtarılacak bir şutta kalecinin hata yapıp gol yeme olasılığı (top tutma ve soğukkanlılık). */
export function keeperErrorChance(keeper: Attributes): number {
  const K = MODEL.keeperError;
  return applyOdds(
    K.perSave,
    scale(-(devKeeper(keeper.goalkeeping.handling) + keeperNerve(keeper)), K.handling),
  );
}

export interface CrossInput {
  band: Band;
  crosser: Attributes;
  /** Ceza sahasındaki hücumcuların ve savunmacıların hava gücü (1–20). */
  attackAerial: number;
  defenceAerial: number;
  /** Savunan takımın kalecisi (etkin özellikleri). */
  keeper: Attributes;
  homeOdds: number;
}

export function crossSuccess(i: CrossInput): number {
  const C = MODEL.cross;
  return applyOdds(
    C.base[i.band],
    scale(dev(crossSkill(i.crosser)), C.skill) *
      scale(i.attackAerial - i.defenceAerial, C.aerial) *
      scale(-devKeeper(keeperClaim(i.keeper)), C.keeperClaim) *
      i.homeOdds,
  );
}

/** İsabetli ortadan gelen vuruşun xG çarpanı: ortayı yapanın becerisine bağlı (ortalamada 1). */
export function crossDelivery(crosser: Attributes): number {
  return scale(dev(crossSkill(crosser)), MODEL.cross.delivery);
}

export function cornerSuccess(i: Omit<CrossInput, "band" | "crosser">): number {
  const C = MODEL.corner;
  return applyOdds(
    C.base,
    scale(i.attackAerial - i.defenceAerial, C.aerial) *
      scale(-devKeeper(keeperClaim(i.keeper)), C.keeperClaim) *
      i.homeOdds,
  );
}

// --- Şut ---

/**
 * Ceza sahasında iyi pozisyonda topu alan oyuncunun kaleciyle baş başa kalma olasılığı (net
 * pozisyon; `MODEL.shot.clear`): pasörün vizyonu artırır, savunmanın pozisyon alması azaltır.
 */
export function clearChance(vision: number, defPositioning: number): number {
  const M = MODEL.shot.clear;
  return applyOdds(
    M.chance,
    scale(dev(vision), M.vision) * scale(-dev(defPositioning), M.positioning),
  );
}

/** Şut türü, bölge ve pozisyon kalitesine göre taban xG. */
export function baseXg(kind: ShotKind, zone: Zone, quality: ChanceQuality): number {
  const S = MODEL.shot;
  switch (kind) {
    case "header":
      return S.headerXg;
    case "volley":
      return S.volleyXg;
    case "bicycle":
      return S.bicycleXg;
    case "cornerHeader":
      return S.cornerHeaderXg;
    case "freeKick":
      return S.freeKickXg;
    case "penalty":
      return MODEL.penalty.xg;
    case "foot":
      if (zone.band === 4) return S.boxXg[quality]! * (inBox(zone) ? 1 : S.wideBoxFactor);
      return S.outsideXg[zone.band]![isWide(zone.lane) ? 1 : 0] * (1 + S.outsideQuality * quality);
  }
}

/**
 * Havadan gelen topa (orta, korner) vuruşun tipi (GAME_DESIGN › Vuruş tipi): oranlar ortalama
 * oyuncu içindir; tekniği ve çevikliği yüksek oyuncu vole ve rövaşatayı daha sık dener. `u`
 * [0, 1) aralığında tek bir rastgele sayıdır; gerisi kafa (`header`).
 */
export function aerialShotKind(
  u: number,
  shooter: Attributes,
  rates: AerialShotRates,
  header: "header" | "cornerHeader",
): ShotKind {
  const m = scale(dev(acrobaticSkill(shooter)), MODEL.aerialShot.skill);
  const bicycle = applyOdds(rates.bicycle, m);
  if (u < bicycle) return "bicycle";
  if (u < bicycle + applyOdds(rates.volley, m)) return "volley";
  return header;
}

export interface ShotInput {
  kind: ShotKind;
  zone: Zone;
  quality: ChanceQuality;
  shooter: Attributes;
  /** Şutun çekildiği bölgedeki savunmacıların ortalama pozisyon alması (1–20). */
  defPositioning: number;
  xgMultiplier: number;
  /** Şut noktasının geometri çarpanı (`zones.ts` › `geometryFactor`). Verilmezse 1. */
  geometry?: number;
}

/** Beklenen gol değeri: ortalama bir kaleciye karşı bu şutun gol olma olasılığı. */
export function shotXg(i: ShotInput): number {
  const S = MODEL.shot;
  const m =
    i.kind === "penalty"
      ? scale(dev(shotSkill(i.shooter, i.kind)), MODEL.penalty.skill) * i.xgMultiplier
      : scale(dev(shotSkill(i.shooter, i.kind)), S.skill) *
        scale(-dev(i.defPositioning), S.pressure) *
        S.openPlayOdds *
        i.xgMultiplier;
  return round3(
    clamp(applyOdds(baseXg(i.kind, i.zone, i.quality), m * (i.geometry ?? 1)), 0.01, 0.95),
  );
}

export interface ShotOutcomeInput {
  xg: number;
  kind: ShotKind;
  zone: Zone;
  shooter: Attributes;
  defPositioning: number;
  /** Kaleci (etkin özellikleri). */
  keeper: Attributes;
  /** Karşı karşıya pozisyon (net pozisyon, ayak şutu): kalecinin çıkışı da belirleyicidir. */
  oneOnOne?: boolean;
  homeOdds: number;
}

export interface ShotOutcome {
  /** Şutun bloke edilme olasılığı. */
  block: number;
  /** Bloke edilmeyen şutun gol olma olasılığı. */
  goal: number;
  /** Bloke edilmeyen ve gol olmayan şutun kaleyi bulma (kurtarış) olasılığı. */
  onTarget: number;
}

/**
 * Şutun sonucu. Ortalama kaleci ve ev sahibi avantajı yokken bloke + gol olasılığı toplamda
 * xG'ye eşittir: (1 − block) × goal = xG. Böylece maç başı xG gerçek gol sayısıyla örtüşür.
 */
export function shotOutcome(i: ShotOutcomeInput): ShotOutcome {
  const S = MODEL.shot;
  const aerial =
    i.kind === "header" || i.kind === "cornerHeader" || i.kind === "volley" || i.kind === "bicycle";
  const blockBase = aerial ? 0.05 : inBox(i.zone) ? S.block.box : S.block.outside;
  const block =
    i.kind === "penalty"
      ? 0
      : applyOdds(blockBase, scale(dev(i.defPositioning), S.block.positioning));
  // Kaleci: şut kurtarma becerisi; karşı karşıya pozisyonda çıkışı, penaltıda soğukkanlılığı da sayılır.
  const K = MODEL.keeperMind;
  const stop = keeperSkill(i.keeper);
  const keeper =
    i.kind === "penalty"
      ? stop + keeperNerve(i.keeper)
      : i.oneOnOne
        ? stop + K.oneOnOne * (keeperClaim(i.keeper) - stop) + keeperNerve(i.keeper)
        : stop;
  const goal = applyOdds(
    Math.min(0.97, i.xg / (1 - block)),
    scale(-devKeeper(keeper), S.keeper) * i.homeOdds,
  );
  const onTarget = applyOdds(S.onTarget, scale(dev(i.shooter.technical.shooting), S.onTargetSkill));
  return { block, goal, onTarget };
}
