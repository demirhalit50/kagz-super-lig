import { randomBytes } from "node:crypto";
import { Rng } from "@kagz/engine";
import {
  minNextBid,
  type AuctionFinance,
  type BID_ERROR_CODES,
  type ClubCoach,
  type CoachAuctionState,
  type CoachLot,
  type CoachPublic,
  type FIRE_COACH_ERROR_CODES,
  type User,
} from "@kagz/shared";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { auctions, clubs, coachBids, coachLots, coaches } from "../db/schema";
import { coachBasePrice, coachSalary, generateCoach } from "../domain/coaches";
import { contractSeasonsLeft, releaseCompensation } from "../domain/pricing";
import { HttpError } from "../http/errors";
import { getSetting } from "../settings/service";
import { seasonState } from "./contracts";
import { addTransaction, auctionFinance } from "./finance";

type CoachRow = typeof coaches.$inferSelect;
type AuctionRow = typeof auctions.$inferSelect;

const nameOf = (c: Pick<CoachRow, "firstName" | "lastName">) => `${c.firstName} ${c.lastName}`;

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
 * serbest kalır (sıradaki yaz döneminin havuzuna çıkar). Çağıran transaction içinde olmalıdır.
 */
async function dismiss(
  tx: Db,
  coach: CoachRow,
  detail: { cost: number; season: number; now: Date },
): Promise<void> {
  if (coach.clubId && detail.cost > 0) {
    await addTransaction(tx, {
      clubId: coach.clubId,
      amount: -detail.cost,
      kind: "releaseCompensation",
      description: `Antrenör tazminatı: ${nameOf(coach)}`,
      season: detail.season,
      reference: coach.id,
      at: detail.now,
    });
  }
  await tx
    .update(coaches)
    .set({ clubId: null, salary: 0, contractUntilSeason: null })
    .where(eq(coaches.id, coach.id));
}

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
    await dismiss(tx, coach, { cost, season, now });
    await writeAudit(tx, {
      actor,
      action: "coach.fire",
      target: coach.id,
      before: {
        clubId,
        coach: nameOf(coach),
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
 * Yaz dönemi açılırken antrenör havuzunu kurar (GAME_DESIGN: havuzda kullanıcı sayısından 4 fazla
 * antrenör): önce serbest antrenörler (sözleşmesi biten, kovulan), eksik kalan yeni üretilir.
 * Maaş özellik ortalamasına göre, taban fiyat maaşın katı, sözleşme 1–3 sezon (rastgele).
 * Kullanıcısı olan kulüp yoksa havuz kurulmaz. Çağıran, dönemi açan transaction'dır.
 */
export async function openCoachPool(tx: Db, auction: AuctionRow): Promise<number> {
  if (auction.kind !== "summer") return 0;
  const [humans] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(clubs)
    .where(eq(clubs.isBot, false));
  if (!humans?.n) return 0;
  const target = humans.n + (await getSetting(tx, "coach.poolExtra"));

  const free = await tx.select().from(coaches).where(isNull(coaches.clubId));
  const rng = new Rng(randomBytes(16).toString("hex"));
  const generator = await getSetting(tx, "coach.generator");
  const fresh = Array.from({ length: Math.max(0, target - free.length) }, () =>
    generateCoach(rng, generator),
  );
  const created = fresh.length ? await tx.insert(coaches).values(fresh).returning() : [];
  const pool = [...free, ...created];
  if (pool.length === 0) return 0;

  const salaryRule = await getSetting(tx, "coach.salary");
  const multiple = await getSetting(tx, "coach.basePriceMultiple");
  const seasons = await getSetting(tx, "coach.contractSeasons");
  await tx.insert(coachLots).values(
    pool.map((coach) => {
      const salary = coachSalary(coach.attributes, salaryRule);
      return {
        auctionId: auction.id,
        coachId: coach.id,
        basePrice: coachBasePrice(salary, multiple),
        salary,
        contractSeasons: rng.int(Math.min(seasons.min, seasons.max), seasons.max),
        endsAt: auction.endsAt,
      };
    }),
  );
  return pool.length;
}

/** Gösterilecek yaz dönemi: açık olan; yoksa sıradaki planlanmış; o da yoksa en son biten. */
async function coachAuction(db: Db): Promise<AuctionRow | null> {
  const rows = await db
    .select()
    .from(auctions)
    .where(
      and(eq(auctions.kind, "summer"), inArray(auctions.status, ["scheduled", "open", "closed"])),
    )
    .orderBy(desc(auctions.startsAt));
  return (
    rows.find((a) => a.status === "open") ??
    [...rows].reverse().find((a) => a.status === "scheduled") ??
    rows.find((a) => a.status === "closed") ??
    null
  );
}

/** Kulübün önde olduğu, henüz kesinleşmemiş antrenör teklifleri. */
async function leadingCoachLots(db: Db, clubId: string): Promise<string[]> {
  const rows = await db.execute<{ id: string }>(sql`
    select l.id
    from coach_lots l
    join lateral (
      select b.club_id from coach_bids b
      where b.lot_id = l.id order by b.amount desc, b.created_at asc limit 1
    ) top on true
    where l.status = 'open' and top.club_id = ${clubId}
  `);
  return rows.map((r) => r.id);
}

/**
 * Antrenör havuzunun durumu (shared `CoachAuctionState`). Kurallar oyuncu havuzuyla aynıdır: en
 * yüksek teklifin tutarı herkese görünür, kimin verdiği gizlidir; süresi dolan ama kesinleşmemiş
 * antrenör sonucuyla gösterilir. `finance` oyuncu açık artırmasıyla ortaktır (bloke, oyuncu ve
 * antrenör tekliflerinin toplamı); `replaceCost` kulübün mevcut antrenörünün tazminatıdır.
 */
export async function coachAuctionState(
  db: Db,
  clubId: string | null,
  now: Date,
): Promise<CoachAuctionState> {
  const auction = await coachAuction(db);
  const rows =
    auction && auction.status !== "scheduled"
      ? await db
          .select({ lot: coachLots, coach: coaches })
          .from(coachLots)
          .innerJoin(coaches, eq(coaches.id, coachLots.coachId))
          .where(eq(coachLots.auctionId, auction.id))
          .orderBy(desc(coachLots.basePrice), asc(coachLots.id))
      : [];
  const bidRows = rows.length
    ? await db
        .select({ lotId: coachBids.lotId, clubId: coachBids.clubId, amount: coachBids.amount })
        .from(coachBids)
        .where(
          inArray(
            coachBids.lotId,
            rows.map((r) => r.lot.id),
          ),
        )
        .orderBy(desc(coachBids.amount), asc(coachBids.createdAt))
    : [];
  const top = new Map<string, { clubId: string; amount: number }>();
  const counts = new Map<string, number>();
  for (const b of bidRows) {
    if (!top.has(b.lotId)) top.set(b.lotId, b);
    counts.set(b.lotId, (counts.get(b.lotId) ?? 0) + 1);
  }

  const lots: CoachLot[] = rows.map(({ lot, coach }) => {
    const highest = top.get(lot.id) ?? null;
    const mine = clubId !== null && highest?.clubId === clubId;
    const ended = lot.endsAt.getTime() <= now.getTime();
    const status = lot.status === "open" && ended ? (highest ? "sold" : "unsold") : lot.status;
    return {
      id: lot.id,
      coach: toCoachPublic(coach),
      salary: lot.salary,
      contractSeasons: lot.contractSeasons,
      basePrice: lot.basePrice,
      highestBid: highest?.amount ?? null,
      bidCount: counts.get(lot.id) ?? 0,
      minNextBid: minNextBid(lot.basePrice, highest?.amount ?? null),
      endsAt: lot.endsAt.toISOString(),
      status,
      leading: status === "open" && mine,
      winnerClubId: status === "sold" ? (lot.winnerClubId ?? highest?.clubId ?? null) : null,
    };
  });

  return {
    auction: auction
      ? {
          id: auction.id,
          season: auction.season,
          kind: auction.kind,
          startsAt: auction.startsAt.toISOString(),
          endsAt: auction.endsAt.toISOString(),
          status: auction.status === "cancelled" ? "closed" : auction.status,
        }
      : null,
    lots,
    finance: clubId ? await auctionFinance(db, clubId) : null,
    replaceCost: clubId ? ((await clubCoach(db, clubId)).contract?.fireCost ?? null) : null,
    serverTime: now.toISOString(),
  };
}

const bidError = (code: (typeof BID_ERROR_CODES)[number], message: string, details?: unknown) =>
  new HttpError(409, code, message, details);

/**
 * Antrenöre teklif. Oyuncu teklifinden farkları:
 * - kadro ve oyuncu maaş tavanı kontrolü yoktur;
 * - kulüp aynı anda **tek** antrenörde önde olabilir (iki antrenör kazanıp birini tazminatla
 *   göndermek zorunda kalmasın);
 * - kulübün antrenörü varsa, kazanınca kovulacağı için tazminatı kullanılabilir paradan ayrılmış
 *   sayılır (Halit kararı, 2026-12-01).
 */
export async function placeCoachBid(
  db: Db,
  bid: { clubId: string; lotId: string; amount: number; now: Date },
): Promise<{ lot: CoachLot; finance: AuctionFinance }> {
  const { clubId, lotId, amount, now } = bid;
  const extension = (await getSetting(db, "auction.extensionMinutes")) * 60_000;
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx.execute(sql`select id from clubs where id = ${clubId} for update`);
    await tx.execute(sql`select id from coach_lots where id = ${lotId} for update`);
    const [row] = await tx.select().from(coachLots).where(eq(coachLots.id, lotId));
    if (!row) throw new HttpError(404, "not_found", "Antrenör havuzda yok");

    const before = await coachAuctionState(tx, clubId, now);
    const lot = before.lots.find((l) => l.id === lotId);
    const finance = before.finance!;
    if (!lot || before.auction?.status !== "open" || lot.status !== "open") {
      throw bidError("auction_closed", "Bu antrenörün süresi doldu");
    }
    if (lot.leading) throw bidError("already_leading", "En yüksek teklif zaten senin");
    if ((await leadingCoachLots(tx, clubId)).some((id) => id !== lotId)) {
      throw bidError(
        "already_leading",
        "Başka bir antrenörde öndesin; aynı anda yalnızca bir antrenöre teklif verebilirsin",
      );
    }
    if (amount < lot.minNextBid) {
      throw bidError("bid_too_low", "Teklif çok düşük", { minNextBid: lot.minNextBid });
    }
    if (amount > finance.available - (before.replaceCost ?? 0)) {
      throw bidError(
        "insufficient_funds",
        before.replaceCost
          ? "Kullanılabilir bütçe yetmiyor (mevcut antrenörün tazminatı ayrılır)"
          : "Kullanılabilir bütçe yetmiyor",
      );
    }

    await tx.insert(coachBids).values({ lotId, clubId, amount, createdAt: now });
    if (row.endsAt.getTime() - now.getTime() < extension) {
      await tx
        .update(coachLots)
        .set({ endsAt: new Date(now.getTime() + extension) })
        .where(eq(coachLots.id, lotId));
    }
    const after = await coachAuctionState(tx, clubId, now);
    return { lot: after.lots.find((l) => l.id === lotId)!, finance: after.finance! };
  });
}

/**
 * Süresi dolan antrenör tekliflerini kesinleştirir (maç günü işi her dakika çağırır): teklif alan
 * antrenör en yüksek teklifi verenle sözleşme imzalar (sözleşme dönemin sezonundan başlar), bedeli
 * `transferPurchase` olarak düşer. Kulübün antrenörü varsa önce o gönderilir ve tazminatı ödenir.
 */
export async function settleCoachLots(db: Db, now: Date): Promise<number> {
  const due = await db
    .select({ id: coachLots.id })
    .from(coachLots)
    .where(and(eq(coachLots.status, "open"), lte(coachLots.endsAt, now)))
    .orderBy(asc(coachLots.endsAt), asc(coachLots.id));
  let hired = 0;
  for (const { id } of due) {
    await db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      await tx.execute(sql`select id from coach_lots where id = ${id} for update`);
      const [lot] = await tx.select().from(coachLots).where(eq(coachLots.id, id));
      // Bu arada gelen bir teklif süreyi uzatmış olabilir.
      if (!lot || lot.status !== "open" || lot.endsAt.getTime() > now.getTime()) return;
      const [winner] = await tx
        .select({ clubId: coachBids.clubId, amount: coachBids.amount })
        .from(coachBids)
        .where(eq(coachBids.lotId, id))
        .orderBy(desc(coachBids.amount), asc(coachBids.createdAt))
        .limit(1);
      if (!winner) {
        await tx.update(coachLots).set({ status: "unsold" }).where(eq(coachLots.id, id));
        return;
      }
      const [auction] = await tx.select().from(auctions).where(eq(auctions.id, lot.auctionId));
      const [coach] = await tx.select().from(coaches).where(eq(coaches.id, lot.coachId));
      if (!auction || !coach) throw new Error(`Antrenör havuzu kaydı eksik: ${id}`);

      const [current] = await tx.select().from(coaches).where(eq(coaches.clubId, winner.clubId));
      if (current) {
        const { cost } = await fireCostOf(tx, current);
        await dismiss(tx, current, { cost, season: auction.season, now });
      }
      await tx
        .update(coaches)
        .set({
          clubId: winner.clubId,
          salary: lot.salary,
          contractUntilSeason: auction.season + lot.contractSeasons - 1,
        })
        .where(eq(coaches.id, coach.id));
      await addTransaction(tx, {
        clubId: winner.clubId,
        amount: -winner.amount,
        kind: "transferPurchase",
        description: `Antrenör: ${nameOf(coach)}`,
        season: auction.season,
        reference: lot.id,
        at: now,
      });
      await tx
        .update(coachLots)
        .set({ status: "sold", winnerClubId: winner.clubId })
        .where(eq(coachLots.id, id));
      hired++;
    });
  }
  return hired;
}

