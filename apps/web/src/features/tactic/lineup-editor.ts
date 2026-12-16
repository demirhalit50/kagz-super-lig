import { isAvailable } from "@/features/squad/Availability";
import {
  DEFAULT_INSTRUCTIONS,
  DEFAULT_PLAY_STYLE_OPTIONS,
  DEFAULT_SET_PIECE_OPTIONS,
  DEFAULT_TACTIC_OPTIONS,
  expectedConditionFactor,
  MAX_SUBSTITUTIONS,
  FORMATION_LAYOUTS,
  POSITION_ROLES,
  assignSlots,
  positionPenalty,
  SCENARIOS,
  TacticSchema,
  type Formation,
  type OpponentInstruction,
  type PlayerInstruction,
  type PlayStyleOptions,
  type PlayerPublic,
  type Position,
  type Role,
  type Scenario,
  type ScenarioShape,
  type SetPieceOptions,
  type SetPieceTaker,
  type SubstitutionPlan,
  type Tactic,
  type TacticOptions,
  type TeamInstructions,
} from "@kagz/shared";

export const BENCH_SIZE = 7;

/** Düzenlenen taktik. Yuvalar formasyon sırasıyla; boş yuva `null`. */
export interface LineupDraft {
  formation: Formation;
  slots: (string | null)[];
  roles: Role[];
  bench: string[];
  /** Bu ekranda düzenlenmeyen alanlar olduğu gibi korunur. */
  rest: Pick<
    Tactic,
    | "instructions"
    | "scenarios"
    | "substitutions"
    | "tightMarking"
    | "scenarioShapes"
    | "setPieceTakers"
    | "targetForwardId"
    | "doubleMarking"
    | "playerInstructions"
    | "opponentInstructions"
  >;
}

/** Bir oyuncunun bulunduğu yer: ilk 11 yuvası, yedek sırası ya da kadro dışı. */
export type Spot =
  | { kind: "slot"; index: number }
  | { kind: "bench"; index: number }
  | { kind: "reserve"; playerId: string };

const GROUP: Record<Position, "GK" | "DEF" | "MID" | "WIDE" | "FWD"> = {
  GK: "GK",
  CB: "DEF",
  LB: "DEF",
  RB: "DEF",
  DM: "MID",
  CM: "MID",
  AM: "MID",
  LM: "WIDE",
  RM: "WIDE",
  LW: "WIDE",
  RW: "WIDE",
  ST: "FWD",
};

/** Oyuncu bu yuvada mevki dışı mı oynuyor? (Aynı grup, ör. LM↔RM, mevki dışı sayılmaz.) */
export function isOutOfPosition(player: Position, slot: Position): boolean {
  return GROUP[player] !== GROUP[slot];
}

/** Otomatik doldurma için uygunluk cezası (motorla aynı tablo, shared kopyası). */
export { positionPenalty };

const defaultRoles = (f: Formation): Role[] => FORMATION_LAYOUTS[f].map((s) => s.role);

/**
 * Her yuvaya en uygun oyuncu, yedeklere kalanların en iyileri (bir yedek kaleci dahil).
 * `conditionOf` verilirse (sıradaki maça giriş kondisyonu) yorgun oyuncu maçta yaşayacağı güç kaybı
 * kadar zayıf sayılır (`expectedConditionFactor`; GAME_DESIGN › Maça giriş kondisyonu): ilk 11'e ve
 * yedeklere dinç oyuncu öne geçer. Kondisyonu bilinmeyen oyuncu tam hazır sayılır.
 * Yalnızca başlangıç önerisi; maçta kullanılan otomatik dizilim sunucuda hesaplanır.
 */
export function autoFill(
  players: PlayerPublic[],
  formation: Formation,
  rest: LineupDraft["rest"] = { instructions: DEFAULT_INSTRUCTIONS },
  conditionOf?: (playerId: string) => number | undefined,
): LineupDraft {
  const weight = (p: PlayerPublic) => {
    const condition = conditionOf?.(p.id);
    return condition === undefined ? 1 : expectedConditionFactor(condition, p.position === "GK");
  };
  const strength = (p: PlayerPublic) => p.currentAbility * weight(p);
  const used = new Set<string>();
  // Sakat ve cezalı oyuncular yalnızca 11 kişi çıkmıyorsa ilk 11'e konur.
  const fit = players.filter(isAvailable);
  const candidates = fit.length >= FORMATION_LAYOUTS[formation].length ? fit : players;
  // En güçlü (yuva, oyuncu) eşleşmesinden başlanır; güç o mevkinin ağırlıklarıyla (maçtaki gibi),
  // yorgunluk kaybı düşülerek.
  const picked = assignSlots(
    candidates.map((p) => ({ ...p, weight: weight(p) })),
    FORMATION_LAYOUTS[formation].map((slot) => slot.position),
  );
  const slots = picked.map((i) => {
    const p = i >= 0 ? candidates[i] : undefined;
    if (p) used.add(p.id);
    return p?.id ?? null;
  });

  const left = players.filter((p) => !used.has(p.id));
  const backupKeeper = left
    .filter((p) => p.position === "GK")
    .sort((a, b) => strength(b) - strength(a))[0];
  const others = left.filter((p) => p !== backupKeeper).sort((a, b) => strength(b) - strength(a));
  const bench = [...(backupKeeper ? [backupKeeper] : []), ...others]
    .slice(0, BENCH_SIZE)
    .map((p) => p.id);

  return { formation, slots, roles: defaultRoles(formation), bench, rest };
}

