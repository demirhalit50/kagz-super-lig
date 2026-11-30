import type { Attributes, Role, Side, TeamInstructions } from "@kagz/shared";
import {
  drainPerMinute,
  effectiveAttributes,
  formLevel,
  startingCondition,
  tiredness,
} from "./condition";
import { FORMATION_SLOTS, type FormationSlot } from "./formations";
import { ROLE_BIAS, type RoleBias } from "./model";
import { aerialSkill } from "./modifiers";
import type { Rng } from "./rng";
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
  slots: FormationSlot[];
  /** Yuva indeksine göre oyuncular (0 = kaleci). */
  players: EnginePlayer[];
  roles: Role[];
  bias: RoleBias[];
  ins: TeamInstructions;
  /** O anki etkin özellikler (görünen özellikler + günün formu, yorgunluk düşülmüş). */
  attrs: Attributes[];
  /** O anki kondisyon (0–100). */
  condition: number[];
  /** Dakika başına kondisyon kaybı (maç boyunca sabit). */
  drain: number[];
  /** Günün formu (−2…+2). */
  form: number[];
  /** Etkin özellikler hesaplanırkenki yorgunluk; değişmeyen oyuncu yeniden hesaplanmaz. */
  tired: number[];
  /** Maç içi moral (−1…+1). */
  morale: number;
  /** Sarı kart görmüş oyuncular. */
  booked: boolean[];
  /** Oyundan atılma anı (saniye); atılmadıysa Infinity. */
  sentOffAt: number[];
  /** Kırmızı kartla eksik oyuncu sayısı. */
  missing: number;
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

/**
 * Yuvanın hücumdaki yeri (takıma göreli), top `zone` merkezindeyken. Görsel konum örnekleyicisiyle
 * aynı mantık: takım topla birlikte ileri-geri kayar, genişlik talimatı kanatları açar.
 */
function attackPosition(team: TeamState, slot: number, zone: Zone): [number, number] {
  const s = team.slots[slot]!;
  const role = team.bias[slot]!;
  const [bx] = zoneCenter(zone);
  const x = s.x + 0.42 * (bx - 0.5) + 0.1 + role.advance;
  let y = 0.5 + (s.y - 0.5) * (1 + 0.07 * (team.ins.width - 3));
  // Ters ayaklı kanat ve benzeri roller hücumun son bölümünde içe kat eder.
  if (role.inside > 0 && bx > 0.6)
    y = y < 0.5 ? Math.min(0.5, y + role.inside) : Math.max(0.5, y - role.inside);
  return [x, y];
}

/** Yuvanın savunmadaki yeri (takıma göreli), top (kendi bakışından) `zone` merkezindeyken. */
function defendPosition(team: TeamState, slot: number, zone: Zone): [number, number] {
  const s = team.slots[slot]!;
  const [bx, by] = zoneCenter(zone);
  const x = s.x + 0.42 * (bx - 0.5) + 0.02 * (team.ins.defensiveLine - 3);
  const y = 0.5 + (s.y - 0.5) * 0.82 + (by - 0.5) * 0.22;
  return [x, y];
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

export function buildTeam(team: EngineTeam, side: Side): TeamState {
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

  const ins = team.tactic.instructions;
  const condition = players.map(startingCondition);
  const form = players.map(formLevel);
  const state: TeamState = {
    side,
    slots,
    players,
    roles,
    bias: roles.map((r) => ROLE_BIAS[r]),
    ins,
    attrs: [],
    condition,
    drain: players.map((p, i) => drainPerMinute(p, i === 0, ins.pressing)),
    form,
    tired: [],
    morale: 0,
    booked: players.map(() => false),
    sentOffAt: players.map(() => Infinity),
    missing: 0,
    attackWeights: [],
    defendWeights: [],
    defPositioning: [],
    defAerial: [],
    defPace: [],
    attackPace: [],
    attackAerial: [],
    aerialTargets: [],
  };

  // Yerleşime bağlı ağırlıklar maç boyunca sabittir.
  for (const band of BANDS) {
    for (const lane of LANES) {
      const zone: Zone = { band, lane };
      const [zx, zy] = zoneCenter(zone);
      const attack: number[] = [];
      const defend: number[] = [];
      for (let i = 0; i < 11; i++) {
        if (i === 0) {
          // Kaleci yalnızca kendi ceza sahasında pas alır; savunmada şutlarda ayrıca hesaplanır.
          const [gx, gy] = attackPosition(state, 0, zone);
          attack.push(band === 0 ? KEEPER_RECEIVE * proximity(gx - zx, gy - zy) : 0);
          defend.push(0);
          continue;
        }
        const [ax, ay] = attackPosition(state, i, zone);
        attack.push(proximity(ax - zx, ay - zy));
        const [dx, dy] = defendPosition(state, i, zone);
        defend.push(proximity(dx - zx, dy - zy));
      }
      state.attackWeights[zoneKey(zone)] = attack;
      state.defendWeights[zoneKey(zone)] = defend;
    }
  }
  if (state.attackWeights.length !== ZONE_COUNT) throw new Error("Bölge tablosu eksik");
  refreshTeam(state);
  return state;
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
    );
    state.tired[i] = tired;
    changed = true;
  }
  if (changed) recomputeAggregates(state);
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
