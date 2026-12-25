import { BUG_REPORTS_PER_DAY, contract } from "@kagz/shared";
import { aliasedTable, and, count, desc, eq, gt, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { writeAudit } from "../audit/audit";
import { clubs, fixtures, users } from "../db/schema";
import { bugReports } from "../db/schema-social";
import { HttpError, notFound } from "../http/errors";
import { registerRoute } from "../http/route";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * "Hata bildir" (Burak, 2026-12-25): maç ekranında görülen hata, maçı ve dakikasıyla kaydedilir;
 * admin panelinde listelenir ve o an tekrarda açılır.
 */
export function bugReportRoutes(app: FastifyInstance, { db, now }: AppDeps) {
  const clock = () => now?.() ?? new Date();

  registerRoute(app, contract.createBugReport, async ({ body, user }) => {
    const [fixture] = await db
      .select({ id: fixtures.id })
      .from(fixtures)
      .where(eq(fixtures.id, body.fixtureId));
    if (!fixture) throw notFound("Maç");
    const [sent] = await db
      .select({ n: count() })
      .from(bugReports)
      .where(
        and(
          eq(bugReports.userId, user!.id),
          gt(bugReports.createdAt, new Date(clock().getTime() - DAY_MS)),
        ),
      );
    if (sent!.n >= BUG_REPORTS_PER_DAY)
      throw new HttpError(429, "too_many_reports", "Bugünlük bildirim sınırına ulaştın");
    await db.insert(bugReports).values({ ...body, userId: user!.id, createdAt: clock() });
    return { ok: true as const };
  });

  registerRoute(app, contract.adminListBugReports, async () => {
    const home = aliasedTable(clubs, "home");
    const away = aliasedTable(clubs, "away");
    const rows = await db
      .select({ report: bugReports, by: users.displayName, home: home.name, away: away.name })
      .from(bugReports)
      .innerJoin(users, eq(users.id, bugReports.userId))
      .innerJoin(fixtures, eq(fixtures.id, bugReports.fixtureId))
      .innerJoin(home, eq(home.id, fixtures.homeClubId))
      .innerJoin(away, eq(away.id, fixtures.awayClubId))
      .orderBy(sql`${bugReports.doneAt} is not null`, desc(bugReports.createdAt))
      .limit(200);
    return rows.map(({ report: r, by, home: h, away: a }) => ({
      id: r.id,
      fixtureId: r.fixtureId,
      second: r.second,
      kind: r.kind,
      note: r.note,
      view: r.view,
      by,
      match: `${h} – ${a}`,
      createdAt: r.createdAt.toISOString(),
      done: r.doneAt !== null,
    }));
  });

  registerRoute(app, contract.adminSetBugReportDone, async ({ params, body, user }) =>
    db.transaction(async (tx) => {
      const [before] = await tx
        .select()
        .from(bugReports)
        .where(eq(bugReports.id, params.reportId))
        .for("update");
      if (!before) throw notFound("Bildirim");
      await tx
        .update(bugReports)
        .set({ doneAt: body.done ? clock() : null })
        .where(eq(bugReports.id, before.id));
      await writeAudit(tx, {
        actor: user,
        action: "bugReport.done",
        target: before.id,
        before: { done: before.doneAt !== null },
        after: { done: body.done },
      });
      return { ok: true as const };
    }),
  );
}
