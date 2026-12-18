import {
  MATCH_FIXING_CLAIM_STATUS_LABELS,
  type DecideMatchFixingClaimBody,
  type MatchFixingClaim,
  type MatchFixingClaimBody,
  type MyMatchFixingClaims,
  type User,
} from "@kagz/shared";
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { clubs, fixtures, inboxMessages, news } from "../db/schema";
import { matchFixingClaims } from "../db/schema-social";
import { HttpError, notFound } from "../http/errors";
import { SYSTEM_NEWS_AUTHOR } from "../league/big-moments";
import { currentSeason } from "../league/service";
import { getSetting } from "../settings/service";
import { decidableFixture } from "./match-fixing-penalty";
import { sendBulletin } from "./match-fixing";

/**
 * Şike iddiası (GAME_DESIGN › Admin paneli ve güven › Şike tespiti › Şike iddiası). Menajer
 * oynanmış bir lig maçı için (kendi kulübünün maçı hariç) gerekçeyle iddiada bulunur (sezonda `matchFixing.claimsPerSeason`,
 * aynı maç için bir kez). İddia bütün adminlere kırmızı bülten olarak gider ve işlem kaydına
 * yalnızca adminlerin gördüğü `matchFixing.claim` olarak yazılır. Admin kararı (yerinde / yersiz)
 * iddia edenin mesaj kutusuna düşer; karar da yalnızca adminlere görünür
 * (`matchFixing.claimDecision`): yersiz bulunan suçlama herkese duyurulmaz.
 */

type ClaimRow = typeof matchFixingClaims.$inferSelect;
type Actor = Pick<User, "id" | "email">;

const home = alias(clubs, "mf_claim_home");
const away = alias(clubs, "mf_claim_away");

/** İddiaları okunur hale getirir (maç adı, tur, iddia edenin kulübü). */
async function toClaims(db: Db, rows: readonly ClaimRow[]): Promise<MatchFixingClaim[]> {
  if (rows.length === 0) return [];
  const fixtureRows = await db
    .select({ id: fixtures.id, round: fixtures.round, home: home.name, away: away.name })
    .from(fixtures)
    .innerJoin(home, eq(home.id, fixtures.homeClubId))
    .innerJoin(away, eq(away.id, fixtures.awayClubId))
    .where(inArray(fixtures.id, [...new Set(rows.map((r) => r.fixtureId))]));
  const byFixture = new Map(fixtureRows.map((f) => [f.id, f]));
  const clubIds = [...new Set(rows.flatMap((r) => (r.claimantClubId ? [r.claimantClubId] : [])))];
  const names = new Map(
    clubIds.length
      ? (
          await db
            .select({ id: clubs.id, name: clubs.name })
            .from(clubs)
            .where(inArray(clubs.id, clubIds))
        ).map((c) => [c.id, c.name])
      : [],
  );
  return rows.map((r) => {
    const f = byFixture.get(r.fixtureId);
    return {
      id: r.id,
      fixtureId: r.fixtureId,
      match: f ? `${f.home} – ${f.away}` : "?",
      round: f?.round ?? 1,
      claimantClubName: (r.claimantClubId && names.get(r.claimantClubId)) || "?",
      reason: r.reason,
      createdAt: r.createdAt.toISOString(),
      status: r.status,
      decisionNote: r.decisionNote,
    };
  });
}

async function ownClubId(db: Db, userId: string): Promise<string | null> {
  const [club] = await db
    .select({ id: clubs.id })
    .from(clubs)
    .where(eq(clubs.ownerUserId, userId))
    .limit(1);
  return club?.id ?? null;
}

/** Menajerin bu sezonki iddiaları ve kalan hakkı (kulübü yoksa boş liste, hak 0). */
export async function myMatchFixingClaims(
  db: Db,
  user: Pick<User, "id">,
): Promise<MyMatchFixingClaims> {
  const limit = await getSetting(db, "matchFixing.claimsPerSeason");
  if (!(await ownClubId(db, user.id))) return { limit, remaining: 0, claims: [] };
  const season = await currentSeason(db);
  const rows = await db
    .select()
    .from(matchFixingClaims)
    .where(and(eq(matchFixingClaims.claimantUserId, user.id), eq(matchFixingClaims.season, season)))
    .orderBy(desc(matchFixingClaims.createdAt));
  return { limit, remaining: Math.max(0, limit - rows.length), claims: await toClaims(db, rows) };
}