/** Kayıtlı taktik bu kadroyla kullanılabiliyorsa ondan, değilse otomatik doldurmayla başlar. */
export function initialDraft(players: PlayerPublic[], saved: Tactic | null | undefined) {
  if (saved) {
    const ids = new Set(players.map((p) => p.id));
    const all = [...saved.lineup.map((s) => s.playerId), ...saved.bench];
    if (all.every((id) => ids.has(id))) {
      const slots: (string | null)[] = Array(11).fill(null);
      const roles = defaultRoles(saved.formation);
      for (const s of saved.lineup) {
        slots[s.slot] = s.playerId;
        roles[s.slot] = s.role;
      }
      return {
        draft: {
          formation: saved.formation,
          slots,
          roles,
          bench: [...saved.bench],
          rest: {
            instructions: saved.instructions,
            scenarios: saved.scenarios,
            substitutions: saved.substitutions,
            tightMarking: saved.tightMarking,
            scenarioShapes: saved.scenarioShapes,
            setPieceTakers: saved.setPieceTakers,
            targetForwardId: saved.targetForwardId,
            doubleMarking: saved.doubleMarking,
            playerInstructions: saved.playerInstructions,
            opponentInstructions: saved.opponentInstructions,
          },
        } satisfies LineupDraft,
        fromSaved: true,
      };
    }
  }
  return {
    draft: autoFill(players, "4-4-2", saved ? { instructions: saved.instructions } : undefined),
    fromSaved: false,
  };
}

/**
 * Formasyonu değiştirir. İlk 11'deki oyuncular korunur: önce doğal mevkii yuvayla aynı olanlar
 * yerleşir, kalan yuvalara mevkiye en uygun oyuncu girer. Roller yeni formasyonun varsayılanlarına döner.
 */
export function changeFormation(
  draft: LineupDraft,
  formation: Formation,
  players: PlayerPublic[],
): LineupDraft {
  if (formation === draft.formation) return draft;
  const slots = place(draft.slots, formation, players);
  return { ...draft, formation, slots, roles: defaultRoles(formation) };
}

/**
 * Oyuncuları formasyona yerleştirir: önce doğal mevkiler, kalan yuvalara en uygun oyuncu.
 * `keeper` verilirse 0. yuvada o kalır (senaryo formasyonunda kaleci değişmez).
 */
function place(
  ids: (string | null)[],
  formation: Formation,
  players: PlayerPublic[],
  keeper?: string,
): (string | null)[] {
  const byId = new Map(players.map((p) => [p.id, p]));
  const pool = ids.filter((id): id is string => id !== null && id !== keeper);
  const slots: (string | null)[] = FORMATION_LAYOUTS[formation].map((slot, i0) => {
    if (keeper && i0 === 0) return keeper;
    const i = pool.findIndex((id) => byId.get(id)?.position === slot.position);
    return i >= 0 ? pool.splice(i, 1)[0]! : null;
  });
  // Kalan yuvalar: her adımda en uygun (yuva, oyuncu) eşleşmesi (aynı grup, ör. DM → CM, önce).
  const layout = FORMATION_LAYOUTS[formation];
  const cost = (id: string, i: number) => {
    const p = byId.get(id);
    return p ? positionPenalty(p.position, layout[i]!.position) : 100;
  };
  while (pool.length && slots.includes(null)) {
    let best: { i: number; id: string; c: number } | null = null;
    slots.forEach((s, i) => {
      if (s !== null) return;
      for (const id of pool) {
        const c = cost(id, i);
        if (!best || c < best.c) best = { i, id, c };
      }
    });
    const pick = best as { i: number; id: string; c: number } | null;
    if (!pick) break;
    slots[pick.i] = pick.id;
    pool.splice(pool.indexOf(pick.id), 1);
  }
  return slots;
}

/** Oyuncunun şu anki yeri. */
export function spotOf(draft: LineupDraft, playerId: string): Spot {
  const s = draft.slots.indexOf(playerId);
  if (s >= 0) return { kind: "slot", index: s };
  const b = draft.bench.indexOf(playerId);
  if (b >= 0) return { kind: "bench", index: b };
  return { kind: "reserve", playerId };
}

