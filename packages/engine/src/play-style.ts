import type { PlayStyleOptions, PlayerInstruction, TeamInstructions } from "@kagz/shared";
import type { FormationSlot } from "./formations";
import { MODEL, type RoleBias } from "./model";
import { scale } from "./modifiers";
import { type Band, type Lane, zoneKey } from "./zones";

/**
 * Oyun tarzı talimatları, hedef forvet, çift markaj, oyuncu ve rakip talimatları (GAME_DESIGN ›
 * Paket 3 ayrıntıları). Saf fonksiyonlar; etkiler `s` (EngineConfig.tacticStrength) ile ölçeklenir
 * ve varsayılan seçenekte **tam olarak 1** (ya da 0) döner: talimat seçmeyen takımın maçı eskisiyle
 * birebir aynı oynanır.
 *
 * | Talimat              | Güçlü olduğu durum                          | Bedeli                                     |
 * | -------------------- | ------------------------------------------- | ------------------------------------------ |
 * | Gördüğün yerde vur   | iyi şutçular, kalabalık (defansif) savunma  | düşük xG'li çok şut, top kaybı             |
 * | Sabırlı              | daha net pozisyon                           | az şut; kalabalık savunmada pas zorlaşır   |
 * | Erken orta           | hızlı forvet                                | isabetsiz                                  |
 * | Çizgiye in           | açık savunma; çalımcı kanat geri çevirir    | önce çalım gerekir; derin blok keser       |
 * | Yerden kes           | kafası zayıf (kısa) forvet                  | kesilmesi kolay                            |
 * | Bindir / içe kat et  | dar / geniş savunan rakip                   | arkada kontra boşluğu                      |
 * | Bekler yerinde kalsın| kontra yemez                                | kanat hücumu zayıflar                      |
 * | Hedef forvet         | rakibin stoperinden güçlü, uzun forvet      | tahmin edilebilir; havada güçlü stoper     |
 * | Serbest çalım        | çalımcı kanatlar, yavaş bekler              | top kaybı ve kontra                        |
 * | Pres yönü            | o koridorda tekniği zayıf rakip             | yanlış yön gücüne oynatır; kanat boş kalır |
 * | Dar / geniş savunma  | merkezden / kanattan oynayan rakip          | kanat oyununa / ara paslara açık           |
 * | Ortayı engelle       | hava gücü yüksek rakip                      | bekler yorulur, çalımla geçilir            |
 * | İçeri davet et       | havada güçlü savunma                        | rakip daha çok orta yapar                  |
 * | Hızlı çıkar          | öne çıkmış rakip                            | hatalı çıkış, kondisyon                    |
 * | Yavaşlat             | güvenli çıkış, süre geçer                   | kontra yok                                 |
 * | Zaman geçir (önde)   | süre geçer, rakibe az zaman kalır           | sarı kart, hücum durur                     |
 * | Çift markaj          | çok güçlü tek oyuncu                        | iki oyuncu bölgesini boşaltır              |
 * | İleri çık / yerinde kal | hücumcu bek, gol atan orta saha          | arkasında boşluk / hücuma az katkı         |
 * | Daha çok şut / pas   | iyi şutçu / vizyonu iyi pasör               | zayıf yanını kullanmaz olur                |
 * | Serbest dolaş        | yaratıcı yıldız                             | takım düzeni bozulur (savunmada boşluk)    |
 * | Rakibe sert gir      | soğukkanlılığı zayıf rakip                  | faul, kart                                 |
 * | Rakibe pres yap      | kondisyonu zayıf rakip                      | pres yapan yorulur                         |
 */

const P = MODEL.playStyle;
const k = (coefficient: number, s: number) => coefficient * s;
/** Ağırlık çarpanı `w`nin `s` ile ölçeklenmiş hali (s = 0 iken 1). */
const mul = (w: number, s: number) => 1 + (w - 1) * s;
const pivot = MODEL.pivot.outfield;

/** Motorun kendi varsayılanları (shared `DEFAULT_PLAY_STYLE_OPTIONS` ile aynı; test karşılaştırır). */
export const NO_PLAY_STYLE: PlayStyleOptions = {
  shooting: "balanced",
  crossType: "mixed",
  fullBackRuns: "balanced",
  targetForward: false,
  dribbling: "balanced",
  pressDirection: "balanced",
  defensiveWidth: "normal",
  crossDefense: "normal",
  keeperDistribution: "balanced",
  timeWasting: false,
};