export async function createMatchFixingClaim(
  db: Db,
  fixtureId: string,
  body: MatchFixingClaimBody,
  user: Actor,
  now: Date,
): Promise<MatchFixingClaim> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const clubId = await ownClubId(tx, user.id);
    if (!clubId) throw new HttpError(403, "no_club", "Şike iddiası için kulübün olmalı");
    const [fixture] = await tx.select().from(fixtures).where(eq(fixtures.id, fixtureId));
    if (!fixture) throw notFound("Maç");
    if (fixture.competition !== "league" || fixture.status !== "played") {
      throw new HttpError(
        409,
        "fixture_not_played",
        "Şike iddiası yalnızca oynanmış lig maçı için yapılır",
      );
    }
    // Menajer kendi kulübünün maçı için iddiada bulunamaz (Halit kararı, 2026-12-18).
    if (fixture.homeClubId === clubId || fixture.awayClubId === clubId) {
      throw new HttpError(409, "own_match", "Kendi maçın için şike iddiasında bulunamazsın");
    }
    // Aynı menajerin eşzamanlı iki iddiası hakkı aşmasın.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${user.id}))`);
    const [existing] = await tx
      .select({ id: matchFixingClaims.id })
      .from(matchFixingClaims)
      .where(
        and(
          eq(matchFixingClaims.fixtureId, fixture.id),
          eq(matchFixingClaims.claimantUserId, user.id),
        ),
      );
    if (existing) {
      throw new HttpError(409, "already_claimed", "Bu maç için zaten şike iddiasında bulundun");
    }
    const season = await currentSeason(tx);
    const limit = await getSetting(tx, "matchFixing.claimsPerSeason");
    const [used] = await tx
      .select({ n: count() })
      .from(matchFixingClaims)
      .where(
        and(eq(matchFixingClaims.claimantUserId, user.id), eq(matchFixingClaims.season, season)),
      );
    if ((used?.n ?? 0) >= limit) {
      throw new HttpError(409, "claim_limit", `Bu sezonki ${limit} şike iddiası hakkın bitti`);
    }
    const [row] = await tx
      .insert(matchFixingClaims)
      .values({
        fixtureId: fixture.id,
        claimantUserId: user.id,
        claimantClubId: clubId,
        season,
        reason: body.reason,
        createdAt: now,
      })
      .returning();
    const [claim] = await toClaims(tx, [row!]);
    await sendBulletin(tx, {
      key: `matchFixing.claim.${row!.id}`,
      title: `Şike iddiası: ${claim!.match}`,
      body: `${claim!.claimantClubName} şike iddiasında bulundu: “${body.reason}”`,
      fixtureId: fixture.id,
      at: now,
    });
    await writeAudit(tx, {
      actor: user,
      action: "matchFixing.claim",
      target: fixture.id,
      after: { club: claim!.claimantClubName, reason: body.reason },
    });
    return claim!;
  });
}

/** Admin iddiayı karara bağlar; iddia eden kararı mesaj kutusunda görür. */
export async function decideMatchFixingClaim(
  db: Db,
  claimId: string,
  body: DecideMatchFixingClaimBody,
  actor: Actor,
  now: Date,
): Promise<MatchFixingClaim> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const [row] = await tx
      .select()
      .from(matchFixingClaims)
      .where(eq(matchFixingClaims.id, claimId));
    if (!row) throw notFound("Şike iddiası");
    await decidableFixture(tx, row.fixtureId, actor);
    const status = body.upheld ? "upheld" : "rejected";
    const [updated] = await tx
      .update(matchFixingClaims)
      .set({ status, decisionNote: body.note, deciderUserId: actor.id, decidedAt: now })
      .where(and(eq(matchFixingClaims.id, claimId), eq(matchFixingClaims.status, "open")))
      .returning();
    if (!updated) throw new HttpError(409, "claim_decided", "İddia zaten karara bağlanmış");
    const [claim] = await toClaims(tx, [updated]);
    await tx
      .insert(inboxMessages)
      .values({
        userId: row.claimantUserId,
        topic: "matchFixing",
        key: `matchFixing.claimDecision.${row.id}`,
        title: `Şike iddian: ${MATCH_FIXING_CLAIM_STATUS_LABELS[status]}`,
        body: `${claim!.match} (${claim!.round}. hafta) için şike iddian lig yönetimince ${
          body.upheld ? "yerinde" : "yersiz"
        } bulundu. Not: ${body.note}`,
        path: `/matches/${row.fixtureId}`,
        createdAt: now,
      })
      .onConflictDoNothing({ target: [inboxMessages.userId, inboxMessages.key] });
    if (body.announce) {
      // Haber: karar ve not; iddia edenin adı yazılmaz (Halit isteği, 2026-12-14).
      await tx.insert(news).values({
        kind: "matchFixing",
        title: `Şike iddiası ${body.upheld ? "yerinde bulundu" : "yersiz bulundu"}`,
        body: [
          `Lig yönetimi ${claim!.match} (${claim!.round}. hafta) maçı için yapılan şike iddiasını inceledi ve ${
            body.upheld ? "yerinde" : "yersiz"
          } buldu.`,
          `Lig yönetiminin notu: ${body.note}`,
        ].join("\n"),
        author: SYSTEM_NEWS_AUTHOR,
        source: "system",
        fixtureId: row.fixtureId,
        clubIds: [],
        playerIds: [],
        createdAt: now,
      });
    }
    await writeAudit(tx, {
      actor,
      action: "matchFixing.claimDecision",
      target: row.fixtureId,
      before: { status: row.status },
      after: { club: claim!.claimantClubName, status, note: body.note },
    });
    return claim!;
  });
}

/** Maçın bütün iddiaları (detaylı tarama için), en yenisi üstte. */
export async function fixtureClaims(db: Db, fixtureId: string): Promise<MatchFixingClaim[]> {
  const rows = await db
    .select()
    .from(matchFixingClaims)
    .where(eq(matchFixingClaims.fixtureId, fixtureId))
    .orderBy(desc(matchFixingClaims.createdAt));
  return toClaims(db, rows);
}

/** Şüpheli maçlar listesine eklenecek iddialı maçlar ve açık iddia sayıları. */
export async function claimedFixtures(
  db: Db,
): Promise<{ fixtureIds: string[]; openClaims: Map<string, number> }> {
  const rows = await db
    .select({ fixtureId: matchFixingClaims.fixtureId, status: matchFixingClaims.status })
    .from(matchFixingClaims);
  const openClaims = new Map<string, number>();
  for (const r of rows) {
    if (r.status === "open") openClaims.set(r.fixtureId, (openClaims.get(r.fixtureId) ?? 0) + 1);
  }
  return { fixtureIds: [...new Set(rows.map((r) => r.fixtureId))], openClaims };
}
