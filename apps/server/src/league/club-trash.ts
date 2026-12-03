import type { Division, User } from "@kagz/shared";
import { and, count, desc, eq, gt, inArray, isNotNull, isNull, max, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import { activeClub } from "../db/active-clubs";
import type { Db } from "../db/client";
import {
  budgetTransactions,
  clubs,
  cupRounds,
  cupTies,
  fixtures,
  invites,
  players,
  seasonDivisions,
  seasons,
} from "../db/schema";
import { CLUBS_LOCK, clubNameTaken } from "../domain/clubs";
import { HttpError, notFound } from "../http/errors";
import { getSetting } from "../settings/service";
import { ensureContracts, rescheduleWinterWindow } from "./auction";
import { scheduleCup } from "./cup";
import { divisionMapOf } from "./divisions";
import { ensureOpeningBudgets, payLeagueShare } from "./finance";
import { ensureSquads } from "./season-end";
import { SEASON_LOCK, insertLeagueFixtures, planDraw, seasonClubIds } from "./service";
import { seedYouthSquads } from "./youth";

/**
 * Takım silme ve çöp kutusu (GAME_DESIGN › Takım silme ve çöp kutusu; sözleşme shared
 * `admin.ts` › `AdminDeleteClubBodySchema`). Silme yumuşaktır: kulüp satırı, kadro, tesisler ve
 * bütçe korunur, `clubs.deleted_at` dolar; kulüp listelerde, sezonda ve lig işlerinde yer almaz
 * (`db/active-clubs.ts`). Geçmiş maçları ve tabloları olduğu gibi kalır.
 *
 * Sezon: yalnızca sezon başlamadan. Sezon kurulmuş ama hiçbir maçı kilitlenmemişse (kilitlenen
 * maçın girdi özeti yayımlanmıştır) silme ve geri almadan sonra o sezonun lig maçları ve kupası
 * kalan takımlarla yeniden çekilir. Sezon kapandıysa (sezon sonu işi çalıştıysa) yeni sezon henüz
 * başlatılmamıştır: silme serbesttir, yeniden çekilecek fikstür yoktur.
 */

type Actor = Pick<User, "id" | "email"> | null;

/**
 * Sezon başladıysa 409 `season_started`. Dönüş: kurulmuş ama başlamamış sezon (fikstürü yeniden
 * çekilecek) ya da null. Sezonun maçları işlem boyunca kilitlenir: maç günü işi araya giremez.
 */
async function openSeason(tx: Db): Promise<number | null> {
  const [last] = await tx.select({ season: max(fixtures.season) }).from(fixtures);
  const season = last?.season ?? null;
  if (season === null) return null;
  const [row] = await tx
    .select({ endedAt: seasons.endedAt })
    .from(seasons)
    .where(eq(seasons.season, season));
  if (row?.endedAt) return null;
  await tx.execute(sql`select id from fixtures where season = ${season} for update`);
  const [begun] = await tx
    .select({ id: fixtures.id })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), inArray(fixtures.status, ["locked", "live", "played"])))
    .limit(1);
  if (begun) {
    throw new HttpError(409, "season_started", "Sezon başladı; takım silinmez ve geri alınmaz");
  }
  return season;
}

