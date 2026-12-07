import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { activeClub } from "../db/active-clubs";
import type { Db } from "../db/client";
import { analysts, clubs } from "../db/schema";
import { trainingReport } from "../league/development";
import { queueClubEmails, type ClubEntry } from "./notifications";

/**
 * Rapor bildirimleri (GAME_DESIGN › Teknik notlar › Mesaj kutusu): günlük antrenman raporu ve
 * analistin maç sonu raporu menajerin mesaj kutusuna (ve e-postasına) düşer.
 */

/** Mesajda en çok bu kadar oyuncu sayılır; gerisi "ve N oyuncu daha". */
const TRAINING_LIST = 6;

/**
 * Günlük antrenman raporu: günün gelişimi işlendikten sonra, oyuncusu gelişen her menajerli
 * kulübe bir mesaj. Gelişen oyuncu yoksa mesaj gitmez.
 */
export async function queueTrainingReports(db: Db, day: string): Promise<number> {
  const managed = await db
    .select({ id: clubs.id })
    .from(clubs)
    .where(and(activeClub(), eq(clubs.isBot, false), isNotNull(clubs.ownerUserId)));
  const entries: ClubEntry[] = [];
  for (const { id } of managed) {
    const report = await trainingReport(db, id);
    if (report.day !== day || report.players.length === 0) continue;
    const listed = report.players.slice(0, TRAINING_LIST).map((p) => {
      const attrs = Object.keys(p.changes).length;
      const parts = [
        p.abilityChange ? `MY ${p.abilityChange > 0 ? "+" : ""}${p.abilityChange}` : null,
        attrs ? `${attrs} özellik` : null,
      ].filter(Boolean);
      return `${p.firstName} ${p.lastName} (${parts.join(", ")})`;
    });
    const more = report.players.length - listed.length;
    entries.push({
      clubId: id,
      topic: "training",
      key: `training:${day}`,
      title: `Antrenman raporu: ${report.players.length} oyuncu gelişti`,
      body: `${listed.join(", ")}${more > 0 ? ` ve ${more} oyuncu daha` : ""}.`,
      path: "/training",
    });
  }
  return queueClubEmails(db, entries);
}

/** Maç sonu raporu: maç kesinleşince analisti olan taraflara. */
export async function queueMatchReports(
  tx: Db,
  fixture: { id: string; homeClubId: string; awayClubId: string },
): Promise<number> {
  const sides = [fixture.homeClubId, fixture.awayClubId];
  const withAnalyst = await tx
    .select({ clubId: analysts.clubId })
    .from(analysts)
    .where(inArray(analysts.clubId, sides));
  if (withAnalyst.length === 0) return 0;
  const names = new Map(
    (
      await tx
        .select({ id: clubs.id, name: clubs.name })
        .from(clubs)
        .where(inArray(clubs.id, sides))
    ).map((c) => [c.id, c.name]),
  );
  const title = `${names.get(fixture.homeClubId) ?? "Ev sahibi"} – ${names.get(fixture.awayClubId) ?? "Deplasman"}`;
  return queueClubEmails(
    tx,
    withAnalyst
      .flatMap(({ clubId }) => (clubId ? [{ clubId }] : []))
      .map(({ clubId }) => ({
        clubId,
        topic: "report" as const,
        key: `report:${fixture.id}`,
        title: `Maç raporu hazır: ${title}`,
        body: "Analistinin maç sonu raporu maç sayfasında.",
        path: `/matches/${fixture.id}`,
      })),
  );
}
