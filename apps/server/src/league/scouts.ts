import { randomBytes } from "node:crypto";
import { Rng } from "@kagz/engine";
import {
  minNextBid,
  type AuctionFinance,
  type BID_ERROR_CODES,
  type ClubScout,
  type ScoutAuctionState,
  type ScoutLot,
  type ScoutOutlook,
  type ScoutPublic,
  type FIRE_SCOUT_ERROR_CODES,
  type User,
} from "@kagz/shared";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { auctions, clubs, facilities, scoutBids, scoutLots, scouts } from "../db/schema";
import { generateScout, scoutBasePrice, scoutSalary } from "../domain/scouts";
import { intakeQuality } from "../domain/youth";
import { contractSeasonsLeft, releaseCompensation } from "../domain/pricing";
import { HttpError } from "../http/errors";
import { getSetting } from "../settings/service";
import { seasonState } from "./contracts";
import { addTransaction, auctionFinance } from "./finance";

type ScoutRow = typeof scouts.$inferSelect;
type AuctionRow = typeof auctions.$inferSelect;

const nameOf = (c: Pick<ScoutRow, "firstName" | "lastName">) => `${c.firstName} ${c.lastName}`;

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
async function outlookOf(db: Db, clubId: string, ability: number | null): Promise<ScoutOutlook> {
  const [academy] = await db
    .select({ level: facilities.level })
    .from(facilities)
    .where(and(eq(facilities.clubId, clubId), eq(facilities.type, "academy")));
  const counts = await getSetting(db, "youth.intakeCount");
  const level = Math.min(counts.length, Math.max(1, academy?.level ?? 1));
  return {
    ...intakeQuality(ability, await getSetting(db, "youth.intakeQuality")),
    intakeCount: counts[level - 1] ?? 0,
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

/**
 * Avcıyı kulüpten ayırır: tazminat `releaseCompensation` hareketi olarak yazılır, avcı
 * serbest kalır (sıradaki yaz döneminin havuzuna çıkar). Çağıran transaction içinde olmalıdır.
 */
async function dismiss(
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
  await tx
    .update(scouts)
    .set({ clubId: null, salary: 0, contractUntilSeason: null })
    .where(eq(scouts.id, scout.id));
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
    await dismiss(tx, scout, { cost, season, now });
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
 * Yaz dönemi açılırken avcı havuzunu kurar (GAME_DESIGN: havuzda kullanıcı sayısından 4 fazla
 * avcı): önce serbest avcılar (sözleşmesi biten, kovulan), eksik kalan yeni üretilir.
 * Maaş özellik ortalamasına göre, taban fiyat maaşın katı, sözleşme 1–3 sezon (rastgele).
 * Kullanıcısı olan kulüp yoksa havuz kurulmaz. Çağıran, dönemi açan transaction'dır. Avcılar
 * dönemin ilk dalgasıyla çıkar: açık artırmaları `endsAt`'te (ilk dalganın bitişi) biter.
 */
export async function openScoutPool(tx: Db, auction: AuctionRow, endsAt: Date): Promise<number> {
  if (auction.kind !== "summer") return 0;
  const [humans] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(clubs)
    .where(eq(clubs.isBot, false));
  if (!humans?.n) return 0;
  const target = humans.n + (await getSetting(tx, "scout.poolExtra"));

  const free = await tx.select().from(scouts).where(isNull(scouts.clubId));
  const rng = new Rng(randomBytes(16).toString("hex"));
  const generator = await getSetting(tx, "scout.generator");
  const fresh = Array.from({ length: Math.max(0, target - free.length) }, () =>
    generateScout(rng, generator),
  );
  const created = fresh.length ? await tx.insert(scouts).values(fresh).returning() : [];
  const pool = [...free, ...created];
  if (pool.length === 0) return 0;

  const salaryRule = await getSetting(tx, "scout.salary");
  const multiple = await getSetting(tx, "scout.basePriceMultiple");
  const seasons = await getSetting(tx, "scout.contractSeasons");
  await tx.insert(scoutLots).values(
    pool.map((scout) => {
      const salary = scoutSalary(scout.ability, salaryRule);
      return {
        auctionId: auction.id,
        scoutId: scout.id,
        basePrice: scoutBasePrice(salary, multiple),
        salary,
        contractSeasons: rng.int(Math.min(seasons.min, seasons.max), seasons.max),
        endsAt,
      };
    }),
  );
  return pool.length;
}

/** Gösterilecek yaz dönemi: açık olan; yoksa sıradaki planlanmış; o da yoksa en son biten. */
async function scoutAuction(db: Db): Promise<AuctionRow | null> {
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

/** Kulübün önde olduğu, henüz kesinleşmemiş avcı teklifleri. */
async function leadingScoutLots(db: Db, clubId: string): Promise<string[]> {
  const rows = await db.execute<{ id: string }>(sql`
    select l.id
    from scout_lots l
    join lateral (
      select b.club_id from scout_bids b
      where b.lot_id = l.id order by b.amount desc, b.created_at asc limit 1
    ) top on true
    where l.status = 'open' and top.club_id = ${clubId}
  `);
  return rows.map((r) => r.id);
}

/**
 * Avcı havuzunun durumu (shared `ScoutAuctionState`). Kurallar oyuncu havuzuyla aynıdır: en
 * yüksek teklifin tutarı herkese görünür, kimin verdiği gizlidir; süresi dolan ama kesinleşmemiş
 * avcı sonucuyla gösterilir. `finance` oyuncu açık artırmasıyla ortaktır (bloke, oyuncu ve
 * avcı tekliflerinin toplamı); `replaceCost` kulübün mevcut avcısının tazminatıdır.
 */
export async function scoutAuctionState(
  db: Db,
  clubId: string | null,
  now: Date,
): Promise<ScoutAuctionState> {
  const auction = await scoutAuction(db);
  const rows =
    auction && auction.status !== "scheduled"
      ? await db
          .select({ lot: scoutLots, scout: scouts })
          .from(scoutLots)
          .innerJoin(scouts, eq(scouts.id, scoutLots.scoutId))
          .where(eq(scoutLots.auctionId, auction.id))
          .orderBy(desc(scoutLots.basePrice), asc(scoutLots.id))
      : [];
  const bidRows = rows.length
    ? await db
        .select({ lotId: scoutBids.lotId, clubId: scoutBids.clubId, amount: scoutBids.amount })
        .from(scoutBids)
        .where(
          inArray(
            scoutBids.lotId,
            rows.map((r) => r.lot.id),
          ),
        )
        .orderBy(desc(scoutBids.amount), asc(scoutBids.createdAt))
    : [];
  const top = new Map<string, { clubId: string; amount: number }>();
  const counts = new Map<string, number>();
  for (const b of bidRows) {
    if (!top.has(b.lotId)) top.set(b.lotId, b);
    counts.set(b.lotId, (counts.get(b.lotId) ?? 0) + 1);
  }

  const lots: ScoutLot[] = rows.map(({ lot, scout }) => {
    const highest = top.get(lot.id) ?? null;
    const mine = clubId !== null && highest?.clubId === clubId;
    const ended = lot.endsAt.getTime() <= now.getTime();
    const status = lot.status === "open" && ended ? (highest ? "sold" : "unsold") : lot.status;
    return {
      id: lot.id,
      scout: toScoutPublic(scout),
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
    replaceCost: clubId ? ((await clubScout(db, clubId)).contract?.fireCost ?? null) : null,
    serverTime: now.toISOString(),
  };
}

const bidError = (code: (typeof BID_ERROR_CODES)[number], message: string, details?: unknown) =>
  new HttpError(409, code, message, details);

/**
 * Avcıya teklif. Oyuncu teklifinden farkları:
 * - kadro ve oyuncu maaş tavanı kontrolü yoktur;
 * - kulüp aynı anda **tek** avcıda önde olabilir (iki avcı kazanıp birini tazminatla
 *   göndermek zorunda kalmasın);
 * - kulübün avcısı varsa, kazanınca kovulacağı için tazminatı kullanılabilir paradan ayrılmış
 *   sayılır (Halit kararı, 2026-12-01).
 */
export async function placeScoutBid(
  db: Db,
  bid: { clubId: string; lotId: string; amount: number; now: Date },
): Promise<{ lot: ScoutLot; finance: AuctionFinance }> {
  const { clubId, lotId, amount, now } = bid;
  const extension = (await getSetting(db, "auction.extensionMinutes")) * 60_000;
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx.execute(sql`select id from clubs where id = ${clubId} for update`);
    await tx.execute(sql`select id from scout_lots where id = ${lotId} for update`);
    const [row] = await tx.select().from(scoutLots).where(eq(scoutLots.id, lotId));
    if (!row) throw new HttpError(404, "not_found", "Yetenek avcısı havuzda yok");

    const before = await scoutAuctionState(tx, clubId, now);
    const lot = before.lots.find((l) => l.id === lotId);
    const finance = before.finance!;
    if (!lot || before.auction?.status !== "open" || lot.status !== "open") {
      throw bidError("auction_closed", "Bu avcının süresi doldu");
    }
    if (lot.leading) throw bidError("already_leading", "En yüksek teklif zaten senin");
    if ((await leadingScoutLots(tx, clubId)).some((id) => id !== lotId)) {
      throw bidError(
        "already_leading",
        "Başka bir avcıda öndesin; aynı anda yalnızca bir avcıya teklif verebilirsin",
      );
    }
    if (amount < lot.minNextBid) {
      throw bidError("bid_too_low", "Teklif çok düşük", { minNextBid: lot.minNextBid });
    }
    if (amount > finance.available - (before.replaceCost ?? 0)) {
      throw bidError(
        "insufficient_funds",
        before.replaceCost
          ? "Kullanılabilir bütçe yetmiyor (mevcut avcının tazminatı ayrılır)"
          : "Kullanılabilir bütçe yetmiyor",
      );
    }

    await tx.insert(scoutBids).values({ lotId, clubId, amount, createdAt: now });
    if (row.endsAt.getTime() - now.getTime() < extension) {
      await tx
        .update(scoutLots)
        .set({ endsAt: new Date(now.getTime() + extension) })
        .where(eq(scoutLots.id, lotId));
    }
    const after = await scoutAuctionState(tx, clubId, now);
    return { lot: after.lots.find((l) => l.id === lotId)!, finance: after.finance! };
  });
}

/**
 * Süresi dolan avcı tekliflerini kesinleştirir (maç günü işi her dakika çağırır): teklif alan
 * avcı en yüksek teklifi verenle sözleşme imzalar (sözleşme dönemin sezonundan başlar), bedeli
 * `transferPurchase` olarak düşer. Kulübün avcısı varsa önce o gönderilir ve tazminatı ödenir.
 */
export async function settleScoutLots(db: Db, now: Date): Promise<number> {
  const due = await db
    .select({ id: scoutLots.id })
    .from(scoutLots)
    .where(and(eq(scoutLots.status, "open"), lte(scoutLots.endsAt, now)))
    .orderBy(asc(scoutLots.endsAt), asc(scoutLots.id));
  let hired = 0;
  for (const { id } of due) {
    await db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      await tx.execute(sql`select id from scout_lots where id = ${id} for update`);
      const [lot] = await tx.select().from(scoutLots).where(eq(scoutLots.id, id));
      // Bu arada gelen bir teklif süreyi uzatmış olabilir.
      if (!lot || lot.status !== "open" || lot.endsAt.getTime() > now.getTime()) return;
      const [winner] = await tx
        .select({ clubId: scoutBids.clubId, amount: scoutBids.amount })
        .from(scoutBids)
        .where(eq(scoutBids.lotId, id))
        .orderBy(desc(scoutBids.amount), asc(scoutBids.createdAt))
        .limit(1);
      if (!winner) {
        await tx.update(scoutLots).set({ status: "unsold" }).where(eq(scoutLots.id, id));
        return;
      }
      const [auction] = await tx.select().from(auctions).where(eq(auctions.id, lot.auctionId));
      const [scout] = await tx.select().from(scouts).where(eq(scouts.id, lot.scoutId));
      if (!auction || !scout) throw new Error(`Avcı havuzu kaydı eksik: ${id}`);

      const [current] = await tx.select().from(scouts).where(eq(scouts.clubId, winner.clubId));
      if (current) {
        const { cost } = await fireCostOf(tx, current);
        await dismiss(tx, current, { cost, season: auction.season, now });
      }
      await tx
        .update(scouts)
        .set({
          clubId: winner.clubId,
          salary: lot.salary,
          contractUntilSeason: auction.season + lot.contractSeasons - 1,
        })
        .where(eq(scouts.id, scout.id));
      await addTransaction(tx, {
        clubId: winner.clubId,
        amount: -winner.amount,
        kind: "transferPurchase",
        description: `Yetenek avcısı: ${nameOf(scout)}`,
        season: auction.season,
        reference: lot.id,
        at: now,
      });
      await tx
        .update(scoutLots)
        .set({ status: "sold", winnerClubId: winner.clubId })
        .where(eq(scoutLots.id, id));
      hired++;
    });
  }
  return hired;
}

/** Dönemin kesinleşmemiş avcı teklifi var mı? (Varsa dönem kapanmaz.) */
export async function hasOpenScoutLots(tx: Db, auctionId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: scoutLots.id })
    .from(scoutLots)
    .where(and(eq(scoutLots.auctionId, auctionId), eq(scoutLots.status, "open")))
    .limit(1);
  return row !== undefined;
}

