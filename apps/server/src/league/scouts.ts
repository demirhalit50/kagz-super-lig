import {
  YOUTH_MAX_AGE,
  YOUTH_SQUAD_MAX,
  type ClubScout,
  type ScoutOutlook,
  type ScoutPublic,
  type FIRE_SCOUT_ERROR_CODES,
  type User,
} from "@kagz/shared";
import { and, asc, eq, isNotNull, isNull, lt, lte, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { clubs, facilities, players, scouts } from "../db/schema";
import { intakePlan, intakeQuality, weeklyProspectCount } from "../domain/youth";
import { contractSeasonsLeft, releaseCompensation } from "../domain/pricing";
import { HttpError } from "../http/errors";
import { getSetting } from "../settings/service";
import { seasonState } from "./contracts";
import { addTransaction, auctionFinance } from "./finance";

export type ScoutRow = typeof scouts.$inferSelect;

export const scoutName = (c: Pick<ScoutRow, "firstName" | "lastName">) =>
  `${c.firstName} ${c.lastName}`;
const nameOf = scoutName;

/** Herkese açık avcı bilgisi: ad, yaş, yetenek (maaş ve sözleşme yok). */
export const toScoutPublic = (c: ScoutRow): ScoutPublic => ({
  id: c.id,
  clubId: c.clubId,
  firstName: c.firstName,
  lastName: c.lastName,
  age: c.age,
  ability: c.ability,
});

/** Bütün kulüplerin avcıları (ad, yaş ve yetenek herkese açık). */
export async function listScouts(db: Db): Promise<ScoutPublic[]> {
  const rows = await db
    .select()
    .from(scouts)
    .where(isNotNull(scouts.clubId))
    .orderBy(asc(scouts.lastName), asc(scouts.firstName), asc(scouts.id));
  return rows.map(toScoutPublic);
}

/** Kovma tazminatı (€): kalan sözleşme bedelinin `scout.fireCompensationRate` kadarı. */
async function fireCostOf(db: Db, scout: ScoutRow): Promise<{ left: number; cost: number }> {
  const state = await seasonState(db);
  const left = Math.max(
    1,
    contractSeasonsLeft(scout.contractUntilSeason, state.season, state.ended),
  );
  const rate = await getSetting(db, "scout.fireCompensationRate");
  return { left, cost: releaseCompensation(scout.salary, left, rate) };
}

/** Kulübe sıradaki sezon başında gelecek gençlerin beklenen kalitesi ve sayısı. */
export async function outlookOf(
  db: Db,
  clubId: string,
  ability: number | null,
): Promise<ScoutOutlook> {
  const [academy] = await db
    .select({ level: facilities.level })
    .from(facilities)
    .where(and(eq(facilities.clubId, clubId), eq(facilities.type, "academy")));
  const counts = await getSetting(db, "youth.intakeCount");
  const level = Math.min(counts.length, Math.max(1, academy?.level ?? 1));
  const intakeCount = counts[level - 1] ?? 0;
  const fill = await getSetting(db, "youth.fill");
  // Dolgu tahmini bugünkü kadroya göredir: sezon sonunda 21'i geçecekler gitmiş sayılır.
  const staying = await db
    .select({ filler: players.youthFiller })
    .from(players)
    .where(
      and(eq(players.clubId, clubId), eq(players.squad, "paf"), lt(players.age, YOUTH_MAX_AGE)),
    );
  const fillers = staying.filter((p) => p.filler).length;
  const plan = intakePlan({
    real: staying.length - fillers,
    fillers,
    scoutCount: intakeCount,
    fillSize: fill.size,
    max: YOUTH_SQUAD_MAX,
  });
  return {
    ...intakeQuality(ability, await getSetting(db, "youth.intakeQuality")),
    intakeCount,
    fillCount: plan.filled,
    fillAveragePotential: fill.averagePotential,
    weeklyCount: weeklyProspectCount(ability, await getSetting(db, "youth.weeklyCount")),
    weeklyAveragePotential: intakeQuality(ability, await getSetting(db, "youth.weeklyQuality"))
      .averagePotential,
  };
}

/**
 * Kulübün avcısı, sözleşmesi ve gelecek gençlerin beklenen kalitesi (yalnızca sahibine gösterilir;
 * denetim rotada). Avcısı olmayan kulübe gençler en zayıf seviyede gelir.
 */
export async function clubScout(db: Db, clubId: string): Promise<ClubScout> {
  const [scout] = await db.select().from(scouts).where(eq(scouts.clubId, clubId));
  const outlook = await outlookOf(db, clubId, scout?.ability ?? null);
  if (!scout) return { clubId, scout: null, contract: null, outlook };
  if (scout.contractUntilSeason === null) {
    return { clubId, scout: toScoutPublic(scout), contract: null, outlook };
  }
  const { left, cost } = await fireCostOf(db, scout);
  return {
    clubId,
    scout: toScoutPublic(scout),
    contract: {
      salary: scout.salary,
      untilSeason: scout.contractUntilSeason,
      seasonsLeft: left,
      fireCost: cost,
    },
    outlook,
  };
}

/** Serbest avcı alanları: kulüpsüz, maaşsız, sözleşmesiz; ne zaman ve nereden ayrıldığı. */
const freeAgent = (scout: ScoutRow, season: number) => ({
  clubId: null,
  salary: 0,
  contractUntilSeason: null,
  freeSinceSeason: season,
  lastClubId: scout.clubId,
});

/**
 * Avcıyı kulüpten ayırır: tazminat `releaseCompensation` hareketi olarak yazılır, avcı serbest
 * kalır (başka kulüplerin aday listesine çıkabilir). Çağıran transaction içinde olmalıdır.
 */
export async function dismissScout(
  tx: Db,
  scout: ScoutRow,
  detail: { cost: number; season: number; now: Date },
): Promise<void> {
  if (scout.clubId && detail.cost > 0) {
    await addTransaction(tx, {
      clubId: scout.clubId,
      amount: -detail.cost,
      kind: "releaseCompensation",
      description: `Yetenek avcısı tazminatı: ${nameOf(scout)}`,
      season: detail.season,
      reference: scout.id,
      at: detail.now,
    });
  }
  await tx.update(scouts).set(freeAgent(scout, detail.season)).where(eq(scouts.id, scout.id));
}

const fireError = (code: (typeof FIRE_SCOUT_ERROR_CODES)[number], message: string) =>
  new HttpError(409, code, message);

/**
 * Avcıyı gönderir (GAME_DESIGN › Genç yetenek avcısı: erken göndermek kalan maaşın yarısına mal olur). Tazminat
 * kullanılabilir bütçeden (bütçe − açık artırma blokesi) karşılanamıyorsa kovulamaz.
 */
export async function fireScout(
  db: Db,
  firing: { clubId: string; actor: Pick<User, "id" | "email">; now: Date },
): Promise<ClubScout> {
  const { clubId, actor, now } = firing;
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx.execute(sql`select id from clubs where id = ${clubId} for update`);
    const [scout] = await tx.select().from(scouts).where(eq(scouts.clubId, clubId));
    if (!scout) throw fireError("no_scout", "Kulübünün yetenek avcısı yok");
    const { left, cost } = await fireCostOf(tx, scout);
    const finance = await auctionFinance(tx, clubId);
    if (cost > finance.available) {
      throw fireError("insufficient_funds", "Kullanılabilir bütçe tazminata yetmiyor");
    }
    const { season } = await seasonState(tx);
    await dismissScout(tx, scout, { cost, season, now });
    await writeAudit(tx, {
      actor,
      action: "scout.fire",
      target: scout.id,
      before: {
        clubId,
        scout: nameOf(scout),
        salary: scout.salary,
        contractUntilSeason: scout.contractUntilSeason,
        seasonsLeft: left,
      },
      after: { compensation: cost },
    });
    return clubScout(tx, clubId);
  });
}

