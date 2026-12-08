import {
  friendlyTimeProblem,
  type ClubFriendlies,
  type Friendly,
  type FriendlyErrorCode,
  type FriendlyRules,
  type FriendlyWager,
  type ProposeFriendlyBody,
} from "@kagz/shared";
import { and, desc, eq, gt, gte, inArray, max, or, sql } from "drizzle-orm";
import { activeClub } from "../db/active-clubs";
import type { Db } from "../db/client";
import { clubs, fixtures, friendlies, matches } from "../db/schema";
import { generateMatchSeed, hashSeed } from "../domain/commit-reveal";
import { forbidden, HttpError, notFound } from "../http/errors";
import { queueClubEmails } from "../mail/notifications";
import { getSetting } from "../settings/service";
import {
  acceptFriendlyWager,
  declineFriendlyWager,
  friendlyWagersOf,
  placeFriendlyWager,
  wagerRules,
} from "../social/friendly-wagers";
import { PRE_SEASON, realSeason } from "./competition";

/**
 * Dostluk maçı (Halit kararı, 2026-12-06; GAME_DESIGN › Dostluk maçı; shared `friendly.ts`).
 * Teklif kabul edilince maç fikstüre `competition = 'friendly'` olarak yazılır; maç günü işi onu
 * diğer maçlar gibi kilitler, oynatır ve yayınlar (`jobs/matchday.ts`), ama maç sonrası hiçbir şey
 * işlenmez. Diğer hesaplar dostluk maçını `official()` ile dışarıda bırakır.
 */

type FriendlyRow = typeof friendlies.$inferSelect;

const friendlyError = (code: FriendlyErrorCode, message: string) =>
  new HttpError(409, code, message);

/** Herkese açık listede oynanmış maçlar bu kadar gün görünür. */
const PUBLIC_PLAYED_DAYS = 7;
const LIST_LIMIT = 50;

export async function friendlyRules(db: Db): Promise<FriendlyRules> {
  return {
    minLeadMinutes: await getSetting(db, "friendly.minLeadMinutes"),
    maxLeadDays: await getSetting(db, "friendly.maxLeadDays"),
    clashHours: await getSetting(db, "friendly.clashHours"),
    ttlHours: await getSetting(db, "friendly.ttlHours"),
    maxOpen: await getSetting(db, "friendly.maxOpen"),
    wager: await wagerRules(db),
  };
}

const clubName = async (db: Db, clubId: string) =>
  (await db.select({ name: clubs.name }).from(clubs).where(eq(clubs.id, clubId)))[0]?.name ??
  "Bir kulüp";

/** Maç saati, ligin saat diliminde (mesaj metni için). */
async function kickoffText(db: Db, at: Date): Promise<string> {
  return new Intl.DateTimeFormat("tr-TR", {
    timeZone: await getSetting(db, "league.timezone"),
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  }).format(at);
}

/** Dostluk maçı oynayabilen kulüp: ligde (çöpte değil), menajerli, bot değil. */
async function friendlyClub(db: Db, clubId: string) {
  const [club] = await db
    .select({ id: clubs.id })
    .from(clubs)
    .where(
      and(
        eq(clubs.id, clubId),
        activeClub(),
        eq(clubs.isBot, false),
        sql`${clubs.ownerUserId} is not null`,
      ),
    );
  return club ?? null;
}

async function lockClubs(tx: Db, ids: readonly string[]) {
  const sorted = [...new Set(ids)].sort();
  for (const id of sorted) await tx.execute(sql`select id from clubs where id = ${id} for update`);
}

/** İki kulübün oynanmamış (resmi ya da dostluk) maçlarının saatleri. */
async function busyTimes(db: Db, clubIds: readonly string[]): Promise<Date[]> {
  const rows = await db
    .select({ at: fixtures.scheduledAt })
    .from(fixtures)
    .where(
      and(
        inArray(fixtures.status, ["scheduled", "locked", "live"]),
        or(inArray(fixtures.homeClubId, [...clubIds]), inArray(fixtures.awayClubId, [...clubIds])),
      ),
    );
  return rows.map((r) => r.at);
}

type FixtureInfo = {
  id: string;
  status: (typeof fixtures.$inferSelect)["status"];
  homeScore: number | null;
  awayScore: number | null;
};

