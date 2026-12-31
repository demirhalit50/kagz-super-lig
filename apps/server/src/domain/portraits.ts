import { asc, isNotNull, isNull, and } from "drizzle-orm";
import type { Db } from "../db/client";
import { players } from "../db/schema";
import { assignPortraits } from "./portrait-slots";

// Tek sorgu. Başka kulüplerin kadro bilgileri istemciye gönderilmez.
export async function leaguePortraits(db: Db) {
  const rows = await db
    .select({ id: players.id, age: players.age })
    .from(players)
    .where(and(isNotNull(players.clubId), isNull(players.retiredSeason)))
    .orderBy(asc(players.createdAt), asc(players.id));
  return assignPortraits(rows);
}
