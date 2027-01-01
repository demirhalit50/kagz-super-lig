import type { ClipAction } from "./clip";

/**
 * Kalecinin şuta hazırlığı (Burak, 2027-01-01): vuruştan önce çöker, ayakları yerden kesilen kısa
 * bir sekmeyle ağırlığını iki ayağına dağıtır ve top gelene kadar alçak durur. Auta giden ve
 * bloklanan şutta da hazırlanır, top geçince doğrulur. Saatler maç saniyesidir.
 */
export interface KeeperSet {
  /** Çökmenin ağırlığı (0–1) ve sekmenin yüksekliği (m). */
  weight: number;
  hop: number;
  /** İniş anında dizlerin fazladan kırılması (0–1). */
  load: number;
}
const smooth = (a: number, b: number, v: number) => {
  const u = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return u * u * (3 - 2 * u);
};
const HOP = 0.42;

export function keeperSet(
  actions: readonly ClipAction[],
  side: ClipAction["side"],
  t: number,
): KeeperSet | undefined {
  for (const a of actions) {
    if (a.side === side || !a.drive || !(a.target || a.delivery)) continue;
    const { release, end } = a.drive;
    if (t < release - 1.1 || t > end + 0.9) continue;
    const weight = smooth(release - 1.1, release - 0.45, t) * (1 - smooth(end, end + 0.9, t));
    if (!weight) continue;
    // Sekme vuruşla aynı anda biter: top ayaktan çıkarken iki ayağı da yerdedir.
    const u = (t - (release - HOP)) / HOP;
    return {
      weight,
      hop: u > 0 && u < 1 ? 0.1 * Math.sin(Math.PI * u) : 0,
      load:
        smooth(release - 0.04, release + 0.1, t) * (1 - smooth(release + 0.2, release + 0.6, t)),
    };
  }
  return undefined;
}