function toFriendly(
  row: FriendlyRow,
  fixture: FixtureInfo | null,
  now: Date,
  wager?: FriendlyWager,
): Friendly {
  let status = row.status;
  if (status === "pending" && row.expiresAt.getTime() <= now.getTime()) status = "expired";
  // Maç silindiyse (sezon yeniden kuruldu) ya da iptal edildiyse teklif iptal sayılır.
  if (status === "accepted" && (!fixture || ["cancelled", "postponed"].includes(fixture.status))) {
    status = "cancelled";
  }
  // Skor yalnızca maç kesinleşince (canlı yayında sonuç gizli).
  const score =
    fixture && fixture.status === "played" && fixture.homeScore !== null
      ? { home: fixture.homeScore, away: fixture.awayScore ?? 0 }
      : null;
  return {
    id: row.id,
    proposerClubId: row.proposerClubId,
    receiverClubId: row.receiverClubId,
    scheduledAt: row.scheduledAt.toISOString(),
    status,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    fixture: fixture ? { id: fixture.id, status: fixture.status, score } : null,
    ...(wager ? { wager } : {}),
  };
}

async function withFixtures(db: Db, rows: FriendlyRow[], now: Date): Promise<Friendly[]> {
  const ids = rows.flatMap((r) => (r.fixtureId ? [r.fixtureId] : []));
  const infos = ids.length
    ? await db
        .select({
          id: fixtures.id,
          status: fixtures.status,
          homeScore: matches.homeScore,
          awayScore: matches.awayScore,
        })
        .from(fixtures)
        .leftJoin(matches, eq(matches.fixtureId, fixtures.id))
        .where(inArray(fixtures.id, ids))
    : [];
  const byId = new Map(infos.map((f) => [f.id, f]));
  const wagers = await friendlyWagersOf(
    db,
    rows.map((r) => r.id),
  );
  return rows.map((r) =>
    toFriendly(r, r.fixtureId ? (byId.get(r.fixtureId) ?? null) : null, now, wagers.get(r.id)),
  );
}

/** Herkese açık: kabul edilmiş yaklaşan, canlı ve son günlerde oynanan dostluk maçları. */
export async function publicFriendlies(db: Db, now: Date): Promise<Friendly[]> {
  const since = new Date(now.getTime() - PUBLIC_PLAYED_DAYS * 86_400_000);
  const rows = await db
    .select({ friendly: friendlies })
    .from(friendlies)
    .innerJoin(fixtures, eq(fixtures.id, friendlies.fixtureId))
    .where(
      and(
        eq(friendlies.status, "accepted"),
        or(
          inArray(fixtures.status, ["scheduled", "locked", "live"]),
          and(eq(fixtures.status, "played"), gte(fixtures.scheduledAt, since)),
        ),
      ),
    )
    .orderBy(desc(fixtures.scheduledAt))
    .limit(LIST_LIMIT);
  return withFixtures(
    db,
    rows.map((r) => r.friendly),
    now,
  );
}

/** Kulübün gelen ve giden teklifleri ile maçları (yeniden eskiye). */
export async function clubFriendlies(db: Db, clubId: string, now: Date): Promise<ClubFriendlies> {
  const rows = await db
    .select()
    .from(friendlies)
    .where(or(eq(friendlies.proposerClubId, clubId), eq(friendlies.receiverClubId, clubId)))
    .orderBy(desc(friendlies.createdAt), desc(friendlies.id))
    .limit(LIST_LIMIT);
  return { friendlies: await withFixtures(db, rows, now), rules: await friendlyRules(db) };
}

async function openCount(db: Db, clubId: string, now: Date): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(friendlies)
    .where(
      and(
        eq(friendlies.proposerClubId, clubId),
        eq(friendlies.status, "pending"),
        gt(friendlies.expiresAt, now),
      ),
    );
  return row?.n ?? 0;
}

function assertTime(at: Date, now: Date, busy: Date[], rules: FriendlyRules) {
  const problem = friendlyTimeProblem(at, now, busy, rules);
  if (problem === "too_soon") {
    throw friendlyError("too_soon", `Maç en erken ${rules.minLeadMinutes} dakika sonraya konur`);
  }
  if (problem === "too_late") {
    throw friendlyError("too_late", `Maç en geç ${rules.maxLeadDays} gün sonraya konur`);
  }
  if (problem === "clash") {
    throw friendlyError(
      "clash",
      `Bu saat iki kulüpten birinin başka bir maçına ${rules.clashHours} saatten yakın`,
    );
  }
}