/** Talimatlardaki oyun tarzı seçenekleri; verilmeyen alan varsayılandır. */
export function playStyleOf(ins: Partial<TeamInstructions>): PlayStyleOptions {
  return {
    shooting: ins.shooting ?? NO_PLAY_STYLE.shooting,
    crossType: ins.crossType ?? NO_PLAY_STYLE.crossType,
    fullBackRuns: ins.fullBackRuns ?? NO_PLAY_STYLE.fullBackRuns,
    targetForward: ins.targetForward ?? NO_PLAY_STYLE.targetForward,
    dribbling: ins.dribbling ?? NO_PLAY_STYLE.dribbling,
    pressDirection: ins.pressDirection ?? NO_PLAY_STYLE.pressDirection,
    defensiveWidth: ins.defensiveWidth ?? NO_PLAY_STYLE.defensiveWidth,
    crossDefense: ins.crossDefense ?? NO_PLAY_STYLE.crossDefense,
    keeperDistribution: ins.keeperDistribution ?? NO_PLAY_STYLE.keeperDistribution,
    timeWasting: ins.timeWasting ?? NO_PLAY_STYLE.timeWasting,
  };
}

/** Oyuncu talimatı, motor içinde kimliksiz (ilk 11'deki yuvaya bağlı). */
export type PersonalStyle = Omit<PlayerInstruction, "playerId">;

export const isFullBack = (slot: FormationSlot): boolean =>
  slot.position === "LB" || slot.position === "RB";

// --- Rol: bek bindirmesi ve oyuncu talimatları ---

/**
 * Rolün oyun tarzı (bek bindirmesi) ve oyuncu talimatıyla değişmiş hali. Hiçbiri yoksa aynı nesne
 * döner. Hem motorun yerleşimi (`team.ts`) hem görsel hareket (`movement.ts`) bunu kullanır.
 */
export function styledBias(
  base: RoleBias,
  slot: FormationSlot,
  fullBackRuns: PlayStyleOptions["fullBackRuns"],
  personal: PersonalStyle | undefined,
  s: number,
): RoleBias {
  let b = base;
  const edit = (patch: Partial<RoleBias>) => {
    b = { ...b, ...patch };
  };
  if (isFullBack(slot)) {
    if (fullBackRuns === "overlap") {
      edit({
        advance: b.advance + k(P.overlapAdvance, s),
        cross: b.cross * mul(P.overlapCross, s),
      });
    } else if (fullBackRuns === "underlap") {
      edit({
        advance: b.advance + k(P.underlapAdvance, s),
        inside: b.inside + k(P.underlapInside, s),
      });
    } else if (fullBackRuns === "stay") {
      edit({ advance: b.advance + k(P.stayAdvance, s), cross: b.cross * mul(P.stayCross, s) });
    }
  }
  if (!personal) return b;
  if (personal.positioning === "getForward") {
    edit({
      advance: b.advance + k(P.forwardAdvance, s),
      shot: b.shot * mul(P.forwardShot, s),
      cross: b.cross * mul(P.forwardCross, s),
      forward: b.forward + k(P.forwardPush, s),
    });
  } else if (personal.positioning === "holdPosition") {
    edit({
      holds: s > 0,
      advance: b.advance + k(P.holdAdvance, s),
      shot: b.shot * mul(P.holdShot, s),
      forward: b.forward + k(P.holdPush, s),
    });
  }
  if (personal.focus === "shootMore") {
    edit({ shot: b.shot * mul(P.shootMore, s) });
  } else if (personal.focus === "passMore") {
    edit({
      shot: b.shot * mul(P.passMoreShot, s),
      forward: b.forward + k(P.passMorePush, s),
      dribble: b.dribble * mul(P.passMoreDribble, s),
    });
  }
  if (personal.freeRole) {
    edit({
      dribble: b.dribble * mul(P.freeRoleDribble, s),
      forward: b.forward + k(P.freeRolePush, s),
    });
  }
  return b;
}

/**
 * Oyuncu talimatının hücumda topu alma ağırlığına çarpanı: serbest dolaşan bant 2 ve ilerisinde,
 * ileri çıkan son üçte birde (bant 3–4) topla daha çok buluşur.
 */