function playerAt(draft: LineupDraft, spot: Spot): string | null {
  if (spot.kind === "slot") return draft.slots[spot.index] ?? null;
  if (spot.kind === "bench") return draft.bench[spot.index] ?? null;
  return spot.playerId;
}

export const sameSpot = (a: Spot, b: Spot) =>
  a.kind === b.kind &&
  (a.kind === "reserve"
    ? a.playerId === (b as typeof a).playerId
    : a.index === (b as typeof a).index);

/**
 * İki yerdeki oyuncuları yer değiştirir. Yedek sırasının sonundaki boş yer (index = bench.length)
 * hedef olabilir: oyuncu yedeklere eklenir. Kadro dışı ile ilk 11 / yedek arasında da değişir.
 * Rol yuvaya aittir, oyuncuyla gitmez.
 */
export function swap(draft: LineupDraft, a: Spot, b: Spot): LineupDraft {
  if (sameSpot(a, b)) return draft;
  const pa = playerAt(draft, a);
  const pb = playerAt(draft, b);
  if (a.kind === "reserve" && b.kind === "reserve") return draft;

  const slots = [...draft.slots];
  let bench = [...draft.bench];
  const put = (spot: Spot, id: string | null) => {
    if (spot.kind === "slot") slots[spot.index] = id;
    else if (spot.kind === "bench") {
      if (id === null) bench[spot.index] = "";
      else if (spot.index >= bench.length && bench.length < BENCH_SIZE) bench.push(id);
      else bench[spot.index] = id;
    }
  };
  put(a, pb);
  put(b, pa);
  bench = bench.filter((id) => id !== "");
  return { ...draft, slots, bench };
}

/** Kalecinin saha yuvasında (ya da tersi) oynayamadığını gösteren ceza (`positionPenalty`). */
const NOT_ALLOWED = 1000;

/** Oyuncunun bu yuvadaki yaklaşık gücü: MY eksi mevki cezası (otomatik dizilimin kullandığı). */
const slotStrength = (p: PlayerPublic, slot: Position) =>
  p.currentAbility - positionPenalty(p.position, slot);

/** "Yerine kim?" satırı: hedef yer, oraya gelecek oyuncu, mevki cezası ve güç farkı. */
export interface SwapOption {
  spot: Spot;
  player: PlayerPublic;
  /** Gelen oyuncunun yuvadaki mevki cezası (0: kendi mevkisi). */
  penalty: number;
  /** Yuvanın mevkisi. */
  slotPosition: Position;
  /** Yer değişince yuvadaki güç farkı (MY − ceza): artı iyileşme. */
  gain: number;
  /** Yuvada şu an oynayan (ilk 11'den aday seçerken: çıkacak oyuncu). */
  current?: PlayerPublic;
}

/**
 * İlk 11 yuvası seçilince yedek ve kadro dışından adaylar. Kalecilik kuralına uymayanlar
 * (saha oyuncusu kaleye, kaleci sahaya) listelenmez. Sıra: oynayabilenler önce, sonra yuvadaki
 * güç (MY − mevki cezası) yüksek olan.
 */
export function slotCandidates(
  draft: LineupDraft,
  players: PlayerPublic[],
  slotIndex: number,
): SwapOption[] {
  const slot = FORMATION_LAYOUTS[draft.formation][slotIndex];
  if (!slot) return [];
  const byId = new Map(players.map((p) => [p.id, p]));
  const currentId = draft.slots[slotIndex];
  const current = currentId ? byId.get(currentId) : undefined;
  const base = current ? slotStrength(current, slot.position) : 0;
  const onPitch = new Set(draft.slots.filter((id): id is string => !!id));
  return players
    .filter((p) => !onPitch.has(p.id) && positionPenalty(p.position, slot.position) < NOT_ALLOWED)
    .map((p): SwapOption => ({
      spot: spotOf(draft, p.id),
      player: p,
      penalty: positionPenalty(p.position, slot.position),
      slotPosition: slot.position,
      gain: slotStrength(p, slot.position) - base,
      current,
    }))
    .sort(
      (a, b) =>
        Number(isAvailable(b.player)) - Number(isAvailable(a.player)) ||
        b.gain - a.gain ||
        a.player.lastName.localeCompare(b.player.lastName, "tr"),
    );
}

/**
 * Yedek ya da kadro dışı oyuncu seçilince ilk 11'deki yuvalar: oyuncunun girebileceği yuvalar,
 * yuvadaki güce en çok katkı yapacağı yerden başlayarak.
 */
