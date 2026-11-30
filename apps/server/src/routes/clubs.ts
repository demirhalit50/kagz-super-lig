import { POSITIONS, contract, type Club } from "@kagz/shared";
import { and, asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { clubs, players, tactics, users } from "../db/schema";
import { rowToInternal, toPublicPlayer } from "../domain/players";
import { badRequest, forbidden, notFound } from "../http/errors";
import { registerRoute } from "../http/route";
import { getSetting } from "../settings/service";

const clubColumns = {
  id: clubs.id,
  name: clubs.name,
  shortName: clubs.shortName,
  ownerName: users.displayName,
  isBot: clubs.isBot,
  primaryColor: clubs.primaryColor,
  secondaryColor: clubs.secondaryColor,
  stadiumName: clubs.stadiumName,
};

export function clubRoutes(app: FastifyInstance, { db }: AppDeps) {
  registerRoute(app, contract.listClubs, async () => {
    const rows: Club[] = await db
      .select(clubColumns)
      .from(clubs)
      .leftJoin(users, eq(users.id, clubs.ownerUserId))
      .orderBy(asc(clubs.name));
    return rows;
  });

  registerRoute(app, contract.getClub, async ({ params }) => {
    const [club] = await db
      .select(clubColumns)
      .from(clubs)
      .leftJoin(users, eq(users.id, clubs.ownerUserId))
      .where(eq(clubs.id, params.clubId));
    if (!club) throw notFound("Kulüp");
    const width = await getSetting(db, "potential.placeholderRangeWidth");
    const rows = await db
      .select()
      .from(players)
      .where(and(eq(players.clubId, club.id), eq(players.squad, "first")));
    const order = (p: (typeof rows)[number]) => POSITIONS.indexOf(p.position);
    rows.sort((a, b) => order(a) - order(b) || (a.shirtNumber ?? 99) - (b.shirtNumber ?? 99));
    return { club, players: rows.map((r) => toPublicPlayer(rowToInternal(r), width)) };
  });

  /** Taktik yalnızca kulübün sahibine açıktır (rakip maçtan önce göremez). */
  const assertOwner = async (clubId: string, userClubId: string | null | undefined) => {
    const [club] = await db.select({ id: clubs.id }).from(clubs).where(eq(clubs.id, clubId));
    if (!club) throw notFound("Kulüp");
    if (userClubId !== clubId) throw forbidden("Yalnızca kendi kulübünün taktiğini görebilirsin");
  };

  registerRoute(app, contract.getTactic, async ({ params, user }) => {
    await assertOwner(params.clubId, user?.clubId);
    const [row] = await db.select().from(tactics).where(eq(tactics.clubId, params.clubId));
    return {
      tactic: row
        ? { clubId: row.clubId, tactic: row.tactic, updatedAt: row.updatedAt.toISOString() }
        : null,
    };
  });

  registerRoute(app, contract.saveTactic, async ({ params, body, user }) => {
    await assertOwner(params.clubId, user?.clubId);
    // TODO(Faz 2): Maçtan `league.tacticLockMinutes` önce kilitle.
    const squad = await db
      .select({ id: players.id })
      .from(players)
      .where(eq(players.clubId, params.clubId));
    const ids = new Set(squad.map((p) => p.id));
    const used = [...body.lineup.map((s) => s.playerId), ...body.bench];
    const foreign = used.filter((id) => !ids.has(id));
    if (foreign.length) throw badRequest("Kadroda olmayan oyuncu", { playerIds: foreign });

    const updatedAt = new Date();
    await db
      .insert(tactics)
      .values({ clubId: params.clubId, tactic: body, updatedAt })
      .onConflictDoUpdate({ target: tactics.clubId, set: { tactic: body, updatedAt } });
    return { clubId: params.clubId, tactic: body, updatedAt: updatedAt.toISOString() };
  });
}