/** Teklif gönder (shared `proposeFriendly`). */
export async function proposeFriendly(
  db: Db,
  input: { clubId: string; body: ProposeFriendlyBody; now: Date },
): Promise<Friendly> {
  const { clubId, body, now } = input;
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const opponentId = body.opponentClubId;
    await lockClubs(tx, [clubId, opponentId]);
    const proposer = await friendlyClub(tx, clubId);
    const receiver = opponentId === clubId ? null : await friendlyClub(tx, opponentId);
    if (!proposer || !receiver) {
      throw friendlyError("invalid_opponent", "Bu kulüple dostluk maçı yapılamaz");
    }
    const rules = await friendlyRules(tx);
    if ((await openCount(tx, clubId, now)) >= rules.maxOpen) {
      throw friendlyError("too_many_open", "Açık teklif sınırına ulaştın");
    }
    const at = new Date(body.scheduledAt);
    assertTime(at, now, await busyTimes(tx, [clubId, opponentId]), rules);
    // Teklif, süresi dolunca ya da maç saatine kabul edilemeyecek kadar az kalınca düşer.
    const expiresAt = new Date(
      Math.min(
        now.getTime() + rules.ttlHours * 3_600_000,
        at.getTime() - rules.minLeadMinutes * 60_000,
      ),
    );
    const [row] = await tx
      .insert(friendlies)
      .values({ proposerClubId: clubId, receiverClubId: opponentId, scheduledAt: at, expiresAt })
      .returning();
    // Bahisli teklif (GAME_DESIGN › Bahisli dostluk maçı): gönderenin jetonu şimdi düşer.
    if (body.wager !== undefined) {
      await placeFriendlyWager(tx, {
        friendlyId: row!.id,
        amount: body.wager,
        proposerClubId: clubId,
        receiverClubId: opponentId,
        scheduledAt: at,
        now,
      });
    }
    const wagerText =
      body.wager !== undefined
        ? ` Bahisli: iki taraf ${body.wager.toLocaleString("tr-TR")}'er jeton koyar, kazanan hepsini alır.`
        : "";
    await queueClubEmails(tx, [
      {
        clubId: opponentId,
        topic: "friendly",
        key: `friendly:${row!.id}:proposed`,
        title: `${await clubName(tx, clubId)} ${body.wager !== undefined ? "bahisli " : ""}dostluk maçı teklif etti`,
        body: `Maç saati: ${await kickoffText(tx, at)}. Teklif ${await kickoffText(tx, expiresAt)}'e kadar geçerli.${wagerText}`,
        path: "/friendlies",
      },
    ]);
    return toFriendly(
      row!,
      null,
      now,
      body.wager !== undefined
        ? { amount: body.wager, status: "held", winnerClubId: null }
        : undefined,
    );
  });
}

async function loadFriendly(tx: Db, friendlyId: string): Promise<FriendlyRow> {
  await tx.execute(sql`select id from friendlies where id = ${friendlyId} for update`);
  const [row] = await tx.select().from(friendlies).where(eq(friendlies.id, friendlyId));
  if (!row) throw notFound("Teklif bulunamadı");
  return row;
}

function assertPending(row: FriendlyRow, now: Date) {
  if (row.status !== "pending" || row.expiresAt.getTime() <= now.getTime()) {
    throw friendlyError("not_pending", "Bu teklif artık beklemede değil");
  }
}

