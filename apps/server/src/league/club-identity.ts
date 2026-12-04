import type { ClubIdentity, ClubIdentityStatus, UpdateClubIdentityBody, User } from "@kagz/shared";
import { eq, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import { activeClub } from "../db/active-clubs";
import type { Db } from "../db/client";
import { clubs } from "../db/schema";
import { CLUBS_LOCK, clubNameTaken } from "../domain/clubs";
import { HttpError, badRequest, notFound } from "../http/errors";
import { seasonState } from "./contracts";

type Actor = Pick<User, "id" | "email">;
type ClubRow = typeof clubs.$inferSelect;

const identityOf = (club: ClubRow): ClubIdentity => ({
  name: club.name,
  shortName: club.shortName,
  stadiumName: club.stadiumName,
  primaryColor: club.primaryColor,
  secondaryColor: club.secondaryColor,
  kitPattern: club.kitPattern ?? "plain",
});

/**
 * Kulüp kimliği (ad, kısaltma, stadyum, renkler, forma) ve değiştirilebilir mi: yalnızca ara
 * dönemde (GAME_DESIGN › Ligi iptal et: admin ligi iptal etti, yeni sezon başlamadı).
 */
export async function clubIdentity(db: Db, clubId: string): Promise<ClubIdentityStatus> {
  const [club] = await db.select().from(clubs).where(eq(clubs.id, clubId));
  if (!club) throw notFound("Kulüp");
  const { paused } = await seasonState(db);
  return { identity: identityOf(club), canChange: paused };
}

/**
 * Ara dönemde kulüp kimliğini değiştirir (sınırsız). Kurallar kuruluştakiyle aynı: iki renk farklı,
 * ad ve kısaltma ligdeki (çöpte olmayan) başka kulüpte olamaz (büyük/küçük harf duyarsız),
 * kısaltma büyük harfle saklanır. Yalnızca değişen alanlar işlem kaydına (`club.identity`) düşer.
 */
export async function updateClubIdentity(
  db: Db,
  change: { clubId: string; actor: Actor; body: UpdateClubIdentityBody },
): Promise<ClubIdentityStatus> {
  const { clubId, actor } = change;
  const body = {
    ...change.body,
    ...(change.body.shortName ? { shortName: change.body.shortName.toLocaleUpperCase("tr") } : {}),
  };
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    // Ad denetimi ile yazma arasına kulüp kurma ya da başka bir ad değişikliği girmesin.
    await tx.execute(sql`select pg_advisory_xact_lock(${CLUBS_LOCK})`);
    const [club] = await tx.select().from(clubs).where(eq(clubs.id, clubId));
    if (!club) throw notFound("Kulüp");
    if (!(await seasonState(tx)).paused) {
      throw new HttpError(
        409,
        "identity_locked",
        "Kulüp adı, renkler ve forma yalnızca lig iptal edilip yeni sezon başlamadan değişir",
      );
    }

    const current = identityOf(club);
    const next = { ...current, ...body };
    if (next.primaryColor.toLowerCase() === next.secondaryColor.toLowerCase()) {
      throw badRequest("Ana renk ve ikinci renk farklı olmalı");
    }
    const before: Partial<ClubIdentity> = {};
    const after: Partial<ClubIdentity> = {};
    for (const key of Object.keys(body) as (keyof ClubIdentity)[]) {
      if (current[key] === next[key]) continue;
      Object.assign(before, { [key]: current[key] });
      Object.assign(after, { [key]: next[key] });
    }
    if (Object.keys(after).length === 0) {
      throw new HttpError(400, "no_changes", "Hiçbir alan değişmedi");
    }

    const others = await tx
      .select({ id: clubs.id, name: clubs.name, shortName: clubs.shortName })
      .from(clubs)
      .where(activeClub());
    if (clubNameTaken(others, { name: after.name, shortName: after.shortName }, clubId)) {
      throw new HttpError(409, "club_name_taken", "Bu ad ya da kısaltma başka bir kulüpte");
    }

    await tx.update(clubs).set(after).where(eq(clubs.id, clubId));
    await writeAudit(tx, { actor, action: "club.identity", target: clubId, before, after });
    return { identity: next, canChange: true };
  });
}
