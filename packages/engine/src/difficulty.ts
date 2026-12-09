import { MODEL } from "./model";
import type { ShotKind } from "./modifiers";
import { shotGeometry } from "./zones";

/**
 * Gol zorluk puanı (0–100), GAME_DESIGN › Uygulama kuralları: "düşük xG, mesafe, açı, öncesindeki
 * çalımlar, vuruş tipi". Haftanın golü adaylarını belirler. Yalnızca çıktıdır; maçı etkilemez.
 * Hamıbıra onayı (2026-12-09): ağırlıklar burada seçildi.
 */
export interface ShotRecord {
  kind: ShotKind;
  /** Takıma göreli şut noktası. */
  x: number;
  y: number;
  xg: number;
  /** Bu atakta (top kazanılandan beri) yapılan başarılı çalım sayısı. */
  dribbles: number;
}

export function goalDifficulty(shot: ShotRecord): number {
  const D = MODEL.difficulty;
  if (shot.kind === "penalty") return D.penalty;
  const g = shotGeometry(shot.x, shot.y);
  // Düşük xG en büyük etken: xG 0,4 ve üstü 0; altında karesel artar.
  const easy = Math.min(1, shot.xg / 0.4);
  const chance = (1 - easy) * (1 - easy) * D.lowXg;
  // Mesafe: 6 m'de 0, 30 m ve ötesinde tam puan (karekök yok: uzaklığın karesiyle).
  const distance = Math.min(1, Math.max(0, (g.distanceSq - 36) / (900 - 36))) * D.distance;
  // Açı: kale çizgisine paralel sapma, uzaklığa oranla.
  const angle = (Math.min(1.5, g.dy / (g.dx + 1)) / 1.5) * D.angle;
  const dribbles = Math.min(D.maxDribbles, shot.dribbles) * D.perDribble;
  const technique = D.kind[shot.kind] ?? 0;
  return Math.round(Math.min(100, Math.max(0, chance + distance + angle + dribbles + technique)));
}
