import type { AnalystPublic, ClubAnalyst, FIRE_ANALYST_ERROR_CODES, User } from "@kagz/shared";
import { and, asc, eq, isNotNull, isNull, lt, lte, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { analysts, clubs } from "../db/schema";
import { contractSeasonsLeft, releaseCompensation } from "../domain/pricing";
import { HttpError } from "../http/errors";
import { getSetting } from "../settings/service";
import { seasonState } from "./contracts";
import { addTransaction, auctionFinance } from "./finance";

/**
 * Analist (Halit kararı, 2026-12-06; GAME_DESIGN › Analist): kulübün kiraladığı ikinci personel.
 * Sözleşme, kovma, sezon sonu bitişi, serbest kalanların ayrılması ve yaşlanma avcıyla aynıdır
 * (`scouts.ts`). Aday listesi ve imza `analyst-shortlist.ts`'de.
 */

export type AnalystRow = typeof analysts.$inferSelect;

export const analystName = (c: Pick<AnalystRow, "firstName" | "lastName">) =>
  `${c.firstName} ${c.lastName}`;
const nameOf = analystName;

/** Herkese açık analist bilgisi: ad, yaş, özellikler (maaş ve sözleşme yok). */
export const toAnalystPublic = (c: AnalystRow): AnalystPublic => ({
  id: c.id,
  clubId: c.clubId,
  firstName: c.firstName,
  lastName: c.lastName,
  age: c.age,
  attributes: c.attributes,
});

/** Bütün kulüplerin analistleri (ad, yaş ve özellikler herkese açık). */
export async function listAnalysts(db: Db): Promise<AnalystPublic[]> {
  const rows = await db
    .select()
    .from(analysts)
    .where(isNotNull(analysts.clubId))
    .orderBy(asc(analysts.lastName), asc(analysts.firstName), asc(analysts.id));
  return rows.map(toAnalystPublic);
}

/** Kovma tazminatı (€): kalan sözleşme bedelinin `analyst.fireCompensationRate` kadarı. */
async function fireCostOf(db: Db, analyst: AnalystRow): Promise<{ left: number; cost: number }> {
  const state = await seasonState(db);
  const left = Math.max(
    1,
    contractSeasonsLeft(analyst.contractUntilSeason, state.season, state.ended),
  );
  const rate = await getSetting(db, "analyst.fireCompensationRate");
  return { left, cost: releaseCompensation(analyst.salary, left, rate) };
}

/**
 * Kulübün analisti ve sözleşmesi (yalnızca sahibine gösterilir; denetim rotada).
 */
export async function clubAnalyst(db: Db, clubId: string): Promise<ClubAnalyst> {
  const [analyst] = await db.select().from(analysts).where(eq(analysts.clubId, clubId));
  if (!analyst) return { clubId, analyst: null, contract: null };
  if (analyst.contractUntilSeason === null) {
    return { clubId, analyst: toAnalystPublic(analyst), contract: null };
  }
  const { left, cost } = await fireCostOf(db, analyst);
  return {
    clubId,
    analyst: toAnalystPublic(analyst),
    contract: {
      salary: analyst.salary,
      untilSeason: analyst.contractUntilSeason,
      seasonsLeft: left,
      fireCost: cost,
    },
  };
}

/** Serbest analist alanları: kulüpsüz, maaşsız, sözleşmesiz; ne zaman ve nereden ayrıldığı. */
const freeAgent = (analyst: AnalystRow, season: number) => ({
  clubId: null,
  salary: 0,
  contractUntilSeason: null,
  freeSinceSeason: season,
  lastClubId: analyst.clubId,
});

/**
 * Analisti kulüpten ayırır: tazminat `releaseCompensation` hareketi olarak yazılır, analist serbest
 * kalır (başka kulüplerin aday listesine çıkabilir). Çağıran transaction içinde olmalıdır.
 */
export async function dismissAnalyst(
  tx: Db,
  analyst: AnalystRow,
  detail: { cost: number; season: number; now: Date },
): Promise<void> {
  if (analyst.clubId && detail.cost > 0) {
    await addTransaction(tx, {
      clubId: analyst.clubId,
      amount: -detail.cost,
      kind: "releaseCompensation",
      description: `Analist tazminatı: ${nameOf(analyst)}`,
      season: detail.season,
      reference: analyst.id,
      at: detail.now,
    });
  }
  await tx
    .update(analysts)
    .set(freeAgent(analyst, detail.season))
    .where(eq(analysts.id, analyst.id));
}

const fireError = (code: (typeof FIRE_ANALYST_ERROR_CODES)[number], message: string) =>
  new HttpError(409, code, message);

/**
 * Analisti kovar (GAME_DESIGN › Analist: erken kovmak kalan maaşın yarısına mal olur). Tazminat
 * kullanılabilir bütçeden (bütçe − açık artırma blokesi) karşılanamıyorsa kovulamaz.
 */
export async function fireAnalyst(
  db: Db,
  firing: { clubId: string; actor: Pick<User, "id" | "email">; now: Date },
): Promise<ClubAnalyst> {
  const { clubId, actor, now } = firing;
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx.execute(sql`select id from clubs where id = ${clubId} for update`);
    const [analyst] = await tx.select().from(analysts).where(eq(analysts.clubId, clubId));
    if (!analyst) throw fireError("no_analyst", "Kulübünün analisti yok");
    const { left, cost } = await fireCostOf(tx, analyst);
    const finance = await auctionFinance(tx, clubId);
    if (cost > finance.available) {
      throw fireError("insufficient_funds", "Kullanılabilir bütçe tazminata yetmiyor");
    }
    const { season } = await seasonState(tx);
    await dismissAnalyst(tx, analyst, { cost, season, now });
    await writeAudit(tx, {
      actor,
      action: "analyst.fire",
      target: analyst.id,
      before: {
        clubId,
        analyst: nameOf(analyst),
        salary: analyst.salary,
        contractUntilSeason: analyst.contractUntilSeason,
        seasonsLeft: left,
      },
      after: { compensation: cost },
    });
    return clubAnalyst(tx, clubId);
  });
}

