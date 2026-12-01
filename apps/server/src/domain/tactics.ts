import { FORMATION_SLOTS, autoPickTactic, positionPenalty } from "@kagz/engine";
import {
  TacticSchema,
  type LineupSlot,
  type PlayerInternal,
  type SubstitutionPlan,
  type Tactic,
} from "@kagz/shared";

const autoTactic = (squad: PlayerInternal[]): Tactic =>
  autoPickTactic(
    squad.map((p) => ({ id: p.id, position: p.position, currentAbility: p.currentAbility })),
  );

/**
 * Son kaydedilen taktiği kadroya uydurur: kadrodan çıkan oyuncunun (satış, PAF'a iniş) yuvası en
 * uygun oyuncuyla doldurulur; formasyon, roller, talimatlar ve senaryolar korunur. Yedeklerden ve
 * senaryo değişikliklerinden geçersiz olanlar düşer. Taktik hiç okunamıyorsa (şema) otomatik dizilim.
 */
export function repairTactic(saved: unknown, squad: PlayerInternal[]): Tactic {
  const parsed = TacticSchema.safeParse(saved);
  if (!parsed.success || squad.length < 11) return autoTactic(squad);
  const tactic = parsed.data;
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
      const score = p.currentAbility - positionPenalty(p.position, position);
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
  if (lineup.some((e) => e === null)) return autoTactic(squad);

  const starters = lineup as LineupSlot[];
  const bench = tactic.bench.filter((id) => inSquad.has(id) && !used.has(id));
  const keep = (plans: SubstitutionPlan[] | undefined) =>
    plans?.filter(
      (p) => starters.some((s) => s.playerId === p.outPlayerId) && bench.includes(p.inPlayerId),
    );
  const losing = keep(tactic.substitutions?.losing);
  const winning = keep(tactic.substitutions?.winning);
  const repaired: Tactic = {
    ...tactic,
    lineup: starters,
    bench,
    ...(tactic.substitutions
      ? {
          substitutions: {
            ...(losing ? { losing } : {}),
            ...(winning ? { winning } : {}),
          },
        }
      : {}),
  };
  const check = TacticSchema.safeParse(repaired);
  return check.success ? check.data : autoTactic(squad);
}

/**
 * Maçta kullanılacak taktik. GAME_DESIGN: "Teslim etmeyen son kaydettiği taktiği oynar."
 * Hiç kaydı olmayan kulüp için otomatik dizilim kurulur; kadro değiştiyse son taktik onarılır
 * (`repairTactic`).
 */
export function resolveMatchTactic(saved: unknown, squad: PlayerInternal[]): Tactic {
  return saved === undefined || saved === null ? autoTactic(squad) : repairTactic(saved, squad);
}