export function involvement(personal: PersonalStyle | undefined, band: Band, s: number): number {
  if (!personal) return 1;
  return (
    (personal.freeRole && band >= 2 ? mul(P.freeRoleInvolve, s) : 1) *
    (personal.positioning === "getForward" && band >= 3 ? mul(P.forwardInvolve, s) : 1)
  );
}

/**
 * Oyuncu talimatının savunmadaki müdahale ağırlığına çarpanı: ileri çıkan ve serbest dolaşan
 * bölgesinden çekilir (1'in altı), yerinde kalan daha çok savunur.
 */
export function coverage(personal: PersonalStyle | undefined, s: number): number {
  if (!personal) return 1;
  let m = 1;
  if (personal.positioning === "getForward") m *= 1 - k(P.forwardVacate, s);
  else if (personal.positioning === "holdPosition") m *= 1 + k(P.holdCover, s);
  if (personal.freeRole) m *= 1 - k(P.freeRoleVacate, s);
  return Math.max(0, m);
}

/**
 * Savunmadan çekilen oyuncuların bıraktığı boşluk: `exposure` bölgedeki payların çekilme oranıyla
 * toplamı (yerinde kalanlarınki negatif: bölge korunur). Rakibin o bölgedeki başarı oranının
 * çarpanı; 0 iken tam olarak 1.
 */
export const exposeOdds = (exposure: number, s: number): number =>
  scale(exposure, k(P.exposeGap, s));

/** Serbest dolaşan oyuncunun pası vizyonuna duyarlı. */
export const freeRolePassOdds = (vision: number, s: number): number =>
  scale(vision - pivot, k(P.freeRoleSkill, s));

/** Daha çok pas: oyuncunun pası vizyonuna duyarlı (güçlü yanı pas olan kazanır, zayıfı kaybeder). */
export const passMorePassOdds = (vision: number, s: number): number =>
  scale(vision - pivot, k(P.passMoreSkill, s));

/**
 * Daha çok pas: oyuncunun hücum bandından ceza sahasına isabetli pasının pozisyonu bir kademe
 * iyileştirme olasılığı (yalnızca vizyonu ortalamanın üstündeyse; ortalama ve altında 0).
 */
export const passMoreCreate = (vision: number, s: number): number =>
  Math.min(1, (Math.max(0, vision - pivot) / 5) * k(P.passMoreCreate, s));

// --- Şut tercihi ---

/** Şut ağırlığı çarpanı (ceza sahası dışı; ceza sahasında yalnızca kalitesiz pozisyonda). */
export function shotWeight(
  option: PlayStyleOptions["shooting"],
  inBox: boolean,
  quality: number,
  s: number,
): number {
  if (option === "early")
    return inBox ? (quality === 0 ? mul(P.earlyBox, s) : 1) : mul(P.earlyLong, s);
  if (option === "patient") {
    return inBox ? (quality === 0 ? mul(P.patientBox, s) : 1) : mul(P.patientLong, s);
  }
  return 1;
}

/**
 * Gördüğün yerde vur: ceza sahası dışından şutun xG oran çarpanı. Aceleyle vurulur (taban bedel);
 * iyi şutçu kazanır, kötüsü kaybeder; kalabalık (defansif) savunmanın önünde boşluk vardır.
 */
export function earlyShotXg(
  option: PlayStyleOptions["shooting"],
  inBox: boolean,
  shooting: number,
  defenceMentality: number,
  s: number,
): number {
  if (option !== "early" || inBox) return 1;
  return (
    scale(-1, k(P.earlyRush, s)) *
    scale(shooting - pivot, k(P.earlySkill, s)) *
    scale(3 - defenceMentality, k(P.earlyCrowd, s))
  );
}

/** Sabırlı: ceza sahasına pasın oran çarpanı (kalabalık savunmada zorlaşır). */
export const patientOdds = (
  option: PlayStyleOptions["shooting"],
  defenceMentality: number,
  s: number,
): number =>
  option === "patient"
    ? scale(defenceMentality - 3, k(P.patientCrowd, s)) * scale(-1, k(P.patientSettle, s))
    : 1;

/** Sabırlı: ceza sahasına pasla girince pozisyon kalitesinin artma olasılığı. */
export const patientChance = (option: PlayStyleOptions["shooting"], s: number): number =>
  option === "patient" ? Math.min(1, k(P.patientQuality, s)) : 0;

