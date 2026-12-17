import { FORMATION_SLOTS, autoPickTactic, slotAbility } from "@kagz/engine";
import {
  POSITION_ROLES,
  SCENARIOS,
  TacticSchema,
  expectedConditionFactor,
  type Formation,
  type LineupSlot,
  type PlayerInternal,
  type ScenarioShape,
  type SubstitutionPlan,
  type Tactic,
  type TacticSource,
} from "@kagz/shared";

/** Oyuncunun maça giriş kondisyonu (0–100); bilinmiyorsa undefined (tam hazır sayılır). */
export type ConditionOf = (playerId: string) => number | undefined;

/**
 * Otomatik dizilim. `conditionOf` verilirse yorgun oyuncu maçta yaşayacağı güç kaybı kadar zayıf
 * sayılır (GAME_DESIGN › Maça giriş kondisyonu › Otomatik doldur; kullanıcı kararı, 2026-12-17):
 * ilk 11'e ve yedeklere dinç oyuncu öne geçer. Taktik ekranındaki "Otomatik doldur" ile aynı kural.
 * `formation` verilmezse varsayılan formasyon (4-4-2); botlar kendi formasyonunu verir
 * (`league/auto-formation.ts`).
 */
const autoTactic = (
  squad: PlayerInternal[],
  conditionOf?: ConditionOf,
  formation?: Formation,
): Tactic =>
  autoPickTactic(
    squad.map((p) => {
      const condition = conditionOf?.(p.id);
      return {
        id: p.id,
        position: p.position,
        currentAbility: p.currentAbility,
        attributes: p.attributes,
        ...(condition === undefined
          ? {}
          : { weight: expectedConditionFactor(condition, p.position === "GK") }),
      };
    }),
    formation,
  );

/**
 * Rolü yuvasındaki mevkiye uymayan girişi yuvanın varsayılan rolüne çevirir (ilk 11 ve senaryo
 * dizilişleri). Ekran yalnızca mevkinin rollerini sunar (`POSITION_ROLES`); uymayan rol elle
 * gönderilen istekten ya da eski bir kayıttan gelir (ör. stopere "fırsatçı golcü": rolün aksiyon
 * eğilimleri yanlış mevkide işlemesin). Kayıtta ve maçta uygulanır; değişiklik yoksa aynı nesne
 * döner.
 */
export function normalizeRoles(tactic: Tactic): Tactic {
  const fix = (formation: Formation, lineup: LineupSlot[]): LineupSlot[] => {
    const slots = FORMATION_SLOTS[formation];
    let changed = false;
    const fixed = lineup.map((s) => {
      const at = slots[s.slot];
      if (!at || POSITION_ROLES[at.position].includes(s.role)) return s;
      changed = true;
      return { ...s, role: at.role };
    });
    return changed ? fixed : lineup;
  };
  const lineup = fix(tactic.formation, tactic.lineup);
  let shapes = tactic.scenarioShapes;
  for (const key of SCENARIOS) {
    const shape = tactic.scenarioShapes?.[key];
    if (!shape) continue;
    const fixed = fix(shape.formation, shape.lineup);
    if (fixed !== shape.lineup) shapes = { ...shapes, [key]: { ...shape, lineup: fixed } };
  }
  return lineup === tactic.lineup && shapes === tactic.scenarioShapes
    ? tactic
    : { ...tactic, lineup, ...(shapes ? { scenarioShapes: shapes } : {}) };
}

/**
 * Son kaydedilen taktiği kadroya uydurur: kadrodan çıkan oyuncunun (satış, PAF'a iniş) yuvası en
 * uygun oyuncuyla doldurulur; formasyon, roller, talimatlar ve senaryolar korunur. Yerine giren
 * oyuncu senaryo formasyonlarında da onun yerine geçer. Yedek kulübesinden eksilenin (ilk 11'e
 * geçen, kadrodan çıkan, o maçta oynayamayan) yeri kalan en güçlü oyuncuyla dolar
 * (`refillBench`). Senaryo değişikliklerinden, vuruculardan, hedef forvetten ve oyuncu
 * talimatlarından geçersiz olanlar düşer; mevkisine uymayan rol yuvanın varsayılanına döner
 * (`normalizeRoles`). Taktik hiç okunamıyorsa (şema) otomatik dizilim.
 */