/**
 * Sezon sonu: sözleşmesi biten avcı kulübünden ayrılır ve serbest kalır (başka kulüplerin aday
 * listesine çıkabilir, eski kulübününkine değil). Tazminat ödenmez.
 */
export async function expireScoutContracts(tx: Db, season: number): Promise<string[]> {
  const rows = await tx
    .select({ scout: scouts, club: clubs.name })
    .from(scouts)
    .innerJoin(clubs, eq(clubs.id, scouts.clubId))
    .where(lte(scouts.contractUntilSeason, season))
    .orderBy(asc(scouts.id));
  for (const { scout } of rows) {
    await tx.update(scouts).set(freeAgent(scout, season)).where(eq(scouts.id, scout.id));
  }
  return rows.map(({ scout, club }) => `${nameOf(scout)} (${club})`);
}

/**
 * Sezon sonu: bütün bir sezon boyunca kimsenin imzalamadığı serbest avcı ligden ayrılır (kaydı
 * silinir; listede bekliyorsa listeden de çıkar). Bu sezon serbest kalan bir sezon daha bekler.
 */
export async function retireFreeScouts(tx: Db, season: number): Promise<string[]> {
  const gone = await tx
    .delete(scouts)
    .where(
      and(
        isNull(scouts.clubId),
        isNotNull(scouts.freeSinceSeason),
        lt(scouts.freeSinceSeason, season),
      ),
    )
    .returning({ firstName: scouts.firstName, lastName: scouts.lastName });
  return gone.map(nameOf).sort((a, b) => a.localeCompare(b, "tr"));
}

/**
 * Sezon sonu: avcılar bir yaş alır; `scout.retireAge` yaşına gelen emekli olur (kulübü avcısız
 * kalır, tazminat yok). Emekli olanları döner: "Ad Soyad (Kulüp)" ya da serbestse "Ad Soyad".
 */
export async function ageScouts(tx: Db): Promise<string[]> {
  const retireAge = await getSetting(tx, "scout.retireAge");
  const rows = await tx
    .select({ scout: scouts, club: clubs.name })
    .from(scouts)
    .leftJoin(clubs, eq(clubs.id, scouts.clubId))
    .orderBy(asc(scouts.id));
  const retired: string[] = [];
  for (const { scout, club } of rows) {
    const age = scout.age + 1;
    if (age >= retireAge) {
      await tx.delete(scouts).where(eq(scouts.id, scout.id));
      retired.push(club ? `${nameOf(scout)} (${club})` : nameOf(scout));
    } else {
      await tx.update(scouts).set({ age }).where(eq(scouts.id, scout.id));
    }
  }
  return retired;
}