// --- Orta tipi ---

/** Orta ağırlığı çarpanı (bant 3 ve 4). */
export function crossWeight(option: PlayStyleOptions["crossType"], band: Band, s: number): number {
  if (option === "early")
    return band === 3 ? mul(P.earlyCross3, s) : band === 4 ? mul(P.earlyCross4, s) : 1;
  if (option === "byline") {
    return band === 3 ? mul(P.bylineCross3, s) : band === 4 ? mul(P.bylineCross4, s) : 1;
  }
  return 1;
}

/** Çizgiye in: hücum bandında kanattaki çalım ağırlığı çarpanı. */
export const bylineDribble = (
  option: PlayStyleOptions["crossType"],
  band: Band,
  wide: boolean,
  s: number,
): number => (option === "byline" && band === 3 && wide ? mul(P.bylineDribble, s) : 1);

/**
 * Çizgiye in: çizgiden (son bant) yapılan isabetli ortanın geri çevrim olma olasılığı. Çizgiye inip
 * geri çevirmek için adamını geçmek gerekir: ortayı yapanın çalım becerisine (`dribbling`, 1–20)
 * bağlıdır. Çizgiye inmek zaman alır, savunma ceza sahasına döner: rakip ne kadar derinde
 * bekliyorsa (`depth`, `blockDepth`: 0–1) geri çevrim o kadar kesilir.
 */
export const bylineCutback = (
  option: PlayStyleOptions["crossType"],
  band: Band,
  dribbling: number,
  depth: number,
  s: number,
): number =>
  option === "byline" && band === 4
    ? Math.min(
        1,
        k(P.bylineCutback, s) *
          scale(dribbling - pivot, k(P.bylineSkill, s)) *
          Math.max(0, 1 - depth * k(P.bylineBlock, s)),
      )
    : 0;

/**
 * Ortanın hücum eden lehine oran çarpanı. `paceEdge`: ceza sahasında hücumcuların hızı −
 * savunmacılarınki; `aerialEdge`: kafa gücü farkı; `depth`: rakibin ne kadar derinde beklediği
 * (`blockDepth`, 0–1). Çizgiden orta açık savunmaya karşı isabetlidir; derinde bekleyen savunma
 * çizgiye inilene kadar ceza sahasını doldurur ve orta zorlaşır.
 */
export function crossTypeOdds(
  option: PlayStyleOptions["crossType"],
  band: Band,
  paceEdge: number,
  aerialEdge: number,
  depth: number,
  s: number,
): number {
  if (option === "early") {
    return scale(-1, k(P.earlyCrossCost, s)) * scale(paceEdge, k(P.earlyCrossPace, s));
  }
  if (option === "byline")
    return band === 4 ? scale(1 - depth * P.bylineOddsBlock, k(P.bylineOdds, s)) : 1;
  if (option === "lowCross")
    return scale(-aerialEdge, k(P.lowAerial, s)) * scale(-1, k(P.lowCost, s));
  return 1;
}

// --- Bek bindirmesi ---

/**
 * Bek bindirmesinin son üçte birde (bant 3–4) hücum eden lehine oran çarpanı. `defenceWidth`:
 * savunan takımın etkin savunma genişliği (1 dar – 5 geniş).
 */
export function fullBackOdds(
  option: PlayStyleOptions["fullBackRuns"],
  band: Band,
  lane: Lane,
  defenceWidth: number,
  s: number,
): number {
  if (band < 3) return 1;
  const wide = lane !== 1;
  if (option === "overlap") return wide ? scale(3 - defenceWidth, k(P.overlapWide, s)) : 1;
  if (option === "underlap") return wide ? 1 : scale(defenceWidth - 3, k(P.underlapCentral, s));
  if (option === "stay") return wide ? scale(-1, k(P.stayAttack, s)) : 1;
  return 1;
}

/** Açık oyunda topu kaybeden takımın bek bindirmesine göre rakibin kontra oranı çarpanı. */
export function fullBackCounter(option: PlayStyleOptions["fullBackRuns"], s: number): number {
  if (option === "overlap") return scale(1, k(P.overlapCounter, s));
  if (option === "underlap") return scale(1, k(P.underlapCounter, s));
  if (option === "stay") return scale(-1, k(P.stayCover, s));
  return 1;
}

