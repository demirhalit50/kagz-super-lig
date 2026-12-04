import type { ClubCoach, CoachPublic, FIRE_COACH_ERROR_CODES, User } from "@kagz/shared";
import { and, asc, eq, isNotNull, isNull, lt, lte, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { clubs, coaches } from "../db/schema";
import { contractSeasonsLeft, releaseCompensation } from "../domain/pricing";
import { HttpError } from "../http/errors";
import { getSetting } from "../settings/service";
import { seasonState } from "./contracts";
import { addTransaction, auctionFinance } from "./finance";

export type CoachRow = typeof coaches.$inferSelect;

export const coachName = (c: Pick<CoachRow, "firstName" | "lastName">) =>
  `${c.firstName} ${c.lastName}`;

/** Herkese açık antrenör bilgisi: ad, yaş, özellikler (maaş ve sözleşme yok). */
export const toCoachPublic = (c: CoachRow): CoachPublic => ({
  id: c.id,
  clubId: c.clubId,
  firstName: c.firstName,
  lastName: c.lastName,
  age: c.age,
  attributes: c.attributes,
});

/** Bütün kulüplerin antrenörleri (GAME_DESIGN: ad, yaş ve özellikler herkese açık). */
export async function listCoaches(db: Db): Promise<CoachPublic[]> {
  const rows = await db
    .select()
    .from(coaches)
    .where(isNotNull(coaches.clubId))
    .orderBy(asc(coaches.lastName), asc(coaches.firstName), asc(coaches.id));
  return rows.map(toCoachPublic);
}

/** Kovma tazminatı (€): kalan sözleşme bedelinin `coach.fireCompensationRate` kadarı. */
async function fireCostOf(db: Db, coach: CoachRow): Promise<{ left: number; cost: number }> {
  const state = await seasonState(db);
  const left = Math.max(
    1,
    contractSeasonsLeft(coach.contractUntilSeason, state.season, state.ended),
  );
  const rate = await getSetting(db, "coach.fireCompensationRate");
  return { left, cost: releaseCompensation(coach.salary, left, rate) };
}

/** Kulübün antrenörü ve sözleşmesi (yalnızca sahibine gösterilir; denetim rotada). */
export async function clubCoach(db: Db, clubId: string): Promise<ClubCoach> {
  const [coach] = await db.select().from(coaches).where(eq(coaches.clubId, clubId));
  if (!coach) return { clubId, coach: null, contract: null };
  if (coach.contractUntilSeason === null) {
    return { clubId, coach: toCoachPublic(coach), contract: null };
  }
  const { left, cost } = await fireCostOf(db, coach);
  return {
    clubId,
    coach: toCoachPublic(coach),
    contract: {
      salary: coach.salary,
      untilSeason: coach.contractUntilSeason,
      seasonsLeft: left,
      fireCost: cost,
    },
  };
}

/**
 * Antrenörü kulüpten ayırır: tazminat `releaseCompensation` hareketi olarak yazılır, antrenör
 * serbest kalır (başka kulüplerin aday listesine çıkabilir; ayrıldığı kulübünkine çıkmaz). Çağıran
 * transaction içinde olmalıdır.
 */
export async function releaseCoach(
  tx: Db,
  coach: CoachRow,
  detail: { cost: number; season: number; now: Date },
): Promise<void> {
  if (coach.clubId && detail.cost > 0) {
    await addTransaction(tx, {
      clubId: coach.clubId,
      amount: -detail.cost,
      kind: "releaseCompensation",
      description: `Antrenör tazminatı: ${coachName(coach)}`,
      season: detail.season,
      reference: coach.id,
      at: detail.now,
    });
  }
  await tx.update(coaches).set(freeAgent(coach, detail.season)).where(eq(coaches.id, coach.id));
}

/** Serbest antrenör alanları: kulüpsüz, maaşsız, sözleşmesiz; ne zaman ve nereden ayrıldığı. */
const freeAgent = (coach: CoachRow, season: number) => ({
  clubId: null,
  salary: 0,
  contractUntilSeason: null,
  freeSinceSeason: season,
  lastClubId: coach.clubId,
});

const fireError = (code: (typeof FIRE_COACH_ERROR_CODES)[number], message: string) =>
  new HttpError(409, code, message);

/**
 * Antrenörü kovar (GAME_DESIGN › Antrenör: erken kovmak kalan maaşın yarısına mal olur). Tazminat
 * kullanılabilir bütçeden (bütçe − açık artırma blokesi) karşılanamıyorsa kovulamaz.
 */
export async function fireCoach(
  db: Db,
  firing: { clubId: string; actor: Pick<User, "id" | "email">; now: Date },
): Promise<ClubCoach> {
  const { clubId, actor, now } = firing;
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx.execute(sql`select id from clubs where id = ${clubId} for update`);
    const [coach] = await tx.select().from(coaches).where(eq(coaches.clubId, clubId));
    if (!coach) throw fireError("no_coach", "Kulübünün antrenörü yok");
    const { left, cost } = await fireCostOf(tx, coach);
    const finance = await auctionFinance(tx, clubId);
    if (cost > finance.available) {
      throw fireError("insufficient_funds", "Kullanılabilir bütçe tazminata yetmiyor");
    }
    const { season } = await seasonState(tx);
    await releaseCoach(tx, coach, { cost, season, now });
    await writeAudit(tx, {
      actor,
      action: "coach.fire",
      target: coach.id,
      before: {
        clubId,
        coach: coachName(coach),
        salary: coach.salary,
        contractUntilSeason: coach.contractUntilSeason,
        seasonsLeft: left,
      },
      after: { compensation: cost },
    });
    return clubCoach(tx, clubId);
  });
}

/**
 * Sezon sonu: sözleşmesi biten antrenör kulübünden ayrılır ve serbest kalır (başka kulüplerin aday
 * listesine çıkabilir). Tazminat ödenmez.
 */
export async function expireCoachContracts(tx: Db, season: number): Promise<string[]> {
  const rows = await tx
    .select({ coach: coaches, club: clubs.name })
    .from(coaches)
    .innerJoin(clubs, eq(clubs.id, coaches.clubId))
    .where(lte(coaches.contractUntilSeason, season))
    .orderBy(asc(coaches.id));
  for (const { coach } of rows) {
    await tx.update(coaches).set(freeAgent(coach, season)).where(eq(coaches.id, coach.id));
  }
  return rows.map(({ coach, club }) => `${coachName(coach)} (${club})`);
}

/**
 * Sezon sonu: bütün bir sezon boyunca kimsenin imzalamadığı serbest antrenör ligden ayrılır (kaydı
 * silinir; listede bekliyorsa listeden de çıkar). Bu sezon serbest kalan bir sezon daha bekler.
 */
export async function retireFreeCoaches(tx: Db, season: number): Promise<string[]> {
  const gone = await tx
    .delete(coaches)
    .where(
      and(
        isNull(coaches.clubId),
        isNotNull(coaches.freeSinceSeason),
        lt(coaches.freeSinceSeason, season),
      ),
    )
    .returning({ firstName: coaches.firstName, lastName: coaches.lastName });
  return gone.map(coachName).sort((a, b) => a.localeCompare(b, "tr"));
}
