import type {
  Attributes,
  PerScenario,
  PlayStyleOptions,
  Role,
  Scenario,
  SetPieceOptions,
  Side,
  Tactic,
  TacticOptions,
  TeamInstructions,
} from "@kagz/shared";
import { weightedAttributeAverage } from "./ability";
import {
  captainRelief,
  drainPerMinute,
  effectiveAttributes,
  formLevel,
  type LevelShift,
  matchAttributes,
  matchLevelShift,
  NO_SHIFT,
  startingCondition,
  tiredness,
} from "./condition";
import { FORMATION_SLOTS, type FormationSlot } from "./formations";
import { positionPenalty } from "./lineup";
import { POSITION_PENALTY_GK } from "./position-penalty";
import { MODEL, ROLE_BIAS, type RoleBias } from "./model";
import {
  aerialSkill,
  crossSkill,
  defendSkill,
  longThrowSkill,
  passSkill,
  pressSkill,
} from "./modifiers";
import { optionsDrain, optionsOf, tightDrain, tightReceive, tightVacate } from "./options";
import {
  coverage,
  involvement,
  isFullBack,
  playStyleOf,
  styleDrain,
  styledBias,
  doubleReceive,
  doubleVacate,
  type PersonalStyle,
} from "./play-style";
import type { Rng } from "./rng";
import { setPiecesOf } from "./set-pieces";
import { attackShape, defendShape } from "./shape";
import type { EnginePlayer, EngineTeam } from "./types";
import { BANDS, LANES, ZONE_COUNT, zoneCenter, zoneDistanceSq, zoneKey, type Zone } from "./zones";

/**
 * Takımın sahadaki dizilişi: her oyuncunun (yuva indeksine göre) formasyon yeri, rolü ve taktik
 * uyumu. Asıl diziliş ve senaryo formasyonları (paket 2) maç başında hazırlanır; oyuncunun
 * indeksi hiç değişmez, senaryoda yalnızca yeri ve rolü değişir (kareler ve olaylar indeksle eşleşir).
 */
export interface TeamShape {
  formation: Tactic["formation"];
  slots: FormationSlot[];
  roles: Role[];
  bias: RoleBias[];
  /** Başarı oranı çarpanı (1 − alışma kaybı; tam uyumda 1). */
  familiarity: number;
}

/**
 * Bir takımın maç içindeki sabit bilgisi ve oyuncu seçimi.
 *
 * Kimlikten bağımsızlık: oyunculara yalnızca dizilim yuvası indeksiyle erişilir. Seçim ağırlıkları
 * formasyon yuvasının sahadaki yerinden, rolden ve talimatlardan gelir; id ya da isimden değil.
 */