/** Lig saat dilimindeki tarih (YYYY-MM-DD). */
function dayIn(timezone: string, at: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

/**
 * Başlamamış sezonun fikstürünü verilen kulüplerle yeniden çeker: lig maçları ve kupa silinir,
 * aynı başlangıç gününden doğrulanabilir yeni kura yapılır (tohum kulüp listesinden türer), kupanın
 * takvimi ve ilk turu yeniden kurulur, henüz açılmamış kış transfer dönemi devre arasına kayar.
 * Dönüş: yeni lig maçı sayısı.
 */
async function redrawSeason(
  tx: Db,
  season: number,
  clubIds: readonly string[],
  divisions: Map<string, Division> | null,
  now: Date,
): Promise<number> {
  const [row] = await tx
    .select({ startsOn: seasons.startsOn })
    .from(seasons)
    .where(eq(seasons.season, season));
  const [first] = await tx
    .select({ at: sql<Date>`min(${fixtures.scheduledAt})` })
    .from(fixtures)
    .where(eq(fixtures.season, season));
  // Kura satırı olmayan eski sezonda başlangıç günü ilk maçın günüdür (aynı maç günlerini verir).
  const startsOn =
    row?.startsOn ??
    dayIn(await getSetting(tx, "league.timezone"), first?.at ? new Date(first.at) : now);

  await tx.delete(cupTies).where(eq(cupTies.season, season));
  await tx.delete(cupRounds).where(eq(cupRounds.season, season));
  await tx.delete(fixtures).where(eq(fixtures.season, season));

  const plan = await planDraw(
    tx,
    season,
    clubIds,
    divisions ? (id) => divisions.get(id) ?? "first" : null,
    startsOn,
  );
  await tx
    .insert(seasons)
    .values({ season, startsOn, drawSeed: plan.seed })
    .onConflictDoUpdate({ target: seasons.season, set: { drawSeed: plan.seed } });
  await insertLeagueFixtures(tx, season, plan.pairings, plan.dates);
  await scheduleCup(tx, season, clubIds, plan.dates, now);
  await rescheduleWinterWindow(tx, season, plan.dates);
  return plan.pairings.length;
}

async function lockClubs(tx: Db, clubId: string): Promise<void> {
  // Sezon başlatma, kulüp kurma ve çöp kutusu işlemleri sıraya girer.
  await tx.execute(sql`select pg_advisory_xact_lock(${SEASON_LOCK})`);
  await tx.execute(sql`select pg_advisory_xact_lock(${CLUBS_LOCK})`);
  await tx.execute(sql`select id from clubs where id = ${clubId} for update`);
}

/** Kulübün oyuncu sayısı (A takım ve PAF). */
async function playerCount(tx: Db, clubId: string): Promise<number> {
  const [row] = await tx.select({ n: count() }).from(players).where(eq(players.clubId, clubId));
  return row?.n ?? 0;
}

export interface TrashResult {
  clubId: string;
  deletedAt: Date;
  reason: string;
  playerCount: number;
}

/**
 * Bot takımı çöp kutusuna taşır. Hatalar: 404 `not_found` (yok ya da zaten çöpte), 409
 * `club_not_bot` (sahibi var ya da bot değil), 409 `club_reserved` (bekleyen bir davet bu kulübü
 * veriyor), 409 `season_started`. İşlem kaydı `club.delete`.
 */
export async function trashClub(
  db: Db,
  clubId: string,
  reason: string,
  actor: Actor,
  now: Date,
): Promise<TrashResult> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await lockClubs(tx, clubId);
    const [club] = await tx
      .select({
        id: clubs.id,
        name: clubs.name,
        ownerUserId: clubs.ownerUserId,
        isBot: clubs.isBot,
        deletedAt: clubs.deletedAt,
      })
      .from(clubs)
      .where(eq(clubs.id, clubId));
    if (!club || club.deletedAt) throw notFound("Kulüp");
    if (club.ownerUserId || !club.isBot) {
      throw new HttpError(409, "club_not_bot", "Yalnızca sahibi olmayan bot takım silinir");
    }
    const [reserved] = await tx
      .select({ id: invites.id })
      .from(invites)
      .where(and(eq(invites.clubId, club.id), isNull(invites.usedAt), gt(invites.expiresAt, now)))
      .limit(1);
    if (reserved) {
      throw new HttpError(409, "club_reserved", "Bu kulüp için bekleyen bir davet var");
    }
    const season = await openSeason(tx);

    await tx
      .update(clubs)
      .set({ deletedAt: now, deletedReason: reason })
      .where(eq(clubs.id, club.id));

    let redrawn: number | null = null;
    if (season !== null) {
      const participants = await seasonClubIds(tx, season);
      if (participants.includes(club.id)) {
        const divisions = await divisionMapOf(tx, season);
        if (divisions) {
          divisions.delete(club.id);
          await tx
            .delete(seasonDivisions)
            .where(and(eq(seasonDivisions.season, season), eq(seasonDivisions.clubId, club.id)));
        }
        const rest = participants.filter((id) => id !== club.id);
        redrawn = await redrawSeason(tx, season, rest, divisions, now);
      }
    }

    await writeAudit(tx, {
      actor,
      action: "club.delete",
      target: club.id,
      after: {
        club: club.name,
        reason,
        ...(redrawn === null ? {} : { season, fixtures: redrawn }),
      },
    });
    return { clubId: club.id, deletedAt: now, reason, playerCount: await playerCount(tx, club.id) };
  });
}