export function repairTactic(saved: unknown, squad: PlayerInternal[]): Tactic {
  return tryRepair(saved, squad) ?? autoTactic(squad);
}

/**
 * Eksilen yedek kulübesini doldurur: menajerin seçtiği yedeklerden kalanlar yerinde kalır, boşalan
 * her yer ilk 11'de ve kulübede olmayan en güçlü oyuncuyla dolar (eşitlikte id; aynı kadro her
 * çağrıda aynı kulübeyi verir). Kulübede kaleci kalmadıysa ve boşta kaleci varsa ilk boş yer onun
 * (sakatlanan kalecinin yerine saha oyuncusu geçmesin). Kulübe menajerin bıraktığından büyümez.
 */
function refillBench(
  kept: string[],
  size: number,
  squad: PlayerInternal[],
  starterIds: ReadonlySet<string>,
): string[] {
  if (kept.length >= size) return kept;
  const bench = [...kept];
  const taken = new Set([...starterIds, ...kept]);
  const free = squad
    .filter((p) => !taken.has(p.id))
    .sort((a, b) => b.currentAbility - a.currentAbility || a.id.localeCompare(b.id));
  const byId = new Map(squad.map((p) => [p.id, p]));
  const hasKeeper = bench.some((id) => byId.get(id)?.position === "GK");
  const keeper = hasKeeper ? undefined : free.find((p) => p.position === "GK");
  const order = keeper ? [keeper, ...free.filter((p) => p !== keeper)] : free;
  for (const p of order) {
    if (bench.length >= size) break;
    bench.push(p.id);
  }
  return bench;
}