export interface TeamState {
  side: Side;
  /** Maç seviyesi kayması (iki takımda aynı; `setMatchLevel`). */
  shift: LevelShift;
  /**
   * Bölge savunmasının okumasına banda göre eklenen kayma (`MODEL.defence.level`): maç başında iki
   * takımın ortalaması referans düzeye çekilir, iki takıma aynı kayma uygulanır. Maç seviyesi
   * uygulanmadan önce 0.
   */
  readShift: number[];
  /** Şu anki dizilişin formasyonu (`slots` bunun yuvalarıdır). */
  formation: Tactic["formation"];
  slots: FormationSlot[];
  /** Dizilişin rolleri (oyun tarzı ve oyuncu talimatı uygulanmadan; `bias` bunlardan türer). */
  shapeBias: RoleBias[];
  /** Yuva indeksine göre sahadaki oyuncular (0 = kaleci). Oyuncu değişikliğinde güncellenir. */
  players: EnginePlayer[];
  /** Maça başlayan ilk 11 (çıktıdaki kadro). */
  starters: EnginePlayer[];
  /** Yedekler (taktikteki sırayla) ve oyuna girip girmedikleri. */
  bench: EnginePlayer[];
  benchUsed: boolean[];
  roles: Role[];
  bias: RoleBias[];
  /** O anki takım talimatları (senaryoya göre değişir). */
  ins: TeamInstructions;
  /** Talimatlardaki ayrıntılı seçenekler, varsayılanlarla doldurulmuş (`options.ts`). */
  opt: TacticOptions;
  /** Duran top talimatları, varsayılanlarla doldurulmuş (`set-pieces.ts`). */
  sp: SetPieceOptions;
  /** Oyun tarzı talimatları, varsayılanlarla doldurulmuş (`play-style.ts`). */
  ps: PlayStyleOptions;
  /**
   * Oyuncu talimatları ilk 11'deki yuvaya göre (paket 3). Senaryoya göre değişmez; yalnızca o yuvada
   * maça başlayan oyuncu oynarken geçerlidir (oyuna giren talimatsız oynar).
   */
  personal: (PersonalStyle | undefined)[];
  /**
   * Oyuncu talimatının sahibi, yuvaya göre: talimat yalnızca o oyuncu o yuvada oynarken geçerlidir.
   * Başta ilk 11; canlı taktik değişikliği o an sahadakilere yeni talimat verir.
   */
  personalOwners: EnginePlayer[];
  /** Maç başındaki oyuncu talimatları (görsel hareket zaman çizelgesinin başlangıcı). */
  basePersonal: (PersonalStyle | undefined)[];
  /**
   * Canlı taktik değişikliği devreye girdi mi (GAME_DESIGN › Canlı taktik değişikliği). Girdiyse
   * senaryolar kapanır; takım menajerin son taktiğiyle oynar.
   */
  live: boolean;
  /**
   * Menajer canlı yayını izliyor mu (Halit kararı, 2026-12-06). İzlerken antrenör karışmaz:
   * otomatik oyuncu değişikliği (sakatlık, yorgunluk, senaryo listesi) ve senaryo geçişi olmaz.
   */
  watched: boolean;
  /** Taktikte seçilen hedef forvetin ilk 11'deki yuvası (−1: seçilmedi). */
  targetChoice: number;
  /**
   * Taktikte seçilen vurucuların ilk 11'deki yuvası (−1: seçilmedi ya da ilk 11'de değil). Oyuncu
   * oyundan çıkınca (değişiklik, kırmızı kart) motor seçer.
   */
  takers: { penalty: number; freeKick: number; corner: number };
  /**
   * Kaptanın ilk 11'deki yuvası (GAME_DESIGN › Vurucular ve kaptan): taktikte seçilen oyuncu;
   * seçilmediyse ya da ilk 11'de değilse motor seçer (`pickCaptain`). Maç boyunca değişmez: kaptan
   * oyundan çıkınca etki biter, yeni kaptan atanmaz (`concedingRelief`).
   */
  captain: number;
  /** Taktik gücü (EngineConfig.tacticStrength): seçeneklerin kondisyon ve yerleşim etkileri için. */
  strength: number;
  /** Yakın markaj: taktikte seçilen rakip oyuncunun id'si (yoksa undefined). */
  tightTarget: string | undefined;
  /** Çift markaj (paket 3): rakip oyuncunun id'si (yoksa undefined). */
  doubleTarget: string | undefined;
  /** Rakip oyunculara talimatlar (paket 3): id ve eylem. */
  orders: { id: string; action: "hardTackle" | "press" }[];
  /** Bu takımda rakibin yakın markajındaki yuva (−1: yok) ve rakibi markajlayan yuva (−1: yok). */
  markedSlot: number;
  markerSlot: number;
  /** Bu takımda rakibin çift markajındaki yuva (−1: yok) ve rakibi çift markajlayan yuvalar. */
  doubleMarkedSlot: number;
  doubleMarkers: number[];
  /** Rakibin sert girdiği ve pres yaptığı yuvalar (bu takımda); rakibe pres yapan yuvalar. */
  hardOn: boolean[];
  pressedOn: boolean[];
  pressers: number[];
  /**
   * Yakın markaj görevindeki oyuncunun bıraktığı boşluk: bölgeye göre (kendi bakışından), o
   * oyuncunun normal savunma ağırlığındaki payı (0–1). Görev yoksa hepsi 0.
   */
  gaps: number[];
  /**
   * Oyuncu talimatıyla savunmadan çekilen oyuncuların bıraktığı boşluk: bölgeye göre, payları
   * çarpı çekilme oranı (0–1). Talimat yoksa hepsi 0.
   */
  exposure: number[];
  /** Asıl talimatlar ve senaryolar (GAME_DESIGN › Senaryo taktikleri). */
  baseIns: TeamInstructions;
  scenarios: Tactic["scenarios"];
  plans: Tactic["substitutions"];
  /** Asıl diziliş ve senaryo formasyonları (paket 2); geçersiz senaryo formasyonu yok sayılır. */
  baseShape: TeamShape;
  shapes: PerScenario<TeamShape>;
  /** Devredeki senaryo (öncelikle, yalnızca tanımlı olanlardan); hiçbiri uymuyorsa asıl taktik. */
  scenario: Scenario | "base";
  /** İlk 20 dakikada gol yedi mi ("erken gol yiyince" senaryosu). */
  concededEarly: boolean;
  /** Yapılan (ya da artık yapılamayacak) senaryo değişiklikleri: "losing:0" gibi. */
  plansDone: Set<string>;
  /** Kullanılan oyuncu değişikliği hakkı. */
  subsUsed: number;
  /** Sahadaki sakat oyuncular (yuvaya göre). */
  injured: boolean[];
  /** O anki etkin özellikler (görünen özellikler + günün formu, yorgunluk düşülmüş). */
  attrs: Attributes[];
  /** O anki kondisyon (0–100). */
  condition: number[];
  /** Dakika başına kondisyon kaybı (maç boyunca sabit). */
  drain: number[];
  /** Günün formu (−2…+2). */
  form: number[];
  /**
   * Bütün özelliklere eklenen değerler (yoksa 0; `attributeBonus`): basın toplantısı morali (medya
   * düşkününde iki katı), kupa ateşi ve büyük maçta hırslı oyuncunun artısı.
   */
  pressBonus: number;
  underdogBonus: number;
  ambitiousBonus: number;
  /** Oyuncu moralinin seviye başına etkisi (`EngineConfig.moraleEffect`). */
  moraleEffect: number;
  /** Etkin özellikler hesaplanırkenki yorgunluk; değişmeyen oyuncu yeniden hesaplanmaz. */
  tired: number[];
  /**
   * Etkin özellikler hesaplanırkenki mevki dışı oynama kaybı (`positionLoss`): yuvası ya da oyuncusu
   * değişen (oyuncu değişikliği, senaryo formasyonu, canlı taktik) yeniden hesaplanır.
   */
  positionLoss: number[];
  /** Maç içi moral (−1…+1). */
  morale: number;
  /** Sarı kart görmüş oyuncular. */
  booked: boolean[];
  /** Oyundan atılma anı (saniye); atılmadıysa Infinity. */
  sentOffAt: number[];
  /** Oyundan çıkan oyuncuların çıktıkları andaki kondisyonu (oyuncu id'sine göre). */
  leftCondition: Record<string, number>;
  /** Kırmızı kartla eksik oyuncu sayısı. */
  missing: number;
  /** Sakatlık riski çarpanı (kondisyoner; nötr 1). */
  injuryRisk: number;
  /**
   * Analistin karşı taktik etkisi (1 + değer; yoksa 1): taktiklerin birbirini kesmesi tablosundaki
   * etkilerden takımın lehine olanların çarpanı (bkz. `actions.ts › matchup`).
   */
  counterBoost: number;
  /** Taktik uyumu: başarı oranı çarpanı (1 − alışma kaybı; tam uyumda 1). */
  familiarity: number;
  /** Hücumda, top bu bölgedeyken (iç bölge indeksi) her yuvanın topu alma ağırlığı. */
  attackWeights: number[][];
  /** Savunmada, top (kendi bakışından) bu bölgedeyken her yuvanın topa müdahale ağırlığı. */
  defendWeights: number[][];
  /**
   * Savunmada, bölgeye göre müdahale edecek oyuncuların ortalama okuması (dakikada bir güncellenir):
   * kendi yarı sahasında `defendSkill` (pozisyon alma, müdahale, karar verme), rakip yarı sahada
   * `pressSkill` (çalışkanlık, pozisyon alma, karar verme, hız), orta bantta ikisinin ortalaması.
   */
  defPositioning: number[];
  /** Savunmada, bölgeye göre hava gücü. */
  defAerial: number[];
  /** Savunmada, bölgeye göre hız (hız yarışları, kontra). */
  defPace: number[];
  /** Hücumda, bölgeye göre topu alacak oyuncuların hızı. */
  attackPace: number[];
  /** Hücumda, bölgeye göre topu alacak oyuncuların hava gücü. */
  attackAerial: number[];
  /** Hücumda, bölgeye göre topu alacak oyuncuların pas tekniği (pres yönü). */
  attackTechnique: number[];
  /** Savunmada, bölgeye göre kapatan oyuncuların çalışkanlığı (pas yolu ve top kontrolü baskısı). */
  defWorkRate: number[];
  /** Hücumda, bölgeye göre topu isteyen oyuncuların çalışkanlığı (boşa çıkma). */
  attackWorkRate: number[];
  /** Sahadaki saha oyuncularının ortalama çalışkanlığı (geri koşu, yoğun pres). */
  workRate: number;
  /** Ceza sahasında hava topu hedefi olma ağırlıkları (orta ve kornerde). */
  aerialTargets: number[];
}

/** Ağırlıkların keskinliği: küçük değer = topa en yakın oyuncu daha baskın. */
const SPREAD = 0.02;
/** Kaleci kendi ceza sahasında pas alabilir ama sık değil. */
const KEEPER_RECEIVE = 0.15;
/**
 * Yola çıkmış topu alacak savunmacının seçiminde yakınlığın keskinliği (m; bkz. `pickInterceptor`): topun
 * geldiği bölgenin bu kadar dışında duran oyuncunun payı dörtte bire, iki katı uzaktakinin 1/25'e
 * iner. 30 maçta ekranda, kesilen pası en yakın duran savunmacının aldığı oran: 3 m %83, 5 m %81,
 * 8 m %77 (yakınlık yokken %54); 5 m'de bölgenin kenarında duran oyuncu hâlâ seçilebilir.
 */
const NEAR_REACH = 5;

function proximity(dx: number, dy: number): number {
  return 1 / (SPREAD + dx * dx + 0.5 * dy * dy);
}

/** Yuvanın hücumdaki yeri, top `zone` merkezindeyken (bkz. `shape.ts`). */
function attackPosition(team: TeamState, slot: number, zone: Zone): [number, number] {
  return attackShape(
    team.slots[slot]!,
    team.bias[slot]!,
    team.ins,
    zoneCenter(zone)[0],
    team.strength,
  );
}

/**
 * Top takıma göreli (`x`, `y`) noktasına giderken dizilişte o noktaya en yakın duran saha oyuncusu
 * (kaleci, `exclude` ve oyundan atılanlar hariç); yoksa −1. Yalnızca görsel seçimlerde kullanılır
 * (ör. taca çıkan pasın gittiği arkadaş): rastgele sayı tüketmez.
 */