// --- Hedef forvet ---

/** Hedef forvete oynayan takımın uzun top ağırlığı çarpanı (kaleci dahil, bant 0–3). */
export const targetLongWeight = (on: boolean, band: Band, s: number): number =>
  on && band <= 3 ? mul(P.targetLong, s) : 1;

/**
 * Hedef forvete giden uzun top ve ortanın oran çarpanı (`aerialEdge`: hedefin kafa gücü − onu
 * karşılayan stoperinki, `targetMarkerAerial`).
 */
export const targetOdds = (on: boolean, aerialEdge: number, s: number): number =>
  on ? scale(aerialEdge, k(P.targetAerial, s)) * scale(-1, k(P.targetPredictable, s)) : 1;

/** Başarılı uzun topun hedef forvete gitme olasılığı. */
export const targetShare = (s: number): number => Math.min(1, P.targetShare * s);

/** Ortada hedef forvetin hedef olma ağırlığı çarpanı. */
export const targetPickWeight = (s: number): number => 1 + k(P.targetPick, s);

// --- Çalım ---

/** Çalım ağırlığı çarpanı. */
export function dribbleWeight(option: PlayStyleOptions["dribbling"], s: number): number {
  if (option === "free") return mul(P.freeDribble, s);
  if (option === "less") return mul(P.lessDribble, s);
  return 1;
}

/** Az çalım: top pasla taşınır, takım pasa göre yerleşir; pasın hücum eden lehine oran çarpanı. */
export const dribbleStylePass = (option: PlayStyleOptions["dribbling"], s: number): number =>
  option === "less" ? scale(1, k(P.lessPass, s)) : 1;

/** Serbest çalım: başarı tekniğe ve kanatta hız farkına (`paceEdge`) daha duyarlı. */
export function dribbleStyleOdds(
  option: PlayStyleOptions["dribbling"],
  skill: number,
  paceEdge: number,
  wide: boolean,
  s: number,
): number {
  if (option !== "free") return 1;
  return (
    scale(-1, k(P.freeCost, s)) *
    scale(skill - pivot, k(P.freeSkill, s)) *
    (wide ? scale(paceEdge, k(P.freePace, s)) : 1)
  );
}

/** Serbest çalım oynayan takım çalımda topu kaybedince rakibin kontra oranı çarpanı. */
export const dribbleLossCounter = (option: PlayStyleOptions["dribbling"], s: number): number =>
  option === "free" ? scale(1, k(P.freeCounter, s)) : 1;

// --- Pres yönü ---

const forced = (option: PlayStyleOptions["pressDirection"], lane: Lane) =>
  (option === "inside" && lane === 1) || (option === "outside" && lane !== 1);

/** Savunan takımın pres yönüne göre rakibin pas koridoru ağırlığı çarpanı. */
export const forceLaneWeight = (
  option: PlayStyleOptions["pressDirection"],
  lane: Lane,
  s: number,
): number => (forced(option, lane) ? mul(P.forceShift, s) : 1);

/**
 * Zorlanan koridorda (bant 1–3) rakibin pas ve çalımının oran çarpanı: oradaki tekniğinin maçın
 * çıkış tekniğine göre farkına (`edge`, `buildTechniqueEdge`) duyarlı. Rakip zayıf koridoruna
 * zorlanırsa top kaybeder, güçlü koridoruna zorlanırsa pres boşa çıkar.
 *
 * Motor 0.52.0: fark önce mutlak ortalamaya (`pivot`, 10) göreydi. Hücumcuların tekniği savunma
 * oyuncularınınkinden yüksek olduğu için bant 1–3'te teknik ~11'di: dengi rakibe karşı tuzak
 * teknik payıyla sıfırlanıyor, pres yönü hiçbir rakipte işe yaramıyordu.
 */
export function forceOdds(
  option: PlayStyleOptions["pressDirection"],
  band: Band,
  lane: Lane,
  edge: number,
  s: number,
): number {
  if (band < 1 || band > 3 || !forced(option, lane)) return 1;
  // İçe zorlamada merkez kalabalıktır (tuzak); kanada zorlamada kanat rakibe bırakılır (alan):
  // rakip kanatta rahat ilerler ama merkezden daha az tehlike yaratır.
  const lean = option === "inside" ? scale(-1, k(P.forceTrap, s)) : scale(1, k(P.forceRoom, s));
  return scale(edge, k(P.forceSkill, s)) * lean;
}

