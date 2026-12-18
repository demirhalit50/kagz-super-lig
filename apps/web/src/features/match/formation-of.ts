import { FORMATION_LAYOUTS, type Formation, type LineupEntry } from "@kagz/shared";
/**
 * Sahadaki 11'in dizilişi: yuva mevkilerinden (maç kadrosu yuva sırasında, mevki yuvanın mevkisi)
 * formasyon bulunur. Hiçbiri tutmazsa null.
 */
export function formationOf(lineup: readonly LineupEntry[]): Formation | null {
  const bySlot = [...lineup].sort((a, b) => a.slot - b.slot).map((p) => p.position);
  for (const [formation, layout] of Object.entries(FORMATION_LAYOUTS) as [
    Formation,
    (typeof FORMATION_LAYOUTS)[Formation],
  ][]) {
    if (layout.length === bySlot.length && layout.every((s, i) => s.position === bySlot[i])) {
      return formation;
    }
  }
  return null;
}
