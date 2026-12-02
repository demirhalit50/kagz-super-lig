import type { Attributes, Role, Side, Tactic, TacticOptions, TeamInstructions } from "@kagz/shared";
import { weightedAttributeAverage } from "./ability";
import {
  drainPerMinute,
  effectiveAttributes,
  formLevel,
  type LevelShift,
  matchLevelShift,
  NO_SHIFT,
  startingCondition,
  tiredness,
} from "./condition";
import { FORMATION_SLOTS, type FormationSlot } from "./formations";
import { positionPenalty } from "./lineup";
import { ROLE_BIAS, type RoleBias } from "./model";
import { aerialSkill } from "./modifiers";
import { optionsDrain, optionsOf, tightDrain, tightReceive, tightVacate } from "./options";
import type { Rng } from "./rng";
import { attackShape, defendShape } from "./shape";
import type { EnginePlayer, EngineTeam } from "./types";
import { BANDS, LANES, ZONE_COUNT, zoneCenter, zoneKey, type Zone } from "./zones";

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
  slots: FormationSlot[];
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
  /** Taktik gücü (EngineConfig.tacticStrength): seçeneklerin kondisyon ve yerleşim etkileri için. */
  strength: number;
  /** Yakın markaj: taktikte seçilen rakip oyuncunun id'si (yoksa undefined). */
  tightTarget: string | undefined;
  /** Bu takımda rakibin yakın markajındaki yuva (−1: yok) ve rakibi markajlayan yuva (−1: yok). */
  markedSlot: number;
  markerSlot: number;
  /**
   * Yakın markaj görevindeki oyuncunun bıraktığı boşluk: bölgeye göre (kendi bakışından), o
   * oyuncunun normal savunma ağırlığındaki payı (0–1). Görev yoksa hepsi 0.
   */
  gaps: number[];
  /** Asıl talimatlar ve senaryolar (GAME_DESIGN › Senaryo taktikleri). */
  baseIns: TeamInstructions;
  scenarios: Tactic["scenarios"];
  plans: Tactic["substitutions"];
  /** Devredeki senaryo: eşit skorda asıl taktik. */
  scenario: "base" | "losing" | "winning";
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
  /** Basın toplantısı morali ve kupa ateşi: bütün özelliklere eklenen değer (yoksa 0). */
  moraleBonus: number;
  /** Etkin özellikler hesaplanırkenki yorgunluk; değişmeyen oyuncu yeniden hesaplanmaz. */
  tired: number[];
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
  /** Taktik uyumu: başarı oranı çarpanı (1 − alışma kaybı; tam uyumda 1). */
  familiarity: number;
  /** Hücumda, top bu bölgedeyken (iç bölge indeksi) her yuvanın topu alma ağırlığı. */
  attackWeights: number[][];
  /** Savunmada, top (kendi bakışından) bu bölgedeyken her yuvanın topa müdahale ağırlığı. */
  defendWeights: number[][];
  /** Savunmada, bölgeye göre müdahale edecek oyuncuların ortalama pozisyon alması (dakikada bir güncellenir). */
  defPositioning: number[];
  /** Savunmada, bölgeye göre hava gücü. */
  defAerial: number[];
  /** Savunmada, bölgeye göre hız (hız yarışları, kontra). */
  defPace: number[];
  /** Hücumda, bölgeye göre topu alacak oyuncuların hızı. */
  attackPace: number[];
  /** Hücumda, bölgeye göre topu alacak oyuncuların hava gücü. */
  attackAerial: number[];
  /** Ceza sahasında hava topu hedefi olma ağırlıkları (orta ve kornerde). */
  aerialTargets: number[];
}

/** Ağırlıkların keskinliği: küçük değer = topa en yakın oyuncu daha baskın. */
const SPREAD = 0.02;
/** Kaleci kendi ceza sahasında pas alabilir ama sık değil. */
const KEEPER_RECEIVE = 0.15;

function proximity(dx: number, dy: number): number {
  return 1 / (SPREAD + dx * dx + 0.5 * dy * dy);
}

