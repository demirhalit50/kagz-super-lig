import { inArray, isNull } from "drizzle-orm";
import type { Db } from "./client";
import { clubs, players } from "./schema";

/**
 * Çöp kutusunda olmayan kulüpler (GAME_DESIGN › Takım silme ve çöp kutusu). Silinen kulüp
 * listelerde, sezonda ve lig işlerinde (gelişim, yaşlanma, sözleşmeler, PAF, açılış bütçesi) yer
 * almaz; geçmiş maçları ve tabloları olduğu gibi kalır.
 */
export const activeClub = () => isNull(clubs.deletedAt);

/** Ligdeki kulüplerin id'leri (alt sorgu). */
export const activeClubIds = (db: Db) =>
  db.select({ id: clubs.id }).from(clubs).where(activeClub());

/** Oyuncu ligdeki bir kulüpte: çöpteki kulübün oyuncuları donar. */
export const inActiveClub = (db: Db) => inArray(players.clubId, activeClubIds(db));
