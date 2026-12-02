import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { coaches } from "../db/schema";
import { potentialView, type PotentialView } from "../domain/potential";
import { getSetting } from "../settings/service";

/**
 * Bakanın potansiyel aralığını nasıl gördüğü (GAME_DESIGN › Görünürlük): kendi kulübünün
 * hocasının "oyuncu tanıma" özelliğine göre ±4 … ±12. Kulübü ya da hocası olmayan (ve giriş
 * yapmamış ziyaretçi) en geniş aralığı görür. Hoca kiralama Faz 5'te gelir; o zamana kadar herkes
 * en geniş aralığı görür.
 */
export async function viewerPotentialView(
  db: Db,
  clubId: string | null | undefined,
): Promise<PotentialView> {
  const rules = {
    best: await getSetting(db, "potential.halfWidthBest"),
    worst: await getSetting(db, "potential.halfWidthWorst"),
  };
  let judging: number | null = null;
  if (clubId) {
    const rows = await db
      .select({ attributes: coaches.attributes })
      .from(coaches)
      .where(eq(coaches.clubId, clubId));
    for (const { attributes } of rows) {
      const value = attributes.playerJudging;
      if (typeof value === "number") judging = Math.max(judging ?? 0, value);
    }
  }
  return potentialView(judging, rules);
}