/** Yuvanın hücumdaki yeri, top `zone` merkezindeyken (bkz. `shape.ts`). */
function attackPosition(team: TeamState, slot: number, zone: Zone): [number, number] {
  return attackShape(team.slots[slot]!, team.bias[slot]!, team.ins, zoneCenter(zone)[0]);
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

/** Moral ve kupa ateşi toplamının sınırı (özellik puanı; girdi bozuksa maçı çarpıtmasın). */
const MAX_MORALE_BONUS = 2;

export function buildTeam(team: EngineTeam, side: Side, strength = 1): TeamState {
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
  const state: TeamState = {
    side,
    shift: NO_SHIFT,
    slots,
    players,
    starters: [...players],
    bench,
    benchUsed: bench.map(() => false),
    roles,
    bias: roles.map((r) => ROLE_BIAS[r]),
    ins,
    opt: optionsOf(ins),
    strength,
    tightTarget: team.tactic.tightMarking,
    markedSlot: -1,
    markerSlot: -1,
    gaps: [],
    baseIns: ins,
    scenarios: team.tactic.scenarios,
    plans: team.tactic.substitutions,
    scenario: "base",
    plansDone: new Set(),
    subsUsed: 0,
    injured: players.map(() => false),
    attrs: [],
    condition,
    drain: [],
    form,
    moraleBonus: Math.min(
      MAX_MORALE_BONUS,
      Math.max(-MAX_MORALE_BONUS, (team.moraleBonus ?? 0) + (team.underdogBonus ?? 0)),
    ),
    tired: [],
    morale: 0,
    booked: players.map(() => false),
    sentOffAt: players.map(() => Infinity),
    leftCondition: {},
    missing: 0,
    injuryRisk: Math.max(0, team.staff?.injuryRisk ?? 1),
    familiarity: 1 - Math.min(0.5, Math.max(0, team.staff?.unfamiliarity ?? 0)),
    attackWeights: [],
    defendWeights: [],
    defPositioning: [],
    defAerial: [],
    defPace: [],
    attackPace: [],
    attackAerial: [],
    aerialTargets: [],
  };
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
  const base = drainPerMinute(state.players[slot]!, slot === 0, state.ins.pressing, state.shift);
  if (slot === 0) return base;
  return (
    base *
    optionsDrain(state.opt, state.strength) *
    (slot === state.markerSlot ? tightDrain(state.strength) : 1)
  );
}

function computeDrain(state: TeamState): void {
  state.drain = state.players.map((_, i) => slotDrain(state, i));
}

/**
 * Yakın markajı çözer (GAME_DESIGN › Ayrıntılı talimatlar): taktikte seçilen rakip oyuncu sahadaysa
 * onu, formasyonda o bölgeye en yakın saha oyuncusu takip eder. Oyuncu sahada değilse talimat
 * etkisizdir. Maç başında, oyuncu değişikliğinde ve kırmızı kartta yeniden çağrılır; hiçbir takım
 * yakın markaj seçmediyse hiçbir şey değişmez.
 */
export function resolveTightMarking(home: TeamState, away: TeamState): void {
  for (const [marking, target] of [
    [home, away],
    [away, home],
  ] as const) {
    const onPitch = (team: TeamState, i: number) => team.sentOffAt[i] === Infinity;
    const marked =
      marking.tightTarget === undefined
        ? -1
        : target.players.findIndex((p, i) => p.id === marking.tightTarget && onPitch(target, i));
    let marker = -1;
    if (marked >= 0) {
      // Hedefin sahadaki yeri, markaj yapan takımın bakışından (saha aynalanır).
      const tx = 1 - target.slots[marked]!.x;
      const ty = 1 - target.slots[marked]!.y;
      let best = Infinity;
      for (let i = 1; i < marking.players.length; i++) {
        if (!onPitch(marking, i)) continue;
        const dx = marking.slots[i]!.x - tx;
        const dy = marking.slots[i]!.y - ty;
        const distance = dx * dx + dy * dy;
        if (distance < best) {
          best = distance;
          marker = i;
        }
      }
    }
    const effective = marker >= 0 ? marked : -1;
    if (target.markedSlot !== effective) {
      target.markedSlot = effective;
      computeWeights(target);
      recomputeAggregates(target);
    }
    if (marking.markerSlot !== marker) {
      marking.markerSlot = marker;
      computeDrain(marking);
      computeWeights(marking);
      recomputeAggregates(marking);
    }
  }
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
        // Yakın markajdaki oyuncu topla daha az buluşur; markajı yapan kendi bölgesini boşaltır.
        attack.push(
          proximity(ax - zx, ay - zy) *
            (i === state.markedSlot ? tightReceive(state.strength) : 1) *
            // Markaj görevindeki oyuncu hücuma da daha az katılır.
            (i === state.markerSlot ? tightVacate(state.strength) : 1),
        );
        const [dx, dy] = defendPosition(state, i, zone);
        defend.push(proximity(dx - zx, dy - zy));
      }
      // Yakın markaj görevindeki oyuncu kendi bölgesini bırakır: ağırlığı düşer, payı boşluk olur.
      let gap = 0;
      const marker = state.markerSlot;
      if (marker >= 0 && defend[marker]! > 0) {
        gap = defend[marker]! / defend.reduce((sum, w) => sum + w, 0);
        defend[marker] = defend[marker]! * tightVacate(state.strength);
      }
      state.gaps[zoneKey(zone)] = gap;
      state.attackWeights[zoneKey(zone)] = attack;
      state.defendWeights[zoneKey(zone)] = defend;
    }
  }
}

