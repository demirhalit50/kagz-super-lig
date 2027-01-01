import { asc, isNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { players } from "../db/schema";
import { assignPortraits } from "./portrait-slots";

// İlk 16 dosyanın dağılımını koru. Yeni nesil kulüpsüzken de aynı sırada kalır.
// Türkiye saatiyle 1 Ocak 2027 ve sonrasında üretilenler yeni havuzu önce kullanır.
const newGeneration = Date.parse("2027-01-01T00:00:00+03:00");

export async function leaguePortraits(db: Db) {
  const rows = await db
    .select({ id: players.id, age: players.age, createdAt: players.createdAt })
    .from(players)
    .where(isNull(players.retiredSeason))
    .orderBy(asc(players.createdAt), asc(players.id));
  return assignPortraits(
    rows.map((row) => ({ ...row, fresh: row.createdAt.getTime() >= newGeneration })),
  );
}