export function slotsFor(
  draft: LineupDraft,
  players: PlayerPublic[],
  playerId: string,
): SwapOption[] {
  const byId = new Map(players.map((p) => [p.id, p]));
  const player = byId.get(playerId);
  if (!player || draft.slots.includes(playerId)) return [];
  return FORMATION_LAYOUTS[draft.formation]
    .map((slot, index) => ({ slot, index }))
    .filter(({ slot }) => positionPenalty(player.position, slot.position) < NOT_ALLOWED)
    .map(({ slot, index }): SwapOption => {
      const id = draft.slots[index];
      const current = id ? byId.get(id) : undefined;
      return {
        spot: { kind: "slot", index },
        player,
        penalty: positionPenalty(player.position, slot.position),
        slotPosition: slot.position,
        gain:
          slotStrength(player, slot.position) -
          (current ? slotStrength(current, slot.position) : 0),
        current,
      };
    })
    .sort((a, b) => a.penalty - b.penalty || b.gain - a.gain);
}

/** İlk 11'in özeti: MY ortalaması, kondisyon ortalaması (verilirse) ve mevki dışı sayısı. */
export function lineupSummary(
  draft: LineupDraft,
  players: PlayerPublic[],
  condition?: (id: string) => number | undefined,
): { average: number | null; condition: number | null; outOfPosition: number; filled: number } {
  const byId = new Map(players.map((p) => [p.id, p]));
  const layout = FORMATION_LAYOUTS[draft.formation];
  const xi = draft.slots.flatMap((id, i) => {
    const p = id ? byId.get(id) : undefined;
    return p && layout[i] ? [{ p, slot: layout[i].position }] : [];
  });
  const avg = (xs: number[]) =>
    xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null;
  return {
    average: avg(xi.map(({ p }) => p.currentAbility)),
    condition: condition
      ? avg(xi.flatMap(({ p }) => (condition(p.id) === undefined ? [] : [condition(p.id)!])))
      : null,
    outOfPosition: xi.filter(({ p, slot }) => positionPenalty(p.position, slot) > 0).length,
    filled: xi.length,
  };
}

/** Yedekteki oyuncuyu kadro dışına alır. */
export function removeFromBench(draft: LineupDraft, index: number): LineupDraft {
  return { ...draft, bench: draft.bench.filter((_, i) => i !== index) };
}

export function setRole(draft: LineupDraft, slot: number, role: Role): LineupDraft {
  const pos = FORMATION_LAYOUTS[draft.formation][slot]?.position;
  if (!pos || !POSITION_ROLES[pos].includes(role)) return draft;
  const roles = [...draft.roles];
  roles[slot] = role;
  return { ...draft, roles };
}

/** Kaydedilebilir taktiğe çevirir; eksik varsa Türkçe hata döner. */
export function toTactic(draft: LineupDraft): { tactic: Tactic } | { error: string } {
  const empty = draft.slots.filter((id) => id === null).length;
  if (empty > 0) return { error: `İlk 11'de ${empty} boş yuva var.` };
  const parsed = TacticSchema.safeParse({
    formation: draft.formation,
    lineup: draft.slots.map((playerId, slot) => ({ slot, playerId, role: draft.roles[slot] })),
    bench: draft.bench,
    instructions: draft.rest.instructions,
    ...(draft.rest.tightMarking ? { tightMarking: draft.rest.tightMarking } : {}),
    ...(draft.rest.scenarios ? { scenarios: draft.rest.scenarios } : {}),
    ...validSubstitutions(draft),
    ...validShapes(draft),
    ...validTakers(draft),
    ...validPack3(draft),
  });
  if (!parsed.success) return { error: "Taktik geçersiz. Aynı oyuncu iki yerde olamaz." };
  return { tactic: parsed.data };
}

/** Kaydedilmiş hâliyle aynı mı? (Kaydet düğmesi ve "değişiklik var" uyarısı için.) */
export function sameAsSaved(draft: LineupDraft, saved: Tactic | null | undefined): boolean {
  if (!saved) return false;
  const t = toTactic(draft);
  return "tactic" in t && JSON.stringify(t.tactic) === JSON.stringify(TacticSchema.parse(saved));
}

/** 1–5 ölçekli talimatlar (ayrıntılı talimatlar `OptionKey`). */
export type InstructionKey = Exclude<
  keyof TeamInstructions,
  keyof TacticOptions | keyof SetPieceOptions | keyof PlayStyleOptions
>;
export type OptionKey = keyof TacticOptions;
/** Paket 2 duran top talimatları. */
export type SetPieceKey = keyof SetPieceOptions;
/** Paket 3 oyun tarzı talimatları. */
export type PlayStyleKey = keyof PlayStyleOptions;
export type ScenarioKey = Scenario;

