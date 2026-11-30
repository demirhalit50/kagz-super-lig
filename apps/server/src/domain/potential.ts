import { createHash } from "node:crypto";
import type { PotentialRange } from "@kagz/shared";

/**
 * Potansiyeli istemciye gösterilecek bir ARALIĞA çevirir.
 *
 * GAME_DESIGN kuralları:
 * - Aralık gerçek değeri her zaman içerir ama ortalanmaz.
 * - Genişlik hocanın "oyuncu tanıma" özelliğine bağlıdır (±4 … ±12).
 *
 * TODO(Faz 3/5): Şimdilik sabit genişlikli yer tutucu. Hoca sistemi gelince `width`
 * hocadan, `salt` kulüpten gelecek (farklı kulüpler farklı aralık görür).
 *
 * Kaydırma oyuncu id'sine bağlı deterministik bir değerdir: aynı oyuncu her istekte aynı aralığı
 * görür, böylece istekleri tekrarlayarak ortalama alıp gerçek değeri bulmak mümkün olmaz.
 */
export function potentialRange(
  input: { playerId: string; potential: number; currentAbility: number },
  width: number,
  salt = "",
): PotentialRange {
  const digest = createHash("sha256").update(`${salt}:${input.playerId}`).digest();
  const fraction = digest.readUInt32BE(0) / 0xffffffff; // 0–1
  // Gerçek değer aralığın %10–%90'ı arasında bir yere düşer.
  const below = Math.round(width * (0.1 + 0.8 * fraction));
  let min = input.potential - below;
  let max = min + width;
  // Sınırlar: potansiyel MY'nin altında olamaz, 100'ü aşamaz.
  if (min < input.currentAbility) {
    max += input.currentAbility - min;
    min = input.currentAbility;
  }
  if (max > 100) {
    min = Math.max(input.currentAbility, min - (max - 100));
    max = 100;
  }
  min = Math.max(1, Math.min(min, input.potential));
  max = Math.min(100, Math.max(max, input.potential));
  return { min, max };
}