/**
 * Bir bölgedeki hücum tekniğinin maçın çıkış tekniğine göre farkı: pres yönünün "zayıf koridor"
 * ölçüsü. Referans iki takımın bant 1–3'teki (çıkış ve orta saha) hücum tekniği ortalamasıdır;
 * böylece dengi rakipte fark ~0, orta sahası (ya da kanatları) zayıf rakipte o koridorda eksidir.
 * `technique` zorlanan takımın, `other` zorlayan takımın bölge başına (`zoneKey`) hücum tekniği.
 */
export function buildTechniqueEdge(
  technique: readonly number[],
  other: readonly number[],
  band: Band,
  lane: Lane,
): number {
  let sum = 0;
  for (const b of [1, 2, 3] as const) {
    for (const l of [0, 1, 2] as const) {
      const z = zoneKey({ band: b, lane: l });
      sum += technique[z]! + other[z]!;
    }
  }
  return technique[zoneKey({ band, lane })]! - sum / 18;
}

// --- Savunma genişliği ---

/** Savunan takımın etkin genişliği (genişlik talimatı ölçeğinde): dar daraltır, geniş açar. */
export function defensiveWidth(
  ins: TeamInstructions,
  option: PlayStyleOptions["defensiveWidth"],
  s: number,
): number {
  if (option === "narrow") return ins.width - k(P.widthShift, s);
  if (option === "wide") return ins.width + k(P.widthShift, s);
  return ins.width;
}

/**
 * Dar savunmanın son üçte birdeki ek etkisi (motor 0.52.0), rakibin aksiyonu için oran çarpanı:
 * merkezden son üçte bire ya da ceza sahasına pas ve uzun top ÷(1+k `narrowShut`); kanattan
 * (kanat koridoruna ya da kanattan ceza sahasına) pas, uzun top ve orta ×(1+k `narrowOpen`).
 * Genişlik kaymasının (`defensiveWidth`) etkisi küçüktür ve genişlik kaydırıcısıyla ortaktır;
 * seçenek merkezden oynayan rakibe karşı kazandırır, kanattan oynayana karşı kaybettirir. Ceza
 * sahasındaki çalım (her rakipte en büyük xG kaynağı) dışarıda kalır: yoksa dar savunma her rakibe
 * kazandırıyordu. Diğer seçeneklerde 1.
 */
export function narrowOdds(
  option: PlayStyleOptions["defensiveWidth"],
  wide: boolean,
  s: number,
): number {
  if (option !== "narrow") return 1;
  return wide ? scale(1, k(P.narrowOpen, s)) : scale(-1, k(P.narrowShut, s));
}

// --- Ortaya karşı ---

/** Savunan takımın ortaya karşı talimatına göre rakibin orta ağırlığı çarpanı. */
export const crossDefenseWeight = (option: PlayStyleOptions["crossDefense"], s: number): number =>
  option === "invite" ? mul(P.inviteMore, s) : 1;

/** Ortanın hücum eden lehine oran çarpanı (`aerialEdge`: ceza sahasında kafa gücü farkı). */
export function crossDefenseOdds(
  option: PlayStyleOptions["crossDefense"],
  aerialEdge: number,
  s: number,
): number {
  if (option === "block") return scale(-1, k(P.blockCross, s));
  if (option === "invite") {
    return scale(aerialEdge, k(P.inviteAerial, s)) * scale(1, k(P.inviteFree, s));
  }
  return 1;
}

/** Ortayı engelleyen bekler kanatta çalımla geçilir; içeri davet eden merkezi kapatır. */
export function crossDefenseOpenPlay(
  option: PlayStyleOptions["crossDefense"],
  band: Band,
  lane: Lane,
  dribble: boolean,
  s: number,
): number {
  if (band < 3) return 1;
  if (option === "block" && dribble && lane !== 1) return scale(1, k(P.blockDribble, s));
  if (option === "invite" && lane === 1) return scale(-1, k(P.inviteCentral, s));
  return 1;
}

// --- Kaleci dağıtımı ---

/**
 * Hızlı çıkar: kaleci topu (açık oyunda) alınca kontraya çıkma olasılığı; rakip ne kadar öne
 * çıkmışsa (savunma hattı ve oyun anlayışı) o kadar yüksek.
 */