export function nearestOutfield(team: TeamState, x: number, y: number, exclude = -1): number {
  let best = -1;
  let bestD = Infinity;
  for (let i = 1; i < team.slots.length; i++) {
    if (i === exclude || team.sentOffAt[i] !== Infinity) continue;
    const [px, py] = attackShape(team.slots[i]!, team.bias[i]!, team.ins, x, team.strength);
    // Saha boyu ene göre uzun: mesafe metreye yakın ölçülür (105 × 68).
    const d = (px - x) * (px - x) * 2.4 + (py - y) * (py - y);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/** Yuvanın hücumdaki yeri (takıma göreli), top boyda `ballX`'teyken (bkz. `shape.ts`). */
export function attackSpot(team: TeamState, slot: number, ballX: number): [number, number] {
  return attackShape(team.slots[slot]!, team.bias[slot]!, team.ins, ballX, team.strength);
}

/** Yuvanın savunmadaki yeri (takıma göreli), top kendi bakışından (`ballX`, `ballY`)'deyken. */
export function defendSpot(
  team: TeamState,
  slot: number,
  ballX: number,
  ballY: number,
): [number, number] {
  return defendShape(team.slots[slot]!, team.ins, ballX, ballY);
}

/** Yuvanın savunmadaki yeri, top (kendi bakışından) `zone` merkezindeyken (bkz. `shape.ts`). */
function defendPosition(team: TeamState, slot: number, zone: Zone): [number, number] {
  const [bx, by] = zoneCenter(zone);
  return defendShape(team.slots[slot]!, team.ins, bx, by);
}

function weightedAverage(weights: readonly number[], values: readonly number[]): number {
  let sw = 0;
  let sv = 0;
  for (let i = 0; i < weights.length; i++) {
    sw += weights[i]!;
    sv += weights[i]! * values[i]!;
  }
  return sw > 0 ? sv / sw : 10;
}

/**
 * Moral, kupa ateşi ve kişilik artısı toplamının sınırı (özellik puanı; girdi bozuksa maçı
 * çarpıtmasın).
 */
const MAX_ATTRIBUTE_BONUS = 2;

const clampLoss = (loss: number | undefined) => 1 - Math.min(0.5, Math.max(0, loss ?? 0));

/**
 * Senaryo formasyonları: her oyuncu indeksi için yeni yeri ve rolü. Şekil ilk 11'in hepsini
 * içermiyorsa ya da kaleci (0. yuva) değişiyorsa yok sayılır (shared şeması da reddeder).
 * Taktik uyumu: sunucunun o senaryo için verdiği alışma kaybı (yoksa kayıp yok).
 */
function scenarioShapes(team: EngineTeam, players: EnginePlayer[]): PerScenario<TeamShape> {
  const out: PerScenario<TeamShape> = {};
  for (const [key, shape] of Object.entries(team.tactic.scenarioShapes ?? {}) as [
    Scenario,
    NonNullable<Tactic["scenarioShapes"]>[Scenario],
  ][]) {
    if (!shape) continue;
    const layout = FORMATION_SLOTS[shape.formation];
    const entries = players.map((p) => shape.lineup.find((e) => e.playerId === p.id));
    if (entries.some((e) => !e || !layout[e.slot]) || entries[0]!.slot !== 0) continue;
    if (new Set(entries.map((e) => e!.slot)).size !== players.length) continue;
    const roles = entries.map((e) => e!.role);
    out[key] = {
      formation: shape.formation,
      slots: entries.map((e) => layout[e!.slot]!),
      roles,
      bias: roles.map((r) => ROLE_BIAS[r]),
      familiarity:
        shape.formation === team.tactic.formation
          ? clampLoss(team.staff?.unfamiliarity)
          : clampLoss(team.staff?.scenarioUnfamiliarity?.[key]),
    };
  }
  return out;
}

/**
 * Kaptan seçilmediyse motor seçer: ilk 11'den soğukkanlılık ve karar verme ortalaması (görünen
 * özellikler) en yüksek oyuncu; eşitlikte küçük yuva. Kimliğe değil yalnızca özelliklere bakar.
 */
function pickCaptain(players: readonly EnginePlayer[]): number {
  const score = (p: EnginePlayer) => p.attributes.mental.composure + p.attributes.mental.decisions;
  let best = 0;
  for (let i = 1; i < players.length; i++) {
    if (score(players[i]!) > score(players[best]!)) best = i;
  }
  return best;
}

/**
 * Kaptanın, takımı gol yediğinde moral düşüşünü azaltma oranı (0–1). Kaptan sahada değilse
 * (değiştirildi, kırmızı kart gördü, sakatlandı) 0: etki biter, yeni kaptan atanmaz.
 */
export function concedingRelief(state: TeamState, maxRelief: number): number {
  const slot = state.captain;
  if (
    slot < 0 ||
    state.players[slot] !== state.starters[slot] ||
    state.sentOffAt[slot] !== Infinity ||
    state.injured[slot]
  ) {
    return 0;
  }
  return captainRelief(state.players[slot]!, maxRelief);
}

/** Oyuncu moralinin seviyesi (−2…+2; yoksa 0). */
export const moraleLevel = (p: Pick<EnginePlayer, "morale">) =>
  Math.max(-2, Math.min(2, Math.round(p.morale ?? 0)));

/**
 * Oyuncunun bütün özelliklerine eklenen değer: basın toplantısı morali (medya düşkününde
 * `MODEL.personality.mediaMorale` katı), oyuncunun kendi morali (GAME_DESIGN › Oyuncu morali),
 * kupa ateşi ve büyük maçta hırslı oyuncunun artısı (GAME_DESIGN › Kişilik maçta). Toplam
 * ±`MAX_ATTRIBUTE_BONUS` ile sınırlıdır.
 */
function attributeBonus(state: TeamState, p: EnginePlayer): number {
  const press =
    p.personality === "mediaDarling"
      ? state.pressBonus * MODEL.personality.mediaMorale
      : state.pressBonus;
  const morale = moraleLevel(p) * state.moraleEffect;
  const big = p.personality === "ambitious" ? state.ambitiousBonus : 0;
  return Math.min(
    MAX_ATTRIBUTE_BONUS,
    Math.max(-MAX_ATTRIBUTE_BONUS, press + morale + state.underdogBonus + big),
  );
}

/**
 * `ambitiousBonus`: büyük maçta (derbi, kupa finali, play-off) hırslı oyuncunun bütün
 * özelliklerine eklenen değer (`EngineConfig.personality.ambitiousBonus`; yoksa 0).
 * `moraleEffect`: oyuncu moralinin seviye başına etkisi (`EngineConfig.moraleEffect`; yoksa 0).
 */
export function buildTeam(
  team: EngineTeam,
  side: Side,
  strength = 1,
  ambitiousBonus = 0,
  moraleEffect = 0,
): TeamState {
  const slots = FORMATION_SLOTS[team.tactic.formation];
  const byId = new Map(team.players.map((p) => [p.id, p]));
  const players: EnginePlayer[] = new Array(11);
  const roles: Role[] = new Array(11);
  for (const entry of team.tactic.lineup) {
    const p = byId.get(entry.playerId);
    if (!p) throw new Error(`Dizilimdeki oyuncu kadroda yok: ${entry.playerId}`);
    players[entry.slot] = p;
    roles[entry.slot] = entry.role;
  }
  for (let i = 0; i < 11; i++) if (!players[i]) throw new Error(`Boş dizilim yuvası: ${i}`);

  const bench = team.tactic.bench.map((id) => {
    const p = byId.get(id);
    if (!p) throw new Error(`Yedekteki oyuncu kadroda yok: ${id}`);
    return p;
  });

  const ins = team.tactic.instructions;
  const condition = players.map(startingCondition);
  const form = players.map(formLevel);
  const baseShape: TeamShape = {
    formation: team.tactic.formation,
    slots,
    roles,
    bias: roles.map((r) => ROLE_BIAS[r]),
    familiarity: clampLoss(team.staff?.unfamiliarity),
  };
  const personal = players.map((p) => {
    const found = team.tactic.playerInstructions?.find((x) => x.playerId === p.id);
    if (!found) return undefined;
    const { playerId: _id, ...rest } = found;
    return Object.keys(rest).length > 0 ? rest : undefined;
  });
  personal[0] = undefined; // kaleciye oyuncu talimatı yok (şema da reddeder)
  const state: TeamState = {
    side,
    shift: NO_SHIFT,
    readShift: BANDS.map(() => 0),
    formation: team.tactic.formation,
    slots,
    shapeBias: baseShape.bias,
    players,
    starters: [...players],
    bench,
    benchUsed: bench.map(() => false),
    roles,
    bias: baseShape.bias,
    ins,
    opt: optionsOf(ins),
    sp: setPiecesOf(ins),
    ps: playStyleOf(ins),
    personal,
    personalOwners: [...players],
    basePersonal: personal,
    live: false,
    watched: false,
    targetChoice: players.findIndex((p) => p.id === team.tactic.targetForwardId),
    takers: {
      penalty: players.findIndex((p) => p.id === team.tactic.setPieceTakers?.penalty),
      freeKick: players.findIndex((p) => p.id === team.tactic.setPieceTakers?.freeKick),
      corner: players.findIndex((p) => p.id === team.tactic.setPieceTakers?.corner),
    },
    captain: -1,
    strength,
    tightTarget: team.tactic.tightMarking,
    doubleTarget: team.tactic.doubleMarking,
    orders: (team.tactic.opponentInstructions ?? []).map((o) => ({
      id: o.playerId,
      action: o.action,
    })),
    markedSlot: -1,
    markerSlot: -1,
    doubleMarkedSlot: -1,
    doubleMarkers: [],
    hardOn: players.map(() => false),
    pressedOn: players.map(() => false),
    pressers: [],
    gaps: [],
    exposure: [],
    baseIns: ins,
    scenarios: team.tactic.scenarios,
    plans: team.tactic.substitutions,
    baseShape,
    shapes: scenarioShapes(team, players),
    scenario: "base",
    concededEarly: false,
    plansDone: new Set(),
    subsUsed: 0,
    injured: players.map(() => false),
    attrs: [],
    condition,
    drain: [],
    form,
    pressBonus: team.moraleBonus ?? 0,
    underdogBonus: team.underdogBonus ?? 0,
    ambitiousBonus: Math.max(0, ambitiousBonus),
    moraleEffect: Math.max(0, moraleEffect),
    tired: [],
    positionLoss: [],
    morale: 0,
    booked: players.map(() => false),
    sentOffAt: players.map(() => Infinity),
    leftCondition: {},
    missing: 0,
    injuryRisk: Math.max(0, team.staff?.injuryRisk ?? 1),
    counterBoost: 1 + Math.min(1, Math.max(0, team.staff?.counterBonus ?? 0)),
    familiarity: baseShape.familiarity,
    attackWeights: [],
    defendWeights: [],
    defPositioning: [],
    defAerial: [],
    defPace: [],
    attackPace: [],
    attackAerial: [],
    attackTechnique: [],
    defWorkRate: [],
    attackWorkRate: [],
    workRate: MODEL.pivot.outfield,
    aerialTargets: [],
  };
  const chosenCaptain = players.findIndex((p) => p.id === team.tactic.setPieceTakers?.captain);
  state.captain = chosenCaptain >= 0 ? chosenCaptain : pickCaptain(players);
  restyle(state);
  computeDrain(state);
  computeWeights(state);
  if (state.attackWeights.length !== ZONE_COUNT) throw new Error("Bölge tablosu eksik");
  refreshTeam(state);
  return state;
}

/**
 * Yuvadaki oyuncunun dakika başına kondisyon kaybı: özellikler, yaş ve pres; ayrıntılı
 * talimatlar (adam adama yorar, topu tutmak dinlendirir) ve yakın markaj görevi.
 */
function slotDrain(state: TeamState, slot: number): number {
  const base = drainPerMinute(
    state.players[slot]!,
    slot === 0,
    state.ins.pressing,
    state.shift,
    state.ins.tempo,
  );
  if (slot === 0) return base;
  return (
    base *
    optionsDrain(state.opt, state.strength) *
    (slot === state.markerSlot || state.doubleMarkers.includes(slot)
      ? tightDrain(state.strength)
      : 1) *
    styleDrain(
      state.ps,
      state.slots[slot]!,
      { presser: state.pressers.includes(slot), pressed: state.pressedOn[slot]! },
      state.strength,
    )
  );
}

/** Talimatın sahibi (maça başlayan ya da canlı değişiklikte talimat alan) o yuvada oynuyorsa oyuncu talimatı (paket 3); yoksa undefined. */
export function personalAt(state: TeamState, slot: number): PersonalStyle | undefined {
  return state.players[slot] === state.personalOwners[slot] ? state.personal[slot] : undefined;
}

/**
 * Rolleri oyun tarzı (bek bindirmesi) ve oyuncu talimatlarıyla yeniden kurar. Yerleşim ağırlıkları
 * çağıran tarafından yeniden hesaplanmalı.
 */
function restyle(state: TeamState): void {
  state.bias = state.shapeBias.map((b, i) =>
    i === 0
      ? b
      : styledBias(b, state.slots[i]!, state.ps.fullBackRuns, personalAt(state, i), state.strength),
  );
}

/**
 * Hedef forvet (paket 3): taktikte seçilen oyuncu sahadaysa o; değilse sahadaki forvetlerden (ST)
 * kafa gücü en yüksek olan, forvet yoksa en ilerideki saha oyuncularından.
 */
export function targetSlot(state: TeamState): number {
  const chosen = chosenTaker(state, state.targetChoice);
  if (chosen >= 0) return chosen;
  let best = -1;
  let bestKey = -Infinity;
  for (let i = 1; i < state.players.length; i++) {
    if (state.sentOffAt[i] !== Infinity) continue;
    // Önce forvetler (ST), sonra en ilerideki; eşitlikte kafa gücü, sonra küçük yuva.
    const key =
      (state.slots[i]!.position === "ST" ? 1000 : state.slots[i]!.x * 100) +
      aerialSkill(state.attrs[i]!);
    if (key > bestKey) {
      bestKey = key;
      best = i;
    }
  }
  return best;
}

/**
 * Hedef forveti karşılayan oyuncunun kafa gücü (paket 3): sahadaki stoperlerden (CB) havada en
 * güçlü olanı. Stoper yoksa `null` (çağıran bölgenin savunma ortalamasını kullanır).
 */
export function targetMarkerAerial(state: TeamState): number | null {
  let best: number | null = null;
  for (let i = 1; i < state.players.length; i++) {
    if (state.sentOffAt[i] !== Infinity || state.slots[i]!.position !== "CB") continue;
    const a = aerialSkill(state.attrs[i]!);
    if (best === null || a > best) best = a;
  }
  return best;
}

function computeDrain(state: TeamState): void {
  state.drain = state.players.map((_, i) => slotDrain(state, i));
}

/** `marking` takımının `exclude` dışındaki sahadaki saha oyuncularından hedefe en yakın olanı. */
function nearestTo(
  marking: TeamState,
  target: TeamState,
  slot: number,
  exclude: readonly number[],
): number {
  // Hedefin sahadaki yeri, markaj yapan takımın bakışından (saha aynalanır).
  const tx = 1 - target.slots[slot]!.x;
  const ty = 1 - target.slots[slot]!.y;
  let best = Infinity;
  let found = -1;
  for (let i = 1; i < marking.players.length; i++) {
    if (marking.sentOffAt[i] !== Infinity || exclude.includes(i)) continue;
    const dx = marking.slots[i]!.x - tx;
    const dy = marking.slots[i]!.y - ty;
    const distance = dx * dx + dy * dy;
    if (distance < best) {
      best = distance;
      found = i;
    }
  }
  return found;
}

const sameList = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);
const sameFlags = (a: readonly boolean[], b: readonly boolean[]) => a.every((v, i) => v === b[i]);

/**
 * Markaj ve rakip oyuncu görevlerini çözer (GAME_DESIGN › Ayrıntılı talimatlar, Paket 3):
 * - yakın markaj: seçilen rakip sahadaysa onu formasyonda o bölgeye en yakın saha oyuncusu takip eder,
 * - çift markaj: seçilen rakibi en yakın iki saha oyuncusu (yakın markajcı hariç) takip eder,
 * - rakibe sert gir / pres yap: hedef sahadaysa işaretlenir; presi en yakın saha oyuncusu yapar.
 * Hedef sahada değilse görev etkisizdir. Maç başında, oyuncu değişikliğinde, kırmızı kartta ve
 * diziliş değişince yeniden çağrılır; hiçbir görev seçilmediyse hiçbir şey değişmez.
 */
export function resolveMarking(home: TeamState, away: TeamState): void {
  for (const [marking, target] of [
    [home, away],
    [away, home],
  ] as const) {
    const onPitch = (team: TeamState, i: number) => team.sentOffAt[i] === Infinity;
    const find = (id: string | undefined) =>
      id === undefined ? -1 : target.players.findIndex((p, i) => p.id === id && onPitch(target, i));

    const marked = find(marking.tightTarget);
    const marker = marked >= 0 ? nearestTo(marking, target, marked, []) : -1;
    const effective = marker >= 0 ? marked : -1;

    const doubled = find(marking.doubleTarget);
    const markers: number[] = [];
    if (doubled >= 0) {
      for (let n = 0; n < 2; n++) {
        const m = nearestTo(marking, target, doubled, [marker, ...markers]);
        if (m >= 0) markers.push(m);
      }
    }
    const doubleEffective = markers.length > 0 ? doubled : -1;

    const hardOn = target.players.map(() => false);
    const pressedOn = target.players.map(() => false);
    const pressers: number[] = [];
    for (const order of marking.orders) {
      const slot = find(order.id);
      if (slot < 0) continue;
      if (order.action === "hardTackle") hardOn[slot] = true;
      else {
        pressedOn[slot] = true;
        const presser = nearestTo(marking, target, slot, []);
        if (presser >= 0) pressers.push(presser);
      }
    }

    let targetWeights = false;
    let targetDrain = false;
    if (target.markedSlot !== effective) {
      target.markedSlot = effective;
      targetWeights = true;
    }
    if (target.doubleMarkedSlot !== doubleEffective) {
      target.doubleMarkedSlot = doubleEffective;
      targetWeights = true;
    }
    if (!sameFlags(target.hardOn, hardOn)) target.hardOn = hardOn;
    if (!sameFlags(target.pressedOn, pressedOn)) {
      target.pressedOn = pressedOn;
      targetDrain = true;
    }
    if (targetDrain) computeDrain(target);
    if (targetWeights) {
      computeWeights(target);
      recomputeAggregates(target);
    }

    let markingChanged = false;
    let markingDrain = false;
    if (marking.markerSlot !== marker) {
      marking.markerSlot = marker;
      markingChanged = true;
    }
    if (!sameList(marking.doubleMarkers, markers)) {
      marking.doubleMarkers = markers;
      markingChanged = true;
    }
    if (!sameList(marking.pressers, pressers)) {
      marking.pressers = pressers;
      markingDrain = true;
    }
    if (markingChanged || markingDrain) computeDrain(marking);
    if (markingChanged) {
      computeWeights(marking);
      recomputeAggregates(marking);
    }
  }
}

/**
 * Markaj görevindeki oyuncunun kendi bölgesindeki savunma ağırlığı ve hücuma katılım çarpanı:
 * yakın markajcı işi tek başına yapar, çift markajda iki oyuncu paylaşır (görevi yoksa 1).
 */
function vacate(state: TeamState, slot: number): number {
  if (slot === state.markerSlot) return tightVacate(state.strength);
  return state.doubleMarkers.includes(slot) ? doubleVacate(state.strength) : 1;
}

/**
 * Markajcının bıraktığı boşluğun büyüklüğü, yakın markajcınınkine göre (1): çift markajcı bölgesini
 * daha az bıraktığı için boşluğu da o oranda küçüktür.
 */
function gapShare(state: TeamState, slot: number): number {
  return slot === state.markerSlot ? 1 : MODEL.playStyle.doubleVacate / MODEL.options.tightVacate;
}

/**
 * Yerleşime bağlı topu alma ve müdahale ağırlıkları (talimatlara bağlı: genişlik, hat). Kırmızı
 * kart gören oyuncunun ağırlığı 0'dır.
 */
function computeWeights(state: TeamState): void {
  for (const band of BANDS) {
    for (const lane of LANES) {
      const zone: Zone = { band, lane };
      const [zx, zy] = zoneCenter(zone);
      const attack: number[] = [];
      const defend: number[] = [];
      for (let i = 0; i < 11; i++) {
        if (state.sentOffAt[i] !== Infinity) {
          attack.push(0);
          defend.push(0);
          continue;
        }
        if (i === 0) {
          // Kaleci yalnızca kendi ceza sahasında pas alır; savunmada şutlarda ayrıca hesaplanır.
          const [gx, gy] = attackPosition(state, 0, zone);
          attack.push(band === 0 ? KEEPER_RECEIVE * proximity(gx - zx, gy - zy) : 0);
          defend.push(0);
          continue;
        }
        const [ax, ay] = attackPosition(state, i, zone);
        const personal = personalAt(state, i);
        // Yakın markajdaki oyuncu topla daha az buluşur; markajı yapan kendi bölgesini boşaltır.
        attack.push(
          proximity(ax - zx, ay - zy) *
            (i === state.markedSlot ? tightReceive(state.strength) : 1) *
            (i === state.doubleMarkedSlot ? doubleReceive(state.strength) : 1) *
            // Markaj görevindeki oyuncu hücuma da daha az katılır.
            vacate(state, i) *
            // Serbest dolaşan oyuncu hücumda topla daha çok buluşur (oyuncu talimatı).
            involvement(personal, band, state.strength),
        );
        const [dx, dy] = defendPosition(state, i, zone);
        defend.push(proximity(dx - zx, dy - zy));
      }
      // Oyuncu talimatıyla savunmadan çekilen (ya da yerinde kalan) oyuncular: payları çarpı
      // çekilme oranı boşluk olur. Talimat yoksa hiçbir şey değişmez.
      let exposure = 0;
      let total = -1;
      for (let i = 1; i < 11; i++) {
        const cover = coverage(personalAt(state, i), state.strength);
        if (cover === 1 || defend[i]! <= 0) continue;
        if (total < 0) total = defend.reduce((sum, w) => sum + w, 0);
        // Çekilen boşluk bırakır (pozitif), yerinde kalan bölgeyi korur (negatif).
        exposure += (defend[i]! / total) * (1 - cover);
        defend[i] = defend[i]! * cover;
      }
      state.exposure[zoneKey(zone)] = exposure;
      // Markaj görevindeki oyuncular (yakın ve çift) kendi bölgesini bırakır: ağırlığı düşer, payı
      // boşluk olur.
      let gap = 0;
      for (const marker of [state.markerSlot, ...state.doubleMarkers]) {
        if (marker < 0 || defend[marker]! <= 0) continue;
        gap += (gapShare(state, marker) * defend[marker]!) / defend.reduce((sum, w) => sum + w, 0);
      }
      for (const marker of [state.markerSlot, ...state.doubleMarkers]) {
        if (marker >= 0) defend[marker] = defend[marker]! * vacate(state, marker);
      }
      state.gaps[zoneKey(zone)] = gap;
      state.attackWeights[zoneKey(zone)] = attack;
      state.defendWeights[zoneKey(zone)] = defend;
    }
  }
}

/**
 * Senaryo tanımlı mı: talimatı, oyuncu değişikliği ya da (geçerli) formasyonu var. Tanımsız senaryo
 * devreye girmez; öncelikte sıradaki uyan senaryoya geçilir.
 */
export function hasScenario(state: TeamState, key: Scenario): boolean {
  return (
    Object.keys(state.scenarios?.[key] ?? {}).length > 0 ||
    (state.plans?.[key]?.length ?? 0) > 0 ||
    state.shapes[key] !== undefined
  );
}

/**
 * Devredeki senaryo (GAME_DESIGN › Paket 2 ayrıntıları), öncelik sırasıyla: 10 kişi kalınca > son 15
 * dakika (berabere) > erken gol yiyince (geride, ilk yarı) > geride / önde. Yalnızca tanımlı
 * senaryolar sayılır; hiçbiri yoksa asıl taktik. `diff` takımın gözünden skor farkı, `t` saniye.
 */
export function activeScenario(state: TeamState, diff: number, t: number): Scenario | "base" {
  const S = MODEL.scenarios;
  const fits: [Scenario, boolean][] = [
    ["downToTen", state.missing > 0],
    ["drawingLate", diff === 0 && t >= S.lateFrom * 60],
    ["concededEarly", state.concededEarly && diff < 0 && t < S.earlyUntil * 60],
    ["losing", diff < 0],
    ["winning", diff > 0],
  ];
  for (const [key, fit] of fits) if (fit && hasScenario(state, key)) return key;
  return "base";
}

/**
 * Senaryonun dizilişine geçer (formasyonu yoksa asıl diziliş). Değiştiyse true döner; yerleşim
 * ağırlıkları çağıran tarafından yeniden hesaplanmalı (`setInstructions` ya da `relayout`).
 */
export function setShape(state: TeamState, key: Scenario | "base"): boolean {
  const shape = (key === "base" ? undefined : state.shapes[key]) ?? state.baseShape;
  if (state.slots === shape.slots) return false;
  state.formation = shape.formation;
  state.slots = shape.slots;
  state.roles = shape.roles;
  state.shapeBias = shape.bias;
  state.familiarity = shape.familiarity;
  restyle(state);
  return true;
}

/**
 * Canlı taktik değişikliğinin dizilişi: formasyon ve sahadaki oyuncuların (kimliğe göre) yuvası ve
 * rolü. Sahadaki her oyuncu bir kez yazılmalı, kaleci (0. yuva indeksi) kale yuvasında kalmalı;
 * kırmızı kart görenler boş kalan yuvalara sırayla konur. Geçersizse null (değişiklik yok sayılır).
 */
export function liveShape(
  state: TeamState,
  formation: Tactic["formation"],
  lineup: readonly { playerId: string; slot: number; role: Role }[],
  loss: number | undefined,
): TeamShape | null {
  const layout = FORMATION_SLOTS[formation];
  const n = state.players.length;
  const at: number[] = new Array(n).fill(-1);
  const roles: Role[] = new Array(n);
  const used = new Set<number>();
  for (const e of lineup) {
    const i = state.players.findIndex(
      (p, k) => p.id === e.playerId && state.sentOffAt[k] === Infinity,
    );
    if (i < 0 || at[i]! >= 0 || used.has(e.slot) || !layout[e.slot]) return null;
    at[i] = e.slot;
    roles[i] = e.role;
    used.add(e.slot);
  }
  for (let i = 0; i < n; i++) {
    if (at[i]! >= 0) continue;
    if (state.sentOffAt[i] === Infinity) return null;
    // Atılan oyuncu: boş kalan ilk yuva (kaleci atıldıysa kale yuvası).
    let free = 0;
    while (used.has(free)) free++;
    at[i] = free;
    roles[i] = state.roles[i]!;
    used.add(free);
  }
  if (at[0] !== 0) return null;
  return {
    formation,
    slots: at.map((k) => layout[k]!),
    roles,
    bias: roles.map((r) => ROLE_BIAS[r]),
    familiarity: clampLoss(loss),
  };
}

/** Dizilişi doğrudan değiştirir (canlı taktik). Ardından `retune` çağrılmalı. */
export function applyShape(state: TeamState, shape: TeamShape): void {
  state.formation = shape.formation;
  state.slots = shape.slots;
  state.roles = shape.roles;
  state.shapeBias = shape.bias;
  state.familiarity = shape.familiarity;
}

/**
 * Canlı taktik değişikliğinden sonra etkin özellikler (yuvası değişenin mevki kaybı), roller,
 * kondisyon kaybı, yerleşim ağırlıkları ve toplamlar yeniden hesaplanır.
 */
export function retune(state: TeamState): void {
  refreshAttributes(state);
  restyle(state);
  computeDrain(state);
  computeWeights(state);
  recomputeAggregates(state);
}

/**
 * Diziliş değişince etkin özellikler (yuvası değişenin mevki kaybı), yerleşim ağırlıkları ve
 * toplamlar yeniden hesaplanır.
 */
export function relayout(state: TeamState): void {
  refreshAttributes(state);
  computeWeights(state);
  recomputeAggregates(state);
}

/** Takım talimatlarını değiştirir (senaryo taktiği): yerleşim ve kondisyon kaybı yeniden hesaplanır. */
export function setInstructions(state: TeamState, ins: TeamInstructions): void {
  state.ins = ins;
  state.opt = optionsOf(ins);
  state.sp = setPiecesOf(ins);
  state.ps = playStyleOf(ins);
  refreshAttributes(state);
  restyle(state);
  computeDrain(state);
  computeWeights(state);
  recomputeAggregates(state);
}

/**
 * Mevki dışı oynayan oyuncunun maçta saha özelliklerinden (teknik, zihinsel, fiziksel) düşülen
 * değer (GAME_DESIGN › Mevki dışı oynama; Halit isteği, 2026-12-08): yuvadaki mevkiye göre ceza
 * (güç ölçeği, 1–100) özellik ölçeğine (1–20) çevrilir: ceza × 19/99 (−3 ≈ −0,58, −25 ≈ −4,8).
 * Bütün saha özelliklerinden aynı değer düştüğü için oyuncunun o yuvadaki gücü tam ceza kadar
 * azalır (ekrandaki "yuvadaki güç" ile aynı). Kendi mevkisinde 0.
 *
 * Kaleci ↔ saha kuralı aynı: kaleci saha yuvasına (ya da tersi) seçilemez; yine de oraya düşerse
 * ek kayıp yok (kalecinin saha, saha oyuncusunun kalecilik özellikleri zaten çok düşük).
 */
export function positionLoss(
  player: FormationSlot["position"],
  slot: FormationSlot["position"],
): number {
  const penalty = positionPenalty(player, slot);
  return penalty >= POSITION_PENALTY_GK ? 0 : (penalty * 19) / 99;
}

/** Oyuncunun bir yuvadaki gücü (1–100): o mevkideki yetenek eksi mevki cezası. */
function slotScore(
  attributes: Attributes,
  player: FormationSlot["position"],
  slot: FormationSlot["position"],
): number {
  return (
    ((weightedAttributeAverage(attributes, slot) - 1) / 19) * 99 + 1 - positionPenalty(player, slot)
  );
}

/**
 * Yuvaya en uygun kullanılmamış yedek: o mevkideki mevcut yetenek eksi mevki uygunluk cezası;
 * eşitlikte taktikteki sıra (kimlik değil). Uygun yedek yoksa −1. Yetenek yuvarlanmadan
 * karşılaştırılır: bütün oyuncular aynı miktarda güçlense de seçim değişmez (lig seviyesi).
 * `maxPenalty` verilirse mevki cezası bundan büyük yedek seçilmez (kaleci yuvasına saha oyuncusu,
 * saha yuvasına kaleci girmez).
 */
export function bestBenchFor(state: TeamState, slot: number, maxPenalty = Infinity): number {
  const position = state.slots[slot]!.position;
  let best = -1;
  let bestScore = -Infinity;
  state.bench.forEach((p, i) => {
    if (state.benchUsed[i]) return;
    if (positionPenalty(p.position, position) > maxPenalty) return;
    const score = slotScore(p.attributes, p.position, position);
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}

/**
 * Yorgunluk değişikliği için yedek (Halit isteği, 2026-12-06): kaleci yorgunluktan değişmez;
 * yalnızca aynı ya da yakın mevkiden (`MODEL.substitutions.fatigueMaxPenalty`) bir yedek girer ve
 * yedeğin yuvadaki gücü, çıkanın yorgunlukla düşmüş gücünden `fatigueMaxDrop` puandan fazla
 * düşükse değişiklik yapılmaz. Yoksa −1.
 */
export function fatigueBenchFor(state: TeamState, slot: number): number {
  const position = state.slots[slot]!.position;
  if (position === "GK") return -1;
  const b = bestBenchFor(state, slot, MODEL.substitutions.fatigueMaxPenalty);
  if (b < 0) return -1;
  const out = state.players[slot]!;
  const incoming = state.bench[b]!;
  // Maç seviyesi kayması ikisinden de çıkarılır: iki takım birlikte güçlense de karar değişmez.
  const tiredNow = effectiveAttributes(out.attributes, 0, state.condition[slot]!, state.shift);
  const fresh = effectiveAttributes(
    incoming.attributes,
    0,
    startingCondition(incoming),
    state.shift,
  );
  const drop =
    slotScore(tiredNow, out.position, position) - slotScore(fresh, incoming.position, position);
  return drop <= MODEL.substitutions.fatigueMaxDrop ? b : -1;
}

/**
 * Oyuncu değişikliği: yedek, çıkanın yuvasına ve rolüne geçer; kendi maça giriş kondisyonu ve
 * günün formuyla oynar. Çıkan ve giren oyuncunun kimliğini döner.
 */
export function substitute(
  state: TeamState,
  slot: number,
  benchIndex: number,
): { outId: string; inId: string } {
  const out = state.players[slot]!;
  const incoming = state.bench[benchIndex]!;
  state.players[slot] = incoming;
  state.benchUsed[benchIndex] = true;
  state.subsUsed++;
  state.leftCondition[out.id] = state.condition[slot]!;
  state.condition[slot] = startingCondition(incoming);
  state.form[slot] = formLevel(incoming);
  state.drain[slot] = slotDrain(state, slot);
  state.booked[slot] = false;
  state.injured[slot] = false;
  state.attrs[slot] = undefined as unknown as Attributes; // refreshTeam yeniden hesaplar
  if (state.personal[slot]) {
    // Oyuncu talimatı maça başlayan oyuncuya aitti; oyuna giren talimatsız oynar.
    restyle(state);
    computeWeights(state);
  }
  refreshTeam(state);
  return { outId: out.id, inId: incoming.id };
}

/**
 * Etkin özellikleri günceller; değişen olduysa true. Yalnızca yorgunluğu ya da mevki dışı oynama
 * kaybı (yuvası, oyuncusu) değişen oyuncular yeniden hesaplanır; kondisyon eşiğin üstündeyken ve
 * diziliş aynıyken bir şey değişmez.
 */
function refreshAttributes(state: TeamState): boolean {
  let changed = false;
  for (let i = 0; i < state.players.length; i++) {
    const player = state.players[i]!;
    const tired = tiredness(state.condition[i]!);
    const loss = positionLoss(player.position, state.slots[i]!.position);
    if (state.attrs[i] && state.tired[i] === tired && state.positionLoss[i] === loss) continue;
    state.attrs[i] = effectiveAttributes(
      matchAttributes(player),
      state.form[i]!,
      state.condition[i]!,
      state.shift,
      attributeBonus(state, player),
      loss,
    );
    state.tired[i] = tired;
    state.positionLoss[i] = loss;
    changed = true;
  }
  return changed;
}

/**
 * Etkin özellikleri ve onlara bağlı toplamları (pozisyon alma, hava gücü) günceller (bkz.
 * `refreshAttributes`).
 */
export function refreshTeam(state: TeamState): void {
  if (refreshAttributes(state)) recomputeAggregates(state);
}

/**
 * Maç seviyesini iki takıma uygular (maç başında, ilk 11'lerden): etkin özellikler ve kondisyon
 * kaybı yeniden hesaplanır. Oyuna sonradan giren yedekler aynı kaymayla oynar.
 */
export function setMatchLevel(home: TeamState, away: TeamState): void {
  const shift = matchLevelShift([home.starters, away.starters]);
  for (const state of [home, away]) {
    state.shift = shift;
    state.readShift = BANDS.map(() => 0);
    computeDrain(state);
    state.attrs = [];
    refreshTeam(state);
  }
  // Okuma düzeyi: iki takımın banda göre ortalaması referansa çekilir (aynı kayma iki takıma).
  const readShift = BANDS.map((band) => {
    let sum = 0;
    for (const state of [home, away]) {
      for (const lane of LANES) sum += state.defPositioning[zoneKey({ band, lane })]!;
    }
    return MODEL.defence.level[band]! - sum / (2 * LANES.length);
  });
  for (const state of [home, away]) {
    state.readShift = readShift;
    recomputeAggregates(state);
  }
}

/**
 * Oyuncu kırmızı kartla oyundan çıkar: topu alamaz, müdahale edemez; takım eksik kalır. Yerleşim
 * ağırlıkları baştan hesaplanır: atılan oyuncunun payı sıfırlanır, markaj boşluğu (`gaps`) ve
 * oyuncu talimatının açığı (`exposure`) kalan on kişiye göre yeniden paylaşılır.
 */
export function sendOff(state: TeamState, slot: number, t: number): void {
  if (state.sentOffAt[slot] !== Infinity) return;
  state.sentOffAt[slot] = t;
  state.missing++;
  computeWeights(state);
  recomputeAggregates(state);
}

/**
 * Bek bindirmesinin takım düzeyindeki etkisi (son üçte birdeki oran, kontra açığı) için geçerli
 * seçenek: sahada bek (LB/RB yuvası) yoksa "balanced". Beksiz formasyonda (3-5-2, 3-4-3) ya da
 * iki bek de atıldıysa seçenek ne fayda ne bedel getirir.
 */
export function teamFullBackRuns(state: TeamState): PlayStyleOptions["fullBackRuns"] {
  const runs = state.ps.fullBackRuns;
  if (runs === "balanced") return runs;
  for (let i = 1; i < state.slots.length; i++) {
    if (isFullBack(state.slots[i]!) && state.sentOffAt[i] === Infinity) return runs;
  }
  return "balanced";
}

/** Pozisyon alma ve hava gücü toplamları (etkin özelliklere ve ağırlıklara bağlı). */
function recomputeAggregates(state: TeamState): void {
  const reading = state.attrs.map(defendSkill);
  const pressing = state.attrs.map(pressSkill);
  const aerial = state.attrs.map(aerialSkill);
  const pace = state.attrs.map((a) => a.physical.pace);
  const technique = state.attrs.map(passSkill);
  const workRate = state.attrs.map((a) => a.mental.workRate);
  const duty = state.slots.map((slot) => MODEL.defence.duty[slot.position]);
  for (let k = 0; k < ZONE_COUNT; k++) {
    const attack = state.attackWeights[k]!;
    const defend = state.defendWeights[k]!;
    // Okumada savunma görevi olan mevkilerin payı daha büyük; kendi yarı sahasında savunma okuması,
    // rakip yarı sahada önde baskı okuması (bant: kendi bakışı).
    const readers = defend.map((w, i) => w * duty[i]!);
    const band = Math.floor(k / LANES.length);
    const deep = MODEL.defence.deepShare[band]!;
    state.defPositioning[k] =
      deep * weightedAverage(readers, reading) +
      (1 - deep) * weightedAverage(readers, pressing) +
      state.readShift[band]!;
    state.defAerial[k] = weightedAverage(defend, aerial);
    state.defPace[k] = weightedAverage(defend, pace);
    state.attackPace[k] = weightedAverage(attack, pace);
    state.attackTechnique[k] = weightedAverage(attack, technique);
    state.defWorkRate[k] = weightedAverage(defend, workRate);
    state.attackWorkRate[k] = weightedAverage(attack, workRate);
    state.attackAerial[k] = weightedAverage(
      attack.map((w, i) => w * state.bias[i]!.aerial),
      aerial,
    );
  }
  let sum = 0;
  let n = 0;
  for (let i = 1; i < workRate.length; i++) {
    if (state.sentOffAt[i] !== Infinity) continue;
    sum += workRate[i]!;
    n++;
  }
  state.workRate = n ? sum / n : MODEL.pivot.outfield;
  const box = state.attackWeights[zoneKey({ band: 4, lane: 1 })]!;
  state.aerialTargets = box.map((w, i) =>
    i === 0 ? 0 : w * Math.max(1, aerial[i]! - 4) * state.bias[i]!.aerial,
  );
}

/**
 * Maçta oynayan her oyuncunun maçı bıraktığı andaki kondisyonu (0–100, bir ondalık): sahada
 * bitirenler için son değer, değiştirilenler için çıktıkları an. Sunucu maçlar arası toparlanmayı
 * bundan hesaplar (GAME_DESIGN › Oyuncu durumu: maça giriş kondisyonu).
 */
export function finalCondition(state: TeamState): Record<string, number> {
  const out: Record<string, number> = {};
  const round = (v: number) => Math.round(v * 10) / 10;
  for (const [id, value] of Object.entries(state.leftCondition)) out[id] = round(value);
  state.players.forEach((p, slot) => {
    out[p.id] = round(state.condition[slot]!);
  });
  return out;
}

/** Sahadaki saha oyuncularının ortalama kondisyonu (presin yorgunluğu için). */
export function averageCondition(state: TeamState): number {
  let sum = 0;
  let n = 0;
  for (let i = 1; i < state.condition.length; i++) {
    if (state.sentOffAt[i] !== Infinity) continue;
    sum += state.condition[i]!;
    n++;
  }
  return n ? sum / n : 100;
}

/** Sahadaki saha oyuncularından beceri puanı en yüksek olan (eşitlikte küçük yuva). */
function bestOutfield(state: TeamState, skill: (a: Attributes) => number): number {
  let best = 1;
  let bestSkill = -Infinity;
  for (let i = 1; i < state.players.length; i++) {
    if (state.sentOffAt[i] !== Infinity) continue;
    const value = skill(state.attrs[i]!);
    if (value > bestSkill) {
      bestSkill = value;
      best = i;
    }
  }
  return best;
}

const shooterSkill = (a: Attributes) => 3 * a.technical.shooting + 2 * a.mental.composure;

/** Taktikte seçilen vurucu hâlâ sahadaysa (oyundan çıkmadı, kırmızı kart görmedi) yuvası; yoksa −1. */
export function chosenTaker(state: TeamState, slot: number): number {
  return slot >= 0 &&
    state.players[slot] === state.starters[slot] &&
    state.sentOffAt[slot] === Infinity
    ? slot
    : -1;
}

/**
 * Duran top vurucusu (GAME_DESIGN › Paket 2 ayrıntıları): taktikte seçilen oyuncu sahadaysa o;
 * değilse motor seçer: penaltıda ve serbest vuruş şutunda en iyi şutçu, korner ve serbest vuruş
 * ortasında en iyi ortacı.
 */
export function setPieceTaker(
  state: TeamState,
  kind: "penalty" | "freeKickShot" | "freeKickCross" | "corner",
): number {
  const chosen = chosenTaker(
    state,
    kind === "penalty"
      ? state.takers.penalty
      : kind === "corner"
        ? state.takers.corner
        : state.takers.freeKick,
  );
  if (chosen >= 0) return chosen;
  return bestOutfield(
    state,
    kind === "penalty" || kind === "freeKickShot" ? shooterSkill : crossSkill,
  );
}

/** Sahadaki en iyi uzun taç atan (GAME_DESIGN › Taç; motor seçer). */
export const longThrower = (state: TeamState): number => bestOutfield(state, longThrowSkill);

/** Penaltıyı kullanacak oyuncu (penaltı atışlarında ilk vurucu sırası için de). */
export const penaltyTaker = (state: TeamState): number => setPieceTaker(state, "penalty");

/** Ağırlıklı yuva seçimi; `exclude` yuvası seçilmez. Tek bir `rng.next()` tüketir. */
export function pickSlot(weights: readonly number[], rng: Rng, exclude = -1): number {
  let total = 0;
  for (let i = 0; i < weights.length; i++) if (i !== exclude) total += weights[i]!;
  let r = rng.next() * total;
  let last = -1;
  for (let i = 0; i < weights.length; i++) {
    if (i === exclude || weights[i]! <= 0) continue;
    last = i;
    r -= weights[i]!;
    if (r < 0) return i;
  }
  if (last < 0) throw new Error("Seçilebilecek oyuncu yok");
  return last;
}

/** Hücum eden takımda topu `zone` bölgesinde alacak oyuncu. */
export const pickReceiver = (team: TeamState, zone: Zone, rng: Rng, exclude = -1): number =>
  pickSlot(team.attackWeights[zoneKey(zone)]!, rng, exclude);

/**
 * Savunan takımda, (savunanın bakışından) `zone` bölgesinde topu süren ya da alan rakiple ikili
 * mücadeleye giren oyuncu: müdahale ağırlığına (`defendWeights`: yerleşim, markaj, oyuncu talimatı)
 * göre seçilir. Yola çıkmış topa uzananı `pickInterceptor` seçer.
 */
export const pickDefender = (team: TeamState, zone: Zone, rng: Rng): number =>
  pickSlot(team.defendWeights[zoneKey(zone)]!, rng);

/**
 * Savunan takımda, yola çıkmış top (savunanın bakışından) `zone` bölgesine gelirken onu alan oyuncu
 * (pası kesen, uzun topu kazanan, şutu engelleyen, ortayı uzaklaştıran): topun geldiği yere en
 * yakın duranlardan seçilir. Müdahale ağırlığı bölgeye yakınlıkla çarpılır: oyuncunun, top
 * `ballZone`'dayken (topun çıktığı bölge; verilmezse top zaten `zone`'dadır) dizilişte durduğu yer
 * bölgenin içindeyse tam pay, dışındaysa uzaklıkla hızla azalan pay (`NEAR_REACH`). Top henüz
 * vuranın ayağındayken durulan yer ölçülür: ekranda oyuncular topun o anki yerine göre dizilidir.
 *
 * Önceden yalnızca ağırlıkla kura çekiliyordu (uzak oyuncuların toplam payı ~%35): kesilen pasların
 * yarısına yakınını en yakın duran değil, 15–25 m öteden gelen bir savunmacı alıyordu. İkili
 * mücadelede (`pickDefender`) yakınlık kullanılmaz: diziliş savunma hattını topun gerisinde tutar,
 * yakınlıkla top kapmaların ve kartların neredeyse hepsi orta saha ile forvete kayıyordu.
 * Takım toplamları (`defPositioning` vb.) değişmez: sonuç olasılıkları aynıdır, yalnızca kimin
 * aldığı değişir. Tek bir `rng.next()` tüketir; yalnızca dört işlem kullanılır.
 */
export function pickInterceptor(
  team: TeamState,
  zone: Zone,
  rng: Rng,
  ballZone: Zone = zone,
): number {
  const [bx, by] = zoneCenter(ballZone);
  const weights = team.defendWeights[zoneKey(zone)]!.map((w, i) => {
    if (w <= 0) return 0;
    const [x, y] = defendShape(team.slots[i]!, team.ins, bx, by);
    const near = 1 / (1 + zoneDistanceSq(zone, x, y) / (NEAR_REACH * NEAR_REACH));
    return w * near * near;
  });
  return pickSlot(weights, rng);
}

/** Orta ve kornerde topa yükselen oyuncu. */
export const pickAerialTarget = (team: TeamState, rng: Rng, exclude = -1): number =>
  pickSlot(team.aerialTargets, rng, exclude);