/** Gelen teklifi kabul et: maç takvime girer (shared `acceptFriendly`). */
export async function acceptFriendly(
  db: Db,
  input: { clubId: string; friendlyId: string; now: Date },
): Promise<Friendly> {
  const { clubId, friendlyId, now } = input;
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const row = await loadFriendly(tx, friendlyId);
    if (row.receiverClubId !== clubId) throw forbidden("Teklifi yalnızca karşı taraf kabul eder");
    await lockClubs(tx, [row.proposerClubId, row.receiverClubId]);
    assertPending(row, now);
    const proposer = await friendlyClub(tx, row.proposerClubId);
    const receiver = await friendlyClub(tx, row.receiverClubId);
    if (!proposer || !receiver) {
      throw friendlyError("invalid_opponent", "Bu kulüple dostluk maçı yapılamaz");
    }
    const rules = await friendlyRules(tx);
    assertTime(
      row.scheduledAt,
      now,
      await busyTimes(tx, [row.proposerClubId, row.receiverClubId]),
      rules,
    );
    // Sezon başlamadıysa (ör. lig sıfırlandıktan sonra) maç sezon öncesine (`PRE_SEASON`) yazılır.
    const [current] = await tx
      .select({ season: max(fixtures.season) })
      .from(fixtures)
      .where(realSeason());
    const season = current?.season ?? PRE_SEASON;
    // Dostluk maçlarının `round`'u sezondaki sıra numarasıdır (fikstürün tekillik kuralı için).
    const [last] = await tx
      .select({ round: max(fixtures.round) })
      .from(fixtures)
      .where(and(eq(fixtures.season, season), eq(fixtures.competition, "friendly")));
    const seed = generateMatchSeed();
    const [fixture] = await tx
      .insert(fixtures)
      .values({
        season,
        round: (last?.round ?? 0) + 1,
        competition: "friendly",
        homeClubId: row.proposerClubId,
        awayClubId: row.receiverClubId,
        scheduledAt: row.scheduledAt,
        seed,
        seedHash: hashSeed(seed),
      })
      .returning({ id: fixtures.id, status: fixtures.status });
    // Bahisli teklif: karşı tarafın jetonu kabulde düşer (yetmezse kabul edilemez).
    await acceptFriendlyWager(tx, { friendlyId: row.id, receiverClubId: row.receiverClubId, now });
    const [updated] = await tx
      .update(friendlies)
      .set({ status: "accepted", respondedAt: now, fixtureId: fixture!.id })
      .where(eq(friendlies.id, row.id))
      .returning();
    await queueClubEmails(tx, [
      {
        clubId: row.proposerClubId,
        topic: "friendly",
        key: `friendly:${row.id}:accepted`,
        title: `${await clubName(tx, row.receiverClubId)} dostluk maçını kabul etti`,
        body: `Maç saati: ${await kickoffText(tx, row.scheduledAt)}. Taktiğini maçtan önce kaydetmeyi unutma.`,
        path: `/matches/${fixture!.id}`,
      },
    ]);
    return toFriendly(
      updated!,
      { id: fixture!.id, status: fixture!.status, homeScore: null, awayScore: null },
      now,
      (await friendlyWagersOf(tx, [row.id])).get(row.id),
    );
  });
}

/** Gelen teklifi reddet ya da gönderdiğin teklifi geri çek. */
export async function closeFriendly(
  db: Db,
  input: { clubId: string; friendlyId: string; action: "reject" | "withdraw"; now: Date },
): Promise<Friendly> {
  const { clubId, friendlyId, action, now } = input;
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const row = await loadFriendly(tx, friendlyId);
    const party = action === "reject" ? row.receiverClubId : row.proposerClubId;
    if (party !== clubId) {
      throw forbidden(
        action === "reject"
          ? "Teklifi yalnızca karşı taraf reddeder"
          : "Teklifi yalnızca gönderen geri çeker",
      );
    }
    assertPending(row, now);
    const [updated] = await tx
      .update(friendlies)
      .set({ status: action === "reject" ? "rejected" : "withdrawn", respondedAt: now })
      .where(eq(friendlies.id, row.id))
      .returning();
    // Bahisli teklif: gönderen jetonunu hemen geri alır.
    await declineFriendlyWager(tx, row.id, now);
    const actor = await clubName(tx, clubId);
    await queueClubEmails(tx, [
      action === "reject"
        ? {
            clubId: row.proposerClubId,
            topic: "friendly",
            key: `friendly:${row.id}:rejected`,
            title: `${actor} dostluk maçını reddetti`,
            body: "Teklifin reddedildi.",
            path: "/friendlies",
          }
        : {
            clubId: row.receiverClubId,
            topic: "friendly",
            key: `friendly:${row.id}:withdrawn`,
            title: `${actor} dostluk maçı teklifini geri çekti`,
            body: "Sana gelen dostluk maçı teklifi artık geçerli değil.",
            path: "/friendlies",
          },
    ]);
    return toFriendly(updated!, null, now, (await friendlyWagersOf(tx, [row.id])).get(row.id));
  });
}