/** Takım talimatlarından birini değiştirir (1–5). */
export function setInstruction(
  draft: LineupDraft,
  key: InstructionKey,
  value: number,
): LineupDraft {
  return {
    ...draft,
    rest: { ...draft.rest, instructions: { ...draft.rest.instructions, [key]: value } },
  };
}

/**
 * Senaryoyu açar (o anki takım talimatlarıyla başlar) ya da kapatır.
 * Senaryo talimatları; oyuncu değişiklikleri ayrı tutulur (`setSubstitutions`).
 */
export function toggleScenario(draft: LineupDraft, which: ScenarioKey, on: boolean): LineupDraft {
  const scenarios = { ...draft.rest.scenarios };
  if (on) scenarios[which] = { ...draft.rest.instructions, ...scenarios[which] };
  else delete scenarios[which];
  const empty = SCENARIOS.every((k) => !scenarios[k]);
  return { ...draft, rest: { ...draft.rest, scenarios: empty ? undefined : scenarios } };
}

export function setScenarioInstruction(
  draft: LineupDraft,
  which: ScenarioKey,
  key: InstructionKey,
  value: number,
): LineupDraft {
  const current = draft.rest.scenarios?.[which];
  if (!current) return draft;
  return {
    ...draft,
    rest: {
      ...draft.rest,
      scenarios: { ...draft.rest.scenarios, [which]: { ...current, [key]: value } },
    },
  };
}

/**
 * Ayrıntılı talimatı değiştirir. Asıl taktikte varsayılana dönen alan silinir (alan yok =
 * varsayılan). Senaryoda her zaman yazılır: senaryoda olmayan alan asıl taktikten gelir.
 */
export function setOption<K extends OptionKey>(
  draft: LineupDraft,
  key: K,
  value: TacticOptions[K],
): LineupDraft {
  const instructions: TeamInstructions = { ...draft.rest.instructions, [key]: value };
  if (value === DEFAULT_TACTIC_OPTIONS[key]) delete instructions[key];
  return { ...draft, rest: { ...draft.rest, instructions } };
}

export function setScenarioOption<K extends OptionKey>(
  draft: LineupDraft,
  which: ScenarioKey,
  key: K,
  value: TacticOptions[K],
): LineupDraft {
  const current = draft.rest.scenarios?.[which];
  if (!current) return draft;
  return {
    ...draft,
    rest: {
      ...draft.rest,
      scenarios: { ...draft.rest.scenarios, [which]: { ...current, [key]: value } },
    },
  };
}

/** Asıl taktikte geçerli ayrıntılı talimatlar (yok olan alan varsayılan). */
export function effectiveOptions(
  ...layers: (Partial<TeamInstructions> | undefined)[]
): TacticOptions {
  const out = { ...DEFAULT_TACTIC_OPTIONS };
  for (const l of layers) {
    for (const k of Object.keys(DEFAULT_TACTIC_OPTIONS) as OptionKey[]) {
      if (l?.[k] !== undefined) (out as Record<OptionKey, unknown>)[k] = l[k];
    }
  }
  return out;
}

/** Yakın markaj: rakip oyuncunun id'si ya da `undefined` (yok). */
export function setTightMarking(draft: LineupDraft, playerId: string | undefined): LineupDraft {
  const rest = { ...draft.rest, tightMarking: playerId };
  if (!playerId) delete rest.tightMarking;
  return { ...draft, rest };
}

/** Senaryo değişikliğinde varsayılan en erken dakika (motorla aynı). */
export const DEFAULT_SUB_MINUTE = 60;

/** Değişiklik hâlâ geçerli mi: çıkan ilk 11'de, giren yedekte. */
export function isValidSub(draft: LineupDraft, sub: SubstitutionPlan): boolean {
  return draft.slots.includes(sub.outPlayerId) && draft.bench.includes(sub.inPlayerId);
}

/**
 * Kaydedilecek senaryo değişiklikleri: kadro değişince geçersiz kalanlar (çıkan artık ilk 11'de
 * değil, giren yedekte değil) atılır. Hiç kalmazsa alan hiç gönderilmez.
 */
export function validSubstitutions(draft: LineupDraft): Pick<Tactic, "substitutions"> {
  const out: NonNullable<Tactic["substitutions"]> = {};
  for (const k of SCENARIOS) {
    const list = (draft.rest.substitutions?.[k] ?? []).filter((x) => isValidSub(draft, x));
    if (list.length) out[k] = list.slice(0, MAX_SUBSTITUTIONS);
  }
  return Object.keys(out).length ? { substitutions: out } : {};
}

export function setSubstitutions(
  draft: LineupDraft,
  which: ScenarioKey,
  list: SubstitutionPlan[],
): LineupDraft {
  const subs = { ...draft.rest.substitutions, [which]: list };
  if (list.length === 0) delete subs[which];
  const empty = SCENARIOS.every((k) => !subs[k]?.length);
  return { ...draft, rest: { ...draft.rest, substitutions: empty ? undefined : subs } };
}

