import { contract } from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import type { Db } from "../db/client";
import { clubs } from "../db/schema";
import { forbidden, notFound } from "../http/errors";
import { registerRoute } from "../http/route";
import { loanState, repayLoan, takeLoan } from "../league/loans";

/** Kulüp var mı ve isteyen sahibi mi (kredi ayrıntısı yalnızca sahibine açık). */
async function assertOwner(db: Db, clubId: string, userClubId: string | null | undefined) {
  const [club] = await db.select({ id: clubs.id }).from(clubs).where(eq(clubs.id, clubId));
  if (!club) throw notFound("Kulüp");
  if (userClubId !== clubId) throw forbidden("Krediyi yalnızca kulübün sahibi görür ve yönetir");
}

/** Kredi (GAME_DESIGN › Stadyum ve ekonomi › Kredi). */
export function loanRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const clock = () => deps.now?.() ?? new Date();

  registerRoute(app, contract.getClubLoan, async ({ params, user }) => {
    await assertOwner(db, params.clubId, user?.clubId);
    return loanState(db, params.clubId);
  });

  registerRoute(app, contract.takeLoan, async ({ params, body, user }) => {
    await assertOwner(db, params.clubId, user?.clubId);
    return takeLoan(db, params.clubId, body, clock());
  });

  registerRoute(app, contract.repayLoan, async ({ params, body, user }) => {
    await assertOwner(db, params.clubId, user?.clubId);
    return repayLoan(db, params.clubId, body, clock());
  });
}