/**
 * Çöp kutusundaki takımı lige geri alır. Hatalar: 404 `not_found` (çöpte değil), 409
 * `season_started`, 409 `club_name_taken` (ad ya da kısaltma artık başka kulüpte), 409
 * `league_full` (`league.maxClubs`). Kurulmuş ama başlamamış sezona katılır (iki ligde 1. Lig'e):
 * fikstür yeniden çekilir, eksik sözleşmeleri, kadrosu, PAF'ı, açılış bütçesi ve o sezonun lig
 * ortak geliri tamamlanır. İşlem kaydı `club.restore`.
 */
export async function restoreClub(
  db: Db,
  clubId: string,
  reason: string,
  actor: Actor,
  now: Date,
): Promise<void> {
  await db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await lockClubs(tx, clubId);
    const [club] = await tx
      .select({
        id: clubs.id,
        name: clubs.name,
        shortName: clubs.shortName,
        deletedAt: clubs.deletedAt,
      })
      .from(clubs)
      .where(eq(clubs.id, clubId));
    if (!club?.deletedAt) {
      throw new HttpError(404, "not_found", "Çöp kutusunda böyle bir takım yok");
    }
    const season = await openSeason(tx);
    const active = await tx
      .select({ id: clubs.id, name: clubs.name, shortName: clubs.shortName })
      .from(clubs)
      .where(activeClub());
    if (clubNameTaken(active, { name: club.name, shortName: club.shortName })) {
      throw new HttpError(409, "club_name_taken", "Bu ad ya da kısaltma artık başka bir kulüpte");
    }
    const maxClubs = await getSetting(tx, "league.maxClubs");
    if (active.length >= maxClubs) {
      throw new HttpError(409, "league_full", `Ligde en fazla ${maxClubs} kulüp olabilir`);
    }

    await tx
      .update(clubs)
      .set({ deletedAt: null, deletedReason: null })
      .where(eq(clubs.id, club.id));

    let redrawn: number | null = null;
    const participants = season === null ? [] : await seasonClubIds(tx, season);
    if (season !== null && participants.length > 0) {
      const divisions = await divisionMapOf(tx, season);
      if (divisions) {
        divisions.set(club.id, "first");
        await tx.insert(seasonDivisions).values({ season, clubId: club.id, division: "first" });
      }
      redrawn = await redrawSeason(tx, season, [...participants, club.id], divisions, now);
      // Sezon başında herkese yapılanlar bu kulübe de yapılır (hepsi yalnızca eksik olanı tamamlar).
      await ensureSquads(tx, season);
      await seedYouthSquads(tx, season);
      await ensureContracts(tx, season);
      await ensureOpeningBudgets(tx, season, now);
      const [paid] = await tx
        .select({ id: budgetTransactions.id })
        .from(budgetTransactions)
        .where(
          and(
            eq(budgetTransactions.clubId, club.id),
            eq(budgetTransactions.kind, "leagueShare"),
            eq(budgetTransactions.reference, `season:${season}`),
          ),
        )
        .limit(1);
      if (!paid) {
        const firstFactor = await getSetting(tx, "league.firstDivisionIncomeFactor");
        await payLeagueShare(tx, season, [club.id], now, () => (divisions ? firstFactor : 1));
      }
    }

    await writeAudit(tx, {
      actor,
      action: "club.restore",
      target: club.id,
      after: {
        club: club.name,
        reason,
        ...(redrawn === null ? {} : { season, fixtures: redrawn }),
      },
    });
  });
}

/** Çöp kutusundaki kulüpler, en yeni silinen önce. */
export async function trashedClubIds(
  db: Db,
): Promise<{ clubId: string; deletedAt: Date; reason: string; playerCount: number }[]> {
  const rows = await db
    .select({ id: clubs.id, deletedAt: clubs.deletedAt, reason: clubs.deletedReason })
    .from(clubs)
    .where(isNotNull(clubs.deletedAt))
    .orderBy(desc(clubs.deletedAt), desc(clubs.id));
  if (rows.length === 0) return [];
  const counts = new Map(
    (
      await db
        .select({ clubId: players.clubId, n: count() })
        .from(players)
        .where(
          inArray(
            players.clubId,
            rows.map((r) => r.id),
          ),
        )
        .groupBy(players.clubId)
    ).map((r) => [r.clubId, r.n]),
  );
  return rows.map((r) => ({
    clubId: r.id,
    deletedAt: r.deletedAt!,
    reason: r.reason ?? "",
    playerCount: counts.get(r.id) ?? 0,
  }));
}