/** Senaryoya yeni değişiklik: henüz listede olmayan ilk oyuncu ve ilk yedek. */
export function addSubstitution(draft: LineupDraft, which: ScenarioKey): LineupDraft {
  const list = draft.rest.substitutions?.[which] ?? [];
  if (list.length >= MAX_SUBSTITUTIONS) return draft;
  const usedOut = new Set(list.map((x) => x.outPlayerId));
  const usedIn = new Set(list.map((x) => x.inPlayerId));
  const out = [...draft.slots].reverse().find((id): id is string => !!id && !usedOut.has(id));
  const inn = draft.bench.find((id) => !usedIn.has(id));
  if (!out || !inn) return draft;
  return setSubstitutions(draft, which, [
    ...list,
    { outPlayerId: out, inPlayerId: inn, minute: DEFAULT_SUB_MINUTE },
  ]);
}

/**
 * Taslakta geçerli olan "gelişmiş" ayar sayısı: varsayılandan farklı ayrıntılı talimatlar, yakın
 * markaj ve senaryoda asıl taktikten farklı ayrıntılı talimatlar. Temel görünümde uyarı için.
 */
export function advancedCount(draft: LineupDraft): number {
  const defaults: Record<string, unknown> = {
    ...DEFAULT_TACTIC_OPTIONS,
    ...DEFAULT_SET_PIECE_OPTIONS,
    ...DEFAULT_PLAY_STYLE_OPTIONS,
  };
  const keys = Object.keys(defaults) as (OptionKey | SetPieceKey | PlayStyleKey)[];
  const base: Record<string, unknown> = {
    ...effectiveOptions(draft.rest.instructions),
    ...effectiveSetPieces(draft.rest.instructions),
    ...effectivePlayStyle(draft.rest.instructions),
  };
  let n = keys.filter((k) => base[k] !== defaults[k]).length;
  if (draft.rest.tightMarking) n++;
  for (const k of SCENARIOS) {
    const sc = draft.rest.scenarios?.[k];
    if (!sc) continue;
    // Paket 2 senaryoları yalnızca Gelişmiş görünümde: açık olmaları da bir ayar.
    if (!BASIC_SCENARIOS.includes(k)) n++;
    n += keys.filter((key) => sc[key] !== undefined && sc[key] !== base[key]).length;
  }
  n += Object.keys(draft.rest.scenarioShapes ?? {}).length;
  n += Object.keys(draft.rest.setPieceTakers ?? {}).length;
  if (draft.rest.targetForwardId) n++;
  if (draft.rest.doubleMarking) n++;
  n += draft.rest.playerInstructions?.length ?? 0;
  n += draft.rest.opponentInstructions?.length ?? 0;
  return n;
}

/** Temel görünümdeki senaryolar; diğerleri (paket 2) Gelişmiş'te. */
export const BASIC_SCENARIOS: readonly Scenario[] = ["losing", "winning"];

/** Geçerli duran top talimatları (yok olan alan varsayılan). */
export function effectiveSetPieces(
  ...layers: (Partial<TeamInstructions> | undefined)[]
): SetPieceOptions {
  const out = { ...DEFAULT_SET_PIECE_OPTIONS };
  for (const l of layers) {
    for (const k of Object.keys(DEFAULT_SET_PIECE_OPTIONS) as SetPieceKey[]) {
      if (l?.[k] !== undefined) (out as Record<SetPieceKey, unknown>)[k] = l[k];
    }
  }
  return out;
}

/** Duran top talimatı: asıl taktikte varsayılana dönen alan silinir, senaryoda hep yazılır. */
export function setSetPiece<K extends SetPieceKey>(
  draft: LineupDraft,
  key: K,
  value: SetPieceOptions[K],
): LineupDraft {
  const instructions: TeamInstructions = { ...draft.rest.instructions, [key]: value };
  if (value === DEFAULT_SET_PIECE_OPTIONS[key]) delete instructions[key];
  return { ...draft, rest: { ...draft.rest, instructions } };
}

export function setScenarioSetPiece<K extends SetPieceKey>(
  draft: LineupDraft,
  which: ScenarioKey,
  key: K,
  value: SetPieceOptions[K],
): LineupDraft {
  const current = draft.rest.scenarios?.[which];
  if (!current) return draft;
  return {
    ...draft,
    rest: {
      ...draft.rest,
      scenarios: { ...draft.rest.scenarios, [which]: { ...current, [key]: value } },
    },
  };
}

/**
 * Senaryo formasyonu (paket 2). Kayıtlı yerleşim artık bu ilk 11'e uymuyorsa (kadro değişti)
 * aynı formasyonda kendiliğinden yeniden kurulur.
 */
