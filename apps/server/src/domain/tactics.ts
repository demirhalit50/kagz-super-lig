import { autoPickTactic } from "@kagz/engine";
import { TacticSchema, type PlayerInternal, type Tactic } from "@kagz/shared";

/**
 * Kayıtlı taktik hâlâ geçerli mi? (Oyuncular kulüpte mi, şema uygun mu.)
 * Geçersizse null döner; çağıran otomatik taktiğe düşer.
 */
export function validateTacticForSquad(tactic: unknown, squad: PlayerInternal[]): Tactic | null {
  const parsed = TacticSchema.safeParse(tactic);
  if (!parsed.success) return null;
  const ids = new Set(squad.map((p) => p.id));
  const all = [...parsed.data.lineup.map((s) => s.playerId), ...parsed.data.bench];
  return all.every((id) => ids.has(id)) ? parsed.data : null;
}

/**
 * Maçta kullanılacak taktik. GAME_DESIGN: "Teslim etmeyen son kaydettiği taktiği oynar."
 * Hiç kaydı olmayan (ya da artık geçersiz olan) kulüp için otomatik dizilim kurulur.
 */
export function resolveMatchTactic(saved: unknown, squad: PlayerInternal[]): Tactic {
  return (
    validateTacticForSquad(saved, squad) ??
    autoPickTactic(
      squad.map((p) => ({ id: p.id, position: p.position, currentAbility: p.currentAbility })),
    )
  );
}