/**
 * Sezon sonu: sözleşmesi biten analist kulübünden ayrılır ve serbest kalır (başka kulüplerin aday
 * listesine çıkabilir, eski kulübününkine değil). Tazminat ödenmez.
 */
export async function expireAnalystContracts(tx: Db, season: number): Promise<string[]> {
  const rows = await tx
    .select({ analyst: analysts, club: clubs.name })
    .from(analysts)
    .innerJoin(clubs, eq(clubs.id, analysts.clubId))
    .where(lte(analysts.contractUntilSeason, season))
    .orderBy(asc(analysts.id));
  for (const { analyst } of rows) {
    await tx.update(analysts).set(freeAgent(analyst, season)).where(eq(analysts.id, analyst.id));
  }
  return rows.map(({ analyst, club }) => `${nameOf(analyst)} (${club})`);
}

/**
 * Sezon sonu: bütün bir sezon boyunca kimsenin imzalamadığı serbest analist ligden ayrılır (kaydı
 * silinir; listede bekliyorsa listeden de çıkar). Bu sezon serbest kalan bir sezon daha bekler.
 */
export async function retireFreeAnalysts(tx: Db, season: number): Promise<string[]> {
  const gone = await tx
    .delete(analysts)
    .where(
      and(
        isNull(analysts.clubId),
        isNotNull(analysts.freeSinceSeason),
        lt(analysts.freeSinceSeason, season),
      ),
    )
    .returning({ firstName: analysts.firstName, lastName: analysts.lastName });
  return gone.map(nameOf).sort((a, b) => a.localeCompare(b, "tr"));
}

/**
 * Sezon sonu: analistler bir yaş alır; `analyst.retireAge` yaşına gelen emekli olur (kulübü analistsiz
 * kalır, tazminat yok). Emekli olanları döner: "Ad Soyad (Kulüp)" ya da serbestse "Ad Soyad".
 */
export async function ageAnalysts(tx: Db): Promise<string[]> {
  const retireAge = await getSetting(tx, "analyst.retireAge");
  const rows = await tx
    .select({ analyst: analysts, club: clubs.name })
    .from(analysts)
    .leftJoin(clubs, eq(clubs.id, analysts.clubId))
    .orderBy(asc(analysts.id));
  const retired: string[] = [];
  for (const { analyst, club } of rows) {
    const age = analyst.age + 1;
    if (age >= retireAge) {
      await tx.delete(analysts).where(eq(analysts.id, analyst.id));
      retired.push(club ? `${nameOf(analyst)} (${club})` : nameOf(analyst));
    } else {
      await tx.update(analysts).set({ age }).where(eq(analysts.id, analyst.id));
    }
  }
  return retired;
}
