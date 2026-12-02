import { and, desc, eq, lte, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { favoriteHistory, users } from "../db/schema";

/**
 * Misafirin favori takımı (GAME_DESIGN › Misafir). Favori istenildiği zaman değişir; her değişiklik
 * geçmişe yazılır, çünkü bir maçın ödülü o maçın **taktik kilidi anındaki** favoriye göre verilir.
 */
export async function setFavorite(
  tx: Db,
  userId: string,
  clubId: string | null,
  at: Date,
): Promise<void> {
  await tx.update(users).set({ favoriteClubId: clubId }).where(eq(users.id, userId));
  await tx.insert(favoriteHistory).values({ userId, clubId, since: at });
}

/** Kullanıcının verilen andaki favori takımı (o andan önceki son kayıt); yoksa null. */
export async function favoriteClubAt(db: Db, userId: string, at: Date): Promise<string | null> {
  const [row] = await db
    .select({ clubId: favoriteHistory.clubId })
    .from(favoriteHistory)
    .where(and(eq(favoriteHistory.userId, userId), lte(favoriteHistory.since, at)))
    .orderBy(desc(favoriteHistory.since), desc(favoriteHistory.id))
    .limit(1);
  return row?.clubId ?? null;
}

/**
 * Verilen anda favorisi bu kulüp olan kullanıcılar (ödül dağıtımı için; jeton hesabı `social/`
 * tarafındadır). Her kullanıcının o andan önceki son kaydına bakılır.
 */
export async function usersFavoring(db: Db, clubId: string, at: Date): Promise<string[]> {
  const rows = await db.execute<{ user_id: string }>(sql`
    select h.user_id
    from (
      select distinct on (user_id) user_id, club_id
      from favorite_history
      where since <= ${at.toISOString()}::timestamptz
      order by user_id, since desc, id desc
    ) h
    where h.club_id = ${clubId}
    order by h.user_id
  `);
  return rows.map((r) => r.user_id);
}