/** `repairTactic`'in onarımı; kayıt kullanılamıyorsa (şema, 11 kişi çıkmıyor) null. */
function tryRepair(saved: unknown, squad: PlayerInternal[]): Tactic | null {
  const parsed = TacticSchema.safeParse(saved);
  if (!parsed.success || squad.length < 11) return null;
  const tactic = normalizeRoles(parsed.data);
  const inSquad = new Set(squad.map((p) => p.id));
  const slots = FORMATION_SLOTS[tactic.formation];

  const used = new Set<string>();
  const lineup: (LineupSlot | null)[] = slots.map((_, slot) => {
    const entry = tactic.lineup.find((s) => s.slot === slot);
    if (!entry || !inSquad.has(entry.playerId)) return null;
    used.add(entry.playerId);
    return entry;
  });
  // Boş yuvalar: ilk 11'de olmayan en uygun oyuncu (yedekteki de olabilir); rol yuvanınki kalır.
  lineup.forEach((entry, slot) => {
    if (entry) return;
    const position = slots[slot]!.position;
    let best: PlayerInternal | null = null;
    let bestScore = -Infinity;
    for (const p of squad) {
      if (used.has(p.id)) continue;
      // Önce kendi mevkisinden oyuncu; yoksa yuvada en güçlüsü (Halit kararı, 2026-12-06).
      const score = slotAbility(p, position) + (p.position === position ? 1000 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    if (!best) return;
    used.add(best.id);
    const role = tactic.lineup.find((s) => s.slot === slot)?.role ?? slots[slot]!.role;
    lineup[slot] = { slot, playerId: best.id, role };
  });
  if (lineup.some((e) => e === null)) return null;

  const starters = lineup as LineupSlot[];
  const starterIds = new Set(starters.map((s) => s.playerId));
  const bench = refillBench(
    tactic.bench.filter((id) => inSquad.has(id) && !used.has(id)),
    tactic.bench.length,
    squad,
    starterIds,
  );
  const keep = (plans: SubstitutionPlan[] | undefined) =>
    plans?.filter((p) => starterIds.has(p.outPlayerId) && bench.includes(p.inPlayerId));
  // Yuvası doldurulan oyuncu: eski oyuncunun id'si → yerine gelenin.
  const replaced = new Map<string, string>();
  for (const s of starters) {
    const old = tactic.lineup.find((e) => e.slot === s.slot)?.playerId;
    if (old && old !== s.playerId) replaced.set(old, s.playerId);
  }
  const reshape = (shape: ScenarioShape): ScenarioShape => ({
    ...shape,
    lineup: shape.lineup.map((e) => ({ ...e, playerId: replaced.get(e.playerId) ?? e.playerId })),
  });
  const perScenario = <T, U>(value: Partial<Record<string, T>> | undefined, fix: (v: T) => U) =>
    value
      ? Object.fromEntries(
          SCENARIOS.flatMap((k) => {
            const v = value[k];
            return v === undefined ? [] : [[k, fix(v)] as const];
          }),
        )
      : undefined;
  const takers = Object.fromEntries(
    Object.entries(tactic.setPieceTakers ?? {}).filter(([, id]) => starterIds.has(id)),
  );
  const outfield = new Set(starters.filter((s) => s.slot !== 0).map((s) => s.playerId));
  const {
    substitutions,
    scenarioShapes,
    setPieceTakers,
    targetForwardId,
    playerInstructions,
    ...rest
  } = tactic;
  const repaired: Tactic = {
    ...rest,
    lineup: starters,
    bench,
    ...(substitutions ? { substitutions: perScenario(substitutions, (p) => keep(p) ?? []) } : {}),
    ...(scenarioShapes ? { scenarioShapes: perScenario(scenarioShapes, reshape) } : {}),
    ...(setPieceTakers ? { setPieceTakers: takers } : {}),
    ...(targetForwardId && starterIds.has(targetForwardId) ? { targetForwardId } : {}),
    ...(playerInstructions
      ? { playerInstructions: playerInstructions.filter((p) => outfield.has(p.playerId)) }
      : {}),
  };
  const check = TacticSchema.safeParse(repaired);
  return check.success ? check.data : null;
}

/**
 * Maçta kullanılacak taktik. GAME_DESIGN: "Teslim etmeyen son kaydettiği taktiği oynar."
 * Hiç kaydı olmayan kulüp (botlar dahil) için otomatik dizilim kurulur; `conditionOf` maç saatindeki
 * giriş kondisyonunu verir (yorgun oyuncu dinlenir), `autoFormation` otomatik dizilimin formasyonunu
 * (botun sabit formasyonu; verilmezse 4-4-2). Kadro değiştiyse son taktik onarılır (`repairTactic`).
 */
export function resolveMatchTactic(
  saved: unknown,
  squad: PlayerInternal[],
  conditionOf?: ConditionOf,
  autoFormation?: Formation,
): Tactic {
  return resolveMatchTacticSource(saved, squad, conditionOf, autoFormation).tactic;
}

/**
 * `resolveMatchTactic` ve taktiğin kaynağı: `saved` kayıtlı taktik (gerekiyorsa onarılmış), `auto`
 * otomatik dizilim (kayıt yok ya da kullanılamıyor). Menajere maçtan önce gösterilir (`getTactic`).
 */
export function resolveMatchTacticSource(
  saved: unknown,
  squad: PlayerInternal[],
  conditionOf?: ConditionOf,
  autoFormation?: Formation,
): { tactic: Tactic; source: TacticSource } {
  const repaired = saved === undefined || saved === null ? null : tryRepair(saved, squad);
  return repaired
    ? { tactic: repaired, source: "saved" }
    : { tactic: autoTactic(squad, conditionOf, autoFormation), source: "auto" };
}

/** Kayıtlı taktik maçta kullanılabilir mi (kayıt var ve şemaya uyuyor). */
export const isUsableTactic = (saved: unknown): boolean =>
  saved !== undefined && saved !== null && TacticSchema.safeParse(saved).success;
