import { contract } from "@kagz/shared";
import { eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import type { Db } from "../db/client";
import { clubs, users } from "../db/schema";
import { registerRoute } from "../http/route";
import { restoreClub, trashClub, trashedClubIds } from "../league/club-trash";
import { divisionMapOf } from "../league/divisions";
import { currentSeason, joinsSeasonOf } from "../league/service";
import { clubColumns, toClub } from "./clubs";

/**
 * Bot takım silme ve çöp kutusu (admin; GAME_DESIGN › Takım silme ve çöp kutusu). Kurallar
 * `league/club-trash.ts`'te; işlem kaydı orada aynı transaction'da yazılır.
 */
export function clubTrashRoutes(app: FastifyInstance, { db, now }: AppDeps) {
  const clock = () => now?.() ?? new Date();

  const clubRows = async (conn: Db, ids: string[]) =>
    ids.length === 0
      ? []
      : conn
          .select(clubColumns)
          .from(clubs)
          .leftJoin(users, eq(users.id, clubs.ownerUserId))
          .where(inArray(clubs.id, ids));

  registerRoute(app, contract.adminDeleteClub, async ({ params, body, user }) => {
    const r = await trashClub(db, params.clubId, body.reason, user, clock());
    const [club] = await clubRows(db, [r.clubId]);
    return {
      club: toClub(club!),
      deletedAt: r.deletedAt.toISOString(),
      reason: r.reason,
      playerCount: r.playerCount,
    };
  });

  registerRoute(app, contract.adminListTrashedClubs, async () => {
    const trashed = await trashedClubIds(db);
    const rows = new Map(
      (
        await clubRows(
          db,
          trashed.map((t) => t.clubId),
        )
      ).map((c) => [c.id, c]),
    );
    return trashed.map((t) => ({
      club: toClub(rows.get(t.clubId)!),
      deletedAt: t.deletedAt.toISOString(),
      reason: t.reason,
      playerCount: t.playerCount,
    }));
  });

  registerRoute(app, contract.adminRestoreClub, async ({ params, body, user }) => {
    await restoreClub(db, params.clubId, body.reason, user, clock());
    const [club] = await clubRows(db, [params.clubId]);
    const joins = await joinsSeasonOf(db);
    const divisions = await divisionMapOf(db, await currentSeason(db));
    return toClub(club!, joins(params.clubId), divisions?.get(params.clubId));
  });
}