/** Takım talimatlarını değiştirir (senaryo taktiği): yerleşim ve kondisyon kaybı yeniden hesaplanır. */
export function setInstructions(state: TeamState, ins: TeamInstructions): void {
  state.ins = ins;
  state.opt = optionsOf(ins);
  computeDrain(state);
  computeWeights(state);
  recomputeAggregates(state);
}

/**
 * Yuvaya en uygun kullanılmamış yedek: o mevkideki mevcut yetenek eksi mevki uygunluk cezası;
 * eşitlikte taktikteki sıra (kimlik değil). Uygun yedek yoksa −1. Yetenek yuvarlanmadan
 * karşılaştırılır: bütün oyuncular aynı miktarda güçlense de seçim değişmez (lig seviyesi).
 */
export function bestBenchFor(state: TeamState, slot: number): number {
  const position = state.slots[slot]!.position;
  let best = -1;
  let bestScore = -Infinity;
  state.bench.forEach((p, i) => {
    if (state.benchUsed[i]) return;
    const ability = ((weightedAttributeAverage(p.attributes, position) - 1) / 19) * 99 + 1;
    const score = ability - positionPenalty(p.position, position);
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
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
  refreshTeam(state);
  return { outId: out.id, inId: incoming.id };
}

/**
 * Etkin özellikleri ve onlara bağlı toplamları (pozisyon alma, hava gücü) günceller. Yalnızca
 * yorgunluğu değişen oyuncular yeniden hesaplanır; kondisyon eşiğin üstündeyken bir şey değişmez.
 */
export function refreshTeam(state: TeamState): void {
  let changed = false;
  for (let i = 0; i < state.players.length; i++) {
    const tired = tiredness(state.condition[i]!);
    if (state.attrs[i] && state.tired[i] === tired) continue;
    state.attrs[i] = effectiveAttributes(
      state.players[i]!.attributes,
      state.form[i]!,
      state.condition[i]!,
      state.shift,
      state.moraleBonus,
    );
    state.tired[i] = tired;
    changed = true;
  }
  if (changed) recomputeAggregates(state);
}

/**
 * Maç seviyesini iki takıma uygular (maç başında, ilk 11'lerden): etkin özellikler ve kondisyon
 * kaybı yeniden hesaplanır. Oyuna sonradan giren yedekler aynı kaymayla oynar.
 */
export function setMatchLevel(home: TeamState, away: TeamState): void {
  const shift = matchLevelShift([home.starters, away.starters]);
  for (const state of [home, away]) {
    state.shift = shift;
    computeDrain(state);
    state.attrs = [];
    refreshTeam(state);
  }
}

/** Oyuncu kırmızı kartla oyundan çıkar: topu alamaz, müdahale edemez; takım eksik kalır. */
export function sendOff(state: TeamState, slot: number, t: number): void {
  if (state.sentOffAt[slot] !== Infinity) return;
  state.sentOffAt[slot] = t;
  state.missing++;
  for (const weights of [...state.attackWeights, ...state.defendWeights]) weights[slot] = 0;
  recomputeAggregates(state);
}

/** Pozisyon alma ve hava gücü toplamları (etkin özelliklere ve ağırlıklara bağlı). */
function recomputeAggregates(state: TeamState): void {
  const positioning = state.attrs.map((a) => a.mental.positioning);
  const aerial = state.attrs.map(aerialSkill);
  const pace = state.attrs.map((a) => a.physical.pace);
  for (let k = 0; k < ZONE_COUNT; k++) {
    const attack = state.attackWeights[k]!;
    const defend = state.defendWeights[k]!;
    state.defPositioning[k] = weightedAverage(defend, positioning);
    state.defAerial[k] = weightedAverage(defend, aerial);
    state.defPace[k] = weightedAverage(defend, pace);
    state.attackPace[k] = weightedAverage(attack, pace);
    state.attackAerial[k] = weightedAverage(
      attack.map((w, i) => w * state.bias[i]!.aerial),
      aerial,
    );
  }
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

/** Penaltıyı kullanacak oyuncu: sahadaki en iyi şutçu (eşitlikte küçük yuva). */
export function penaltyTaker(state: TeamState): number {
  let best = 1;
  let bestSkill = -Infinity;
  for (let i = 1; i < state.players.length; i++) {
    if (state.sentOffAt[i] !== Infinity) continue;
    const a = state.attrs[i]!;
    const skill = 3 * a.technical.shooting + 2 * a.mental.composure;
    if (skill > bestSkill) {
      bestSkill = skill;
      best = i;
    }
  }
  return best;
}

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

/** Savunan takımda, top (savunanın bakışından) `zone` bölgesindeyken müdahale eden oyuncu. */
export const pickDefender = (team: TeamState, zone: Zone, rng: Rng): number =>
  pickSlot(team.defendWeights[zoneKey(zone)]!, rng);

/** Orta ve kornerde topa yükselen oyuncu. */
export const pickAerialTarget = (team: TeamState, rng: Rng, exclude = -1): number =>
  pickSlot(team.aerialTargets, rng, exclude);