export interface ScoutHire {
  scout: string;
  club: string | null;
  amount: number;
}

/**
 * Dönem kapanırken avcı havuzunu kapatır: kiralananları (işlem kaydı için) döner, teklif
 * almayan avcıları siler (ligden ayrılırlar; sıradaki yaz havuzu yeniden üretilir).
 */
export async function closeScoutPool(tx: Db, auctionId: string): Promise<ScoutHire[]> {
  const rows = await tx
    .select({
      lotId: scoutLots.id,
      status: scoutLots.status,
      scoutId: scoutLots.scoutId,
      firstName: scouts.firstName,
      lastName: scouts.lastName,
      club: clubs.name,
    })
    .from(scoutLots)
    .innerJoin(scouts, eq(scouts.id, scoutLots.scoutId))
    .leftJoin(clubs, eq(clubs.id, scoutLots.winnerClubId))
    .where(eq(scoutLots.auctionId, auctionId))
    .orderBy(asc(scoutLots.id));
  if (rows.length === 0) return [];
  const prices = new Map(
    (
      await tx
        .select({ lotId: scoutBids.lotId, amount: sql<number>`max(${scoutBids.amount})::float` })
        .from(scoutBids)
        .innerJoin(scoutLots, eq(scoutLots.id, scoutBids.lotId))
        .where(eq(scoutLots.auctionId, auctionId))
        .groupBy(scoutBids.lotId)
    ).map((b) => [b.lotId, b.amount]),
  );
  const unsold = rows.filter((r) => r.status === "unsold").map((r) => r.scoutId);
  if (unsold.length > 0) {
    await tx.delete(scouts).where(and(inArray(scouts.id, unsold), isNull(scouts.clubId)));
  }
  return rows
    .filter((r) => r.status === "sold")
    .map((r) => ({ scout: nameOf(r), club: r.club, amount: prices.get(r.lotId) ?? 0 }))
    .sort((a, b) => b.amount - a.amount);
}

/**
 * Sezon sonu: sözleşmesi biten avcı kulübünden ayrılır ve serbest kalır (sıradaki yaz
 * döneminin havuzuna çıkar; eski kulübü yeniden teklif verebilir). Tazminat ödenmez.
 */
export async function expireScoutContracts(tx: Db, season: number): Promise<string[]> {
  const rows = await tx
    .select({ scout: scouts, club: clubs.name })
    .from(scouts)
    .innerJoin(clubs, eq(clubs.id, scouts.clubId))
    .where(lte(scouts.contractUntilSeason, season))
    .orderBy(asc(scouts.id));
  for (const { scout } of rows) {
    await tx
      .update(scouts)
      .set({ clubId: null, salary: 0, contractUntilSeason: null })
      .where(eq(scouts.id, scout.id));
  }
  return rows.map(({ scout, club }) => `${nameOf(scout)} (${club})`);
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