export function scenarioShape(
  draft: LineupDraft,
  which: ScenarioKey,
  players: PlayerPublic[],
): ScenarioShape | undefined {
  const shape = draft.rest.scenarioShapes?.[which];
  if (!shape) return undefined;
  const starters = draft.slots.filter((id): id is string => !!id);
  const keeper = shape.lineup.find((s) => s.slot === 0)?.playerId;
  const fits =
    starters.length === 11 &&
    shape.lineup.length === 11 &&
    keeper === draft.slots[0] &&
    shape.lineup.every((s) => starters.includes(s.playerId));
  return fits ? shape : buildShape(draft, shape.formation, players);
}

function buildShape(
  draft: LineupDraft,
  formation: Formation,
  players: PlayerPublic[],
): ScenarioShape {
  const roles = defaultRoles(formation);
  return {
    formation,
    lineup: place(draft.slots, formation, players, draft.slots[0] ?? undefined).flatMap(
      (playerId, slot) => (playerId ? [{ slot, playerId, role: roles[slot]! }] : []),
    ),
  };
}

/** Senaryoya formasyon verir (oyuncular mevkiye göre yerleşir) ya da kaldırır (`undefined`). */
export function setScenarioFormation(
  draft: LineupDraft,
  which: ScenarioKey,
  formation: Formation | undefined,
  players: PlayerPublic[],
): LineupDraft {
  const shapes = { ...draft.rest.scenarioShapes };
  if (formation && formation !== draft.formation) {
    shapes[which] = buildShape(draft, formation, players);
  } else delete shapes[which];
  const empty = Object.keys(shapes).length === 0;
  return { ...draft, rest: { ...draft.rest, scenarioShapes: empty ? undefined : shapes } };
}

/** Senaryo formasyonunda iki yuvanın oyuncularını değiştirir (rol yuvada kalır; kaleci yuvası sabit). */
export function swapScenarioSlots(
  draft: LineupDraft,
  which: ScenarioKey,
  a: number,
  b: number,
  players: PlayerPublic[],
): LineupDraft {
  const shape = scenarioShape(draft, which, players);
  if (!shape || a === b || a === 0 || b === 0) return draft;
  const at = (i: number) => shape.lineup.find((s) => s.slot === i)?.playerId;
  const pa = at(a);
  const pb = at(b);
  if (!pa || !pb) return draft;
  const lineup = shape.lineup.map((s) =>
    s.slot === a ? { ...s, playerId: pb } : s.slot === b ? { ...s, playerId: pa } : s,
  );
  return {
    ...draft,
    rest: {
      ...draft.rest,
      scenarioShapes: { ...draft.rest.scenarioShapes, [which]: { ...shape, lineup } },
    },
  };
}

/**
 * Kaydedilecek senaryo formasyonları: yalnızca açık senaryolar; kadro değiştiyse ilk 11'e göre
 * yeniden kurulur (mevki bilgisi olmadan yuva sırasıyla).
 */
function validShapes(draft: LineupDraft): Pick<Tactic, "scenarioShapes"> {
  if (draft.slots.some((id) => id === null)) return {};
  const out: NonNullable<Tactic["scenarioShapes"]> = {};
  for (const k of SCENARIOS) {
    if (!draft.rest.scenarios?.[k]) continue;
    const shape = scenarioShape(draft, k, []);
    if (shape) out[k] = shape;
  }
  return Object.keys(out).length ? { scenarioShapes: out } : {};
}

/** Vurucu ya da kaptan: ilk 11'den bir oyuncu ya da `undefined` (motor seçer). */
export function setTaker(
  draft: LineupDraft,
  role: SetPieceTaker,
  playerId: string | undefined,
): LineupDraft {
  const takers = { ...draft.rest.setPieceTakers, [role]: playerId };
  if (!playerId) delete takers[role];
  const empty = Object.keys(takers).length === 0;
  return { ...draft, rest: { ...draft.rest, setPieceTakers: empty ? undefined : takers } };
}

/** Kaydedilecek vurucular: artık ilk 11'de olmayanlar atılır. */
function validTakers(draft: LineupDraft): Pick<Tactic, "setPieceTakers"> {
  const out = Object.fromEntries(
    Object.entries(draft.rest.setPieceTakers ?? {}).filter(
      ([, id]) => !!id && draft.slots.includes(id),
    ),
  );
  return Object.keys(out).length ? { setPieceTakers: out } : {};
}

