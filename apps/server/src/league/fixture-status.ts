import type { FixtureStatus } from "@kagz/shared";
import { eq, notInArray } from "drizzle-orm";
import type { Db } from "../db/client";
import { fixtures, seasons } from "../db/schema";

/**
 * Bitmiş maç: oynandı (hükmen dahil) ya da admin "oynanmamış say" diye iptal etti (GAME_DESIGN ›
 * Maç iptali). Sezonun, haftanın ve play-off'un bitip bitmediği buna bakar; iptal edilen maç
 * beklenmez. Puan, gelişim, gelir gibi sonuç hesapları ise yalnızca `played`a bakar.
 */
export const FINISHED_STATUSES = [
  "played",
  "cancelled",
] as const satisfies readonly FixtureStatus[];

export const isFinished = (status: FixtureStatus): boolean =>
  (FINISHED_STATUSES as readonly FixtureStatus[]).includes(status);

/** Bitmemiş maçlar (sorgu koşulu). */
export const unfinished = () => notInArray(fixtures.status, [...FINISHED_STATUSES]);

/**
 * Admin ligi iptal etti mi (GAME_DESIGN › Ligi iptal et)? İptal edilen sezon şampiyonsuz kapanır:
 * play-off kurulmaz, ödül töreni açılmaz, sonraki sezonun lig dağılımı aynen kalır.
 */
export async function seasonCancelled(db: Db, season: number): Promise<boolean> {
  const [row] = await db
    .select({ cancelledAt: seasons.cancelledAt })
    .from(seasons)
    .where(eq(seasons.season, season));
  return Boolean(row?.cancelledAt);
}