/** Dönemin kesinleşmemiş antrenör teklifi var mı? (Varsa dönem kapanmaz.) */
export async function hasOpenCoachLots(tx: Db, auctionId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: coachLots.id })
    .from(coachLots)
    .where(and(eq(coachLots.auctionId, auctionId), eq(coachLots.status, "open")))
    .limit(1);
  return row !== undefined;
}

export interface CoachHire {
  coach: string;
  club: string | null;
  amount: number;
}

/**
 * Dönem kapanırken antrenör havuzunu kapatır: kiralananları (işlem kaydı için) döner, teklif
 * almayan antrenörleri siler (ligden ayrılırlar; sıradaki yaz havuzu yeniden üretilir).
 */
export async function closeCoachPool(tx: Db, auctionId: string): Promise<CoachHire[]> {
  const rows = await tx
    .select({
      lotId: coachLots.id,
      status: coachLots.status,
      coachId: coachLots.coachId,
      firstName: coaches.firstName,
      lastName: coaches.lastName,
      club: clubs.name,
    })
    .from(coachLots)
    .innerJoin(coaches, eq(coaches.id, coachLots.coachId))
    .leftJoin(clubs, eq(clubs.id, coachLots.winnerClubId))
    .where(eq(coachLots.auctionId, auctionId))
    .orderBy(asc(coachLots.id));
  if (rows.length === 0) return [];
  const prices = new Map(
    (
      await tx
        .select({ lotId: coachBids.lotId, amount: sql<number>`max(${coachBids.amount})::float` })
        .from(coachBids)
        .innerJoin(coachLots, eq(coachLots.id, coachBids.lotId))
        .where(eq(coachLots.auctionId, auctionId))
        .groupBy(coachBids.lotId)
    ).map((b) => [b.lotId, b.amount]),
  );
  const unsold = rows.filter((r) => r.status === "unsold").map((r) => r.coachId);
  if (unsold.length > 0) {
    await tx.delete(coaches).where(and(inArray(coaches.id, unsold), isNull(coaches.clubId)));
  }
  return rows
    .filter((r) => r.status === "sold")
    .map((r) => ({ coach: nameOf(r), club: r.club, amount: prices.get(r.lotId) ?? 0 }))
    .sort((a, b) => b.amount - a.amount);
}

/**
 * Sezon sonu: sözleşmesi biten antrenör kulübünden ayrılır ve serbest kalır (sıradaki yaz
 * döneminin havuzuna çıkar; eski kulübü yeniden teklif verebilir). Tazminat ödenmez.
 */
export async function expireCoachContracts(tx: Db, season: number): Promise<string[]> {
  const rows = await tx
    .select({ coach: coaches, club: clubs.name })
    .from(coaches)
    .innerJoin(clubs, eq(clubs.id, coaches.clubId))
    .where(lte(coaches.contractUntilSeason, season))
    .orderBy(asc(coaches.id));
  for (const { coach } of rows) {
    await tx
      .update(coaches)
      .set({ clubId: null, salary: 0, contractUntilSeason: null })
      .where(eq(coaches.id, coach.id));
  }
  return rows.map(({ coach, club }) => `${nameOf(coach)} (${club})`);
}
