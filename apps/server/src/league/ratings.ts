import type { PlayerPublic, SeasonRating } from "@kagz/shared";
import { sql } from "drizzle-orm";
import type { Db } from "../db/client";

/**
 * Sezon puan ortalaması (GAME_DESIGN › Maç sonu raporu): oyuncunun bu sezon oynanmış resmi
 * maçlarda (lig, kupa, play-off) aldığı puanların ortalaması ve puan aldığı maç sayısı. Yayındaki
 * (`live`) maçın puanı sonuç açıklanmadan sızmasın diye yalnızca `played` maçlar sayılır; hükmen
 * maçta motor çalışmadığı için puan yoktur. Puanı olmayan oyuncu haritada yer almaz.
 */
export async function seasonRatings(
  db: Db,
  season: number,
  playerIds: readonly string[],
): Promise<Map<string, SeasonRating>> {
  if (playerIds.length === 0) return new Map();
  const ids = sql.join(
    playerIds.map((id) => sql`${id}`),
    sql`, `,
  );
  const rows = await db.execute<{ player_id: string; average: number; matches: number }>(sql`
    select r->>'playerId' as player_id,
           avg((r->>'rating')::float8)::float8 as average,
           count(*)::int as matches
    from matches m
    join fixtures f on f.id = m.fixture_id
    cross join lateral jsonb_array_elements(
      coalesce(m.ratings->'home', '[]'::jsonb) || coalesce(m.ratings->'away', '[]'::jsonb)
    ) as r
    where f.season = ${season}
      and f.status = 'played'
      and m.ratings is not null
      and r->>'playerId' in (${ids})
    group by 1
  `);
  return new Map(
    rows.map((r) => [
      r.player_id,
      {
        average: Math.min(10, Math.max(1, Math.round(r.average * 10) / 10)),
        matches: r.matches,
      },
    ]),
  );
}

/** Oyuncuya sezon puan ortalamasını ekler (puanı yoksa olduğu gibi döner). */
export function withSeasonRating(
  player: PlayerPublic,
  ratings: ReadonlyMap<string, SeasonRating>,
): PlayerPublic {
  const rating = ratings.get(player.id);
  return rating ? { ...player, seasonRating: rating } : player;
}