export function fastKeeperChance(
  option: PlayStyleOptions["keeperDistribution"],
  defensiveLine: number,
  mentality: number,
  s: number,
): number {
  if (option !== "fast") return 0;
  return Math.min(1, k(P.fastCounter, s) * scale(defensiveLine - 3 + (mentality - 3), P.fastLine));
}

/** Kalecinin pası ve uzun topu: hızlı çıkarken hatalı, yavaşlatırken güvenli. */
export function keeperPassOdds(option: PlayStyleOptions["keeperDistribution"], s: number): number {
  if (option === "fast") return scale(-1, k(P.fastError, s));
  if (option === "slow") return scale(1, k(P.slowSafe, s));
  return 1;
}

/** Yavaşlat: kalecinin topu beklettiği süre (saniye). */
export const keeperHold = (option: PlayStyleOptions["keeperDistribution"], s: number): number =>
  option === "slow" ? k(P.slowSeconds, s) : 0;

// --- Zaman geçir ---

/** Zaman geçirme yalnızca öndeyken (`diff` takımın gözünden skor farkı) etkilidir. */
export const wasting = (ps: PlayStyleOptions, diff: number): boolean => ps.timeWasting && diff > 0;

/** Ölü topta geçen ek süre (saniye) ve oyuncunun sarı kart görme olasılığı. */
export const wasteSeconds = (s: number): number => k(P.wasteSeconds, s);
export const wasteCard = (s: number): number => Math.min(1, k(P.wasteCard, s));
/** Zaman geçiren takımın şut ağırlığı çarpanı ve ileri pas payından çıkan miktar. */
export const wasteShot = (s: number): number => scale(-1, k(P.wasteShot, s));
export const wasteForward = (s: number): number => k(P.wasteForward, s);

// --- Kondisyon ---

/**
 * Oyun tarzı ve görevlerin bir yuvanın kondisyon kaybına etkisi: hızlı kaleci çıkışı herkesi,
 * ortayı engellemek bekleri yorar; pres yapan ve pres yenen oyuncu daha çok yorulur.
 */
export function styleDrain(
  ps: PlayStyleOptions,
  slot: FormationSlot,
  duty: { presser: boolean; pressed: boolean },
  s: number,
): number {
  return (
    (ps.keeperDistribution === "fast" ? 1 + k(P.fastDrain, s) : 1) *
    (ps.crossDefense === "block" && isFullBack(slot) ? 1 + k(P.blockDrain, s) : 1) *
    (duty.presser ? 1 + k(P.pressDrain, s) : 1) *
    (duty.pressed ? 1 + k(P.pressTire, s) : 1)
  );
}

// --- Çift markaj ---

/** Çift markajdaki oyuncunun topu alma ağırlığı çarpanı. */
export const doubleReceive = (s: number): number => Math.max(0, 1 - k(P.doubleReceive, s));
/** Çift markajdaki oyuncunun pas, çalım ve top kontrolünde hücum eden lehine oran çarpanı. */
export const doubleSuccess = (s: number): number => scale(-1, k(P.doubleSuccess, s));
/** Çift markajı yapan iki oyuncunun kendi bölgesindeki savunma ağırlığı ve hücuma katılım çarpanı. */
export const doubleVacate = (s: number): number => Math.max(0, 1 - k(P.doubleVacate, s));

// --- Rakip oyuncuya talimat ---

/** Sert girilen oyuncunun top kontrolü ve çalımı (soğukkanlılığı zayıfsa daha çok etkilenir). */
export const hardTackleOdds = (composure: number, s: number): number =>
  scale(-1, k(P.hardWin, s)) * scale(composure - pivot, k(P.hardComposure, s));
/** Sert girilen oyuncuya faul, kart ve sakatlık çarpanları. */
export const hardFoul = (s: number): number => scale(1, k(P.hardFoul, s));
export const hardCard = (s: number): number => scale(1, k(P.hardCard, s));
export const hardInjury = (s: number): number => 1 + k(P.hardInjury, s);
/** Pres yapılan oyuncunun pası ve top kontrolü (kondisyon özelliği zayıfsa daha çok etkilenir). */
export const pressOnOdds = (stamina: number, s: number): number =>
  scale(-1, k(P.pressOn, s)) * scale(stamina - pivot, k(P.pressStamina, s));