/** Geçerli oyun tarzı talimatları (paket 3; yok olan alan varsayılan). */
export function effectivePlayStyle(
  ...layers: (Partial<TeamInstructions> | undefined)[]
): PlayStyleOptions {
  const out = { ...DEFAULT_PLAY_STYLE_OPTIONS };
  for (const l of layers) {
    for (const k of Object.keys(DEFAULT_PLAY_STYLE_OPTIONS) as PlayStyleKey[]) {
      if (l?.[k] !== undefined) (out as Record<PlayStyleKey, unknown>)[k] = l[k];
    }
  }
  return out;
}

/** Oyun tarzı talimatı: asıl taktikte varsayılana dönen alan silinir, senaryoda hep yazılır. */
export function setPlayStyle<K extends PlayStyleKey>(
  draft: LineupDraft,
  key: K,
  value: PlayStyleOptions[K],
): LineupDraft {
  const instructions: TeamInstructions = { ...draft.rest.instructions, [key]: value };
  if (value === DEFAULT_PLAY_STYLE_OPTIONS[key]) delete instructions[key];
  return { ...draft, rest: { ...draft.rest, instructions } };
}

export function setScenarioPlayStyle<K extends PlayStyleKey>(
  draft: LineupDraft,
  which: ScenarioKey,
  key: K,
  value: PlayStyleOptions[K],
): LineupDraft {
  const current = draft.rest.scenarios?.[which];
  if (!current) return draft;
  return {
    ...draft,
    rest: {
      ...draft.rest,
      scenarios: { ...draft.rest.scenarios, [which]: { ...current, [key]: value } },
    },
  };
}

/** Hedef forvet ya da çift markaj (paket 3): oyuncu id'si ya da `undefined` (yok). */
export function setPack3Pick(
  draft: LineupDraft,
  key: "targetForwardId" | "doubleMarking",
  playerId: string | undefined,
): LineupDraft {
  const rest = { ...draft.rest, [key]: playerId };
  if (!playerId) delete rest[key];
  return { ...draft, rest };
}

/** İlk 11'deki oyuncunun talimatı (yoksa boş: her şey normal). */
export function playerInstruction(draft: LineupDraft, playerId: string): PlayerInstruction {
  return draft.rest.playerInstructions?.find((p) => p.playerId === playerId) ?? { playerId };
}

/**
 * Oyuncu talimatını değiştirir; `undefined` alan normale döner. Her şey normalse oyuncu listeden
 * çıkar. Serbest dolaş başka oyuncudaysa ondan alınır (takımda en fazla 1).
 */
export function setPlayerInstruction(
  draft: LineupDraft,
  playerId: string,
  patch: Partial<Omit<PlayerInstruction, "playerId">>,
): LineupDraft {
  const next: PlayerInstruction = { ...playerInstruction(draft, playerId), ...patch };
  for (const k of ["positioning", "focus", "freeRole"] as const) {
    if (next[k] === undefined) delete next[k];
  }
  let list = (draft.rest.playerInstructions ?? []).filter((p) => p.playerId !== playerId);
  if (next.freeRole) {
    list = list.flatMap((p) => {
      if (!p.freeRole) return [p];
      const { freeRole: _drop, ...restOf } = p;
      return Object.keys(restOf).length > 1 ? [restOf] : [];
    });
  }
  if (Object.keys(next).length > 1) list.push(next);
  return {
    ...draft,
    rest: { ...draft.rest, playerInstructions: list.length ? list : undefined },
  };
}

/** Rakip oyuncu talimatları (paket 3); en fazla `MAX_OPPONENT_INSTRUCTIONS`. */
export function setOpponentInstructions(
  draft: LineupDraft,
  list: OpponentInstruction[],
): LineupDraft {
  return {
    ...draft,
    rest: { ...draft.rest, opponentInstructions: list.length ? list : undefined },
  };
}

/**
 * Kaydedilecek paket 3 seçimleri: hedef forvet ilk 11'de olmalı; çift markaj yakın markajla
 * aynıysa atılır; oyuncu talimatlarından ilk 11'de (kaleci yuvası hariç) olmayanlar atılır.
 */
function validPack3(
  draft: LineupDraft,
): Pick<
  Tactic,
  "targetForwardId" | "doubleMarking" | "playerInstructions" | "opponentInstructions"
> {
  const { targetForwardId, doubleMarking, tightMarking } = draft.rest;
  const outfield = new Set(draft.slots.slice(1).filter((id): id is string => !!id));
  const players = (draft.rest.playerInstructions ?? []).filter((p) => outfield.has(p.playerId));
  const opponents = draft.rest.opponentInstructions ?? [];
  return {
    ...(targetForwardId && draft.slots.includes(targetForwardId) ? { targetForwardId } : {}),
    ...(doubleMarking && doubleMarking !== tightMarking ? { doubleMarking } : {}),
    ...(players.length ? { playerInstructions: players } : {}),
    ...(opponents.length ? { opponentInstructions: opponents } : {}),
  };
}
