import { isAvailable } from "@/features/squad/Availability";
import {
  DEFAULT_INSTRUCTIONS,
  DEFAULT_TACTIC_OPTIONS,
  MAX_SUBSTITUTIONS,
  FORMATION_LAYOUTS,
  POSITION_ROLES,
  TacticSchema,
  type Formation,
  type PlayerPublic,
  type Position,
  type Role,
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
  rest: Pick<Tactic, "instructions" | "scenarios" | "substitutions" | "tightMarking">;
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

/** Otomatik doldurma için uygunluk cezası (motorun kullandığıyla aynı ölçek). */
function penalty(player: Position, slot: Position): number {
  if (player === slot) return 0;
  if (player === "GK" || slot === "GK") return 1000;
  const a = GROUP[player];
  const b = GROUP[slot];
  if (a === b) return 6;
  if ((a === "WIDE" && b === "FWD") || (a === "FWD" && b === "WIDE")) return 12;
  if ((a === "MID" && b === "WIDE") || (a === "WIDE" && b === "MID")) return 12;
  return 25;
}

const defaultRoles = (f: Formation): Role[] => FORMATION_LAYOUTS[f].map((s) => s.role);

/**
 * Her yuvaya en uygun oyuncu, yedeklere kalanların en iyileri (bir yedek kaleci dahil).
 * Yalnızca başlangıç önerisi; maçta kullanılan otomatik dizilim sunucuda hesaplanır.
 */
export function autoFill(
  players: PlayerPublic[],
  formation: Formation,
  rest: LineupDraft["rest"] = { instructions: DEFAULT_INSTRUCTIONS },
): LineupDraft {
  const used = new Set<string>();
  // Sakat ve cezalı oyuncular yalnızca 11 kişi çıkmıyorsa ilk 11'e konur.
  const fit = players.filter(isAvailable);
  const candidates = fit.length >= FORMATION_LAYOUTS[formation].length ? fit : players;
  const slots = FORMATION_LAYOUTS[formation].map((slot) => {
    let best: PlayerPublic | null = null;
    let bestScore = -Infinity;
    for (const p of candidates) {
      if (used.has(p.id)) continue;
      const score = p.currentAbility - penalty(p.position, slot.position);
      if (score > bestScore) {
        best = p;
        bestScore = score;
      }
    }
    if (best) used.add(best.id);
    return best?.id ?? null;
  });

  const left = players.filter((p) => !used.has(p.id));
  const backupKeeper = left
    .filter((p) => p.position === "GK")
    .sort((a, b) => b.currentAbility - a.currentAbility)[0];
  const others = left
    .filter((p) => p !== backupKeeper)
    .sort((a, b) => b.currentAbility - a.currentAbility);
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
 * yerleşir, kalan yuvalara kalanlar sırayla girer. Roller yeni formasyonun varsayılanlarına döner.
 */
export function changeFormation(
  draft: LineupDraft,
  formation: Formation,
  players: PlayerPublic[],
): LineupDraft {
  if (formation === draft.formation) return draft;
  const byId = new Map(players.map((p) => [p.id, p]));
  const pool = draft.slots.filter((id): id is string => id !== null);
  const layout = FORMATION_LAYOUTS[formation];
  const slots: (string | null)[] = layout.map((slot) => {
    const i = pool.findIndex((id) => byId.get(id)?.position === slot.position);
    return i >= 0 ? pool.splice(i, 1)[0]! : null;
  });
  for (let i = 0; i < slots.length; i++) {
    if (slots[i] === null && pool.length) slots[i] = pool.shift()!;
  }
  return { ...draft, formation, slots, roles: defaultRoles(formation) };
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
export type InstructionKey = Exclude<keyof TeamInstructions, keyof TacticOptions>;
export type OptionKey = keyof TacticOptions;
export type ScenarioKey = "losing" | "winning";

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
  const empty = !scenarios.losing && !scenarios.winning;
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
  for (const k of ["losing", "winning"] as const) {
    const list = (draft.rest.substitutions?.[k] ?? []).filter((x) => isValidSub(draft, x));
    if (list.length) out[k] = list.slice(0, MAX_SUBSTITUTIONS);
  }
  return out.losing || out.winning ? { substitutions: out } : {};
}

export function setSubstitutions(
  draft: LineupDraft,
  which: ScenarioKey,
  list: SubstitutionPlan[],
): LineupDraft {
  const subs = { ...draft.rest.substitutions, [which]: list };
  if (list.length === 0) delete subs[which];
  const empty = !subs.losing?.length && !subs.winning?.length;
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
  const keys = Object.keys(DEFAULT_TACTIC_OPTIONS) as OptionKey[];
  const base = effectiveOptions(draft.rest.instructions);
  let n = keys.filter((k) => base[k] !== DEFAULT_TACTIC_OPTIONS[k]).length;
  if (draft.rest.tightMarking) n++;
  for (const sc of Object.values(draft.rest.scenarios ?? {})) {
    n += keys.filter((k) => sc?.[k] !== undefined && sc[k] !== base[k]).length;
  }
  return n;
}
