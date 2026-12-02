import { randomBytes } from "node:crypto";
import { Rng, generateAuctionPool } from "@kagz/engine";
import {
  minNextBid,
  type Auction,
  type AuctionFinance,
  type AuctionState,
  type BID_ERROR_CODES,
} from "@kagz/shared";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { auctionLots, auctions, bids, clubs, players } from "../db/schema";
import { rowToPublic } from "../domain/players";
import type { PotentialView } from "../domain/potential";
import {
  basePrice,
  contractSeasons,
  seasonSalary,
  wageCap,
  type PricingRules,
} from "../domain/pricing";
import { HttpError } from "../http/errors";
import { getSetting } from "../settings/service";
import { addTransaction } from "./finance";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** Aynı dönem iki kez açılmasın (transaction boyunca tutulan danışma kilidi). */
const AUCTION_LOCK = 7_210_005;

/** Taban fiyat, maaş ve sözleşme sayıları (`settings`). */
export async function pricingRules(db: Db): Promise<PricingRules> {
  return {
    price: await getSetting(db, "auction.basePrice"),
    age: await getSetting(db, "auction.ageFactors"),
    wageShare: await getSetting(db, "economy.wageShare"),
    contract: await getSetting(db, "contract.seasons"),
  };
}

/**
 * Kulübü olup sözleşmesi olmayan oyunculara maaş ve sözleşme yazar (MY ve yaşa göre; `season`
 * sözleşmenin ilk sezonudur). Sezon başlatılırken çağrılır: ilk sezonda bütün kadrolar, sonraki
 * sezonlarda yeni katılanlar (bot kadroları, PAF'tan gelenler, üretilen oyuncular) sözleşmelenir.
 */
export async function ensureContracts(tx: Db, season: number): Promise<number> {
  const rules = await pricingRules(tx);
  const rows = await tx
    .select({ id: players.id, age: players.age, currentAbility: players.currentAbility })
    .from(players)
    .where(and(isNotNull(players.clubId), isNull(players.contractUntilSeason)));
  for (const p of rows) {
    await tx
      .update(players)
      .set({
        salary: seasonSalary(p.currentAbility, p.age, rules),
        contractUntilSeason: season + contractSeasons(p.age, rules) - 1,
      })
      .where(eq(players.id, p.id));
  }
  return rows.length;
}

export interface TransferWindow {
  kind: Auction["kind"];
  startsAt: Date;
  endsAt: Date;
}

/**
 * Sezonun transfer dönemlerini takvime yazar (GAME_DESIGN › Sezon döngüsü; Hamıbıra kararı: dönemler
 * belirli ve takvime bağlıdır, ayrıca başlatılmaz):
 * - **Yaz:** ilk maçtan `auction.summerOpensDaysBefore` gün önce (sezon daha geç başlatıldıysa hemen).
 * - **Kış:** ilk yarının son maçından `auction.winterOpensAfterHours` saat sonra, devre arasında.
 * İkisi de `auction.durationHours` sürer. `auction.enabled` kapalıysa hiçbir şey yazılmaz.
 *
 * @param dates Sezonun maç günleri, hafta sırasıyla.
 */
export async function scheduleAuctions(
  tx: Db,
  season: number,
  dates: readonly Date[],
  now: Date,
): Promise<TransferWindow[]> {
  const first = dates[0];
  if (!first || !(await getSetting(tx, "auction.enabled"))) return [];
  const duration = (await getSetting(tx, "auction.durationHours")) * HOUR_MS;
  const lead = (await getSetting(tx, "auction.summerOpensDaysBefore")) * DAY_MS;
  const window = (kind: Auction["kind"], startsAt: Date): TransferWindow => ({
    kind,
    startsAt,
    endsAt: new Date(startsAt.getTime() + duration),
  });

  const windows = [window("summer", new Date(Math.max(now.getTime(), first.getTime() - lead)))];
  const lastOfFirstHalf = dates[Math.floor(dates.length / 2) - 1];
  if (lastOfFirstHalf && dates.length >= 2) {
    const after = (await getSetting(tx, "auction.winterOpensAfterHours")) * HOUR_MS;
    windows.push(window("winter", new Date(lastOfFirstHalf.getTime() + after)));
  }
  await tx.insert(auctions).values(windows.map((w) => ({ season, ...w })));
  return windows;
}

export interface OpenedAuction {
  season: number;
  kind: Auction["kind"];
  lots: number;
}

/**
 * Saati gelen transfer dönemlerini açar (maç günü işi her dakika çağırır): lig, havuzu üretir
 * (`auction.poolSize`; gücü lig A takım ortalamasına göre, mevki ve yaş dağılımı dengeli, birkaç
 * yüksek potansiyelli genç) ve her oyuncuya taban fiyat, maaş ve sözleşme süresi yazar. Havuzun
 * tohumu rastgeledir ve saklanmaz: oyuncuların gizli değerleri sonradan yeniden üretilemez.
 */
export async function runDueAuctions(db: Db, now: Date): Promise<OpenedAuction[]> {
  const due = await db
    .select({ id: auctions.id })
    .from(auctions)
    .where(and(eq(auctions.status, "scheduled"), lte(auctions.startsAt, now)))
    .orderBy(asc(auctions.startsAt));
  const opened: OpenedAuction[] = [];
  for (const { id } of due) {
    const result = await db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      await tx.execute(sql`select pg_advisory_xact_lock(${AUCTION_LOCK})`);
      const [auction] = await tx.select().from(auctions).where(eq(auctions.id, id));
      if (!auction || auction.status !== "scheduled") return null;

      const size = (await getSetting(tx, "auction.poolSize"))[auction.kind];
      const [league] = await tx
        .select({ ability: sql<number | null>`avg(${players.currentAbility})::float` })
        .from(players)
        .where(and(isNotNull(players.clubId), eq(players.squad, "first")));
      const mix = await getSetting(tx, "auction.pool");
      const pool =
        league?.ability == null
          ? []
          : generateAuctionPool(new Rng(randomBytes(16).toString("hex")), {
              size,
              leagueAbility: league.ability,
              abilitySd: mix.abilitySd,
              abilitySpread: mix.abilitySpread,
              starShare: mix.starShare,
              starPotential: [mix.starPotentialMin, mix.starPotentialMax],
            });
      if (pool.length > 0) {
        const rules = await pricingRules(tx);
        const rows = await tx
          .insert(players)
          .values(
            pool.map((p) => ({
              clubId: null,
              firstName: p.firstName,
              lastName: p.lastName,
              age: p.age,
              position: p.position,
              shirtNumber: null,
              attributes: p.attributes,
              currentAbility: p.currentAbility,
              personality: p.personality,
              potential: p.potential,
              growthRate: p.growthRate,
              agingProfile: p.agingProfile,
            })),
          )
          .returning({ id: players.id, age: players.age, ability: players.currentAbility });
        await tx.insert(auctionLots).values(
          rows.map((p) => ({
            auctionId: auction.id,
            playerId: p.id,
            basePrice: basePrice(p.ability, p.age, rules),
            salary: seasonSalary(p.ability, p.age, rules),
            contractSeasons: contractSeasons(p.age, rules),
            endsAt: auction.endsAt,
          })),
        );
      }
      await tx.update(auctions).set({ status: "open" }).where(eq(auctions.id, auction.id));
      await writeAudit(tx, {
        actor: null,
        action: "auction.open",
        target: `${auction.season}:${auction.kind}`,
        after: {
          season: auction.season,
          kind: auction.kind,
          lots: pool.length,
          endsAt: auction.endsAt.toISOString(),
        },
      });
      return { season: auction.season, kind: auction.kind, lots: pool.length };
    });
    if (result) opened.push(result);
  }
  return opened;
}

/** Gösterilecek dönem: açık olan; yoksa sıradaki planlanmış; o da yoksa en son biten. */
async function currentAuction(db: Db) {
  const rows = await db
    .select()
    .from(auctions)
    .where(inArray(auctions.status, ["scheduled", "open", "closed"]))
    .orderBy(desc(auctions.startsAt));
  return (
    rows.find((a) => a.status === "open") ??
    [...rows].reverse().find((a) => a.status === "scheduled") ??
    rows.find((a) => a.status === "closed") ??
    null
  );
}

/**
 * Açık artırmanın durumu (shared `AuctionState`). En yüksek teklifin tutarı herkese görünür, kimin
 * verdiği gizlidir: `leading` yalnızca soran kulübün kendisi için hesaplanır, `winnerClubId` oyuncu
 * satılınca dolar. Potansiyel aralığı soranın hocasına göredir (`view`).
 *
 * Süresi dolan ama henüz kesinleştirilmemiş oyuncu (iş dakikada bir çalışır) sonucuyla gösterilir:
 * teklif varsa satılmış, yoksa satılmamış. Parası kesinleşene kadar blokede kalır.
 */
export async function auctionState(
  db: Db,
  clubId: string | null,
  view: PotentialView,
  now: Date,
): Promise<AuctionState> {
  const auction = await currentAuction(db);
  const lotRows =
    auction && auction.status !== "scheduled"
      ? await db
          .select({ lot: auctionLots, player: players })
          .from(auctionLots)
          .innerJoin(players, eq(players.id, auctionLots.playerId))
          .where(eq(auctionLots.auctionId, auction.id))
          .orderBy(desc(auctionLots.basePrice), asc(auctionLots.id))
      : [];
  const bidRows = lotRows.length
    ? await db
        .select({ lotId: bids.lotId, clubId: bids.clubId, amount: bids.amount })
        .from(bids)
        .where(
          inArray(
            bids.lotId,
            lotRows.map((r) => r.lot.id),
          ),
        )
        .orderBy(desc(bids.amount), asc(bids.createdAt))
    : [];
  // Sıra tutara göre azalan: her oyuncunun ilk satırı en yüksek tekliftir.
  const top = new Map<string, { clubId: string; amount: number }>();
  const counts = new Map<string, number>();
  for (const b of bidRows) {
    if (!top.has(b.lotId)) top.set(b.lotId, b);
    counts.set(b.lotId, (counts.get(b.lotId) ?? 0) + 1);
  }

  let blocked = 0;
  let leadingCount = 0;
  let leadingWages = 0;
  const lots = lotRows.map(({ lot, player }) => {
    const highest = top.get(lot.id) ?? null;
    const mine = clubId !== null && highest?.clubId === clubId;
    // Kesinleşmemiş her oyuncuda öndeki teklif blokedir (süresi dolmuş olsa bile).
    if (lot.status === "open" && mine && highest) {
      blocked += highest.amount;
      leadingCount++;
      leadingWages += lot.salary;
    }
    const ended = lot.endsAt.getTime() <= now.getTime();
    const status = lot.status === "open" && ended ? (highest ? "sold" : "unsold") : lot.status;
    return {
      id: lot.id,
      player: rowToPublic(player, view),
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
      sellerClubId: lot.sellerClubId,
    };
  });

  let finance: AuctionFinance | null = null;
  if (clubId) {
    const [club] = await db
      .select({ budget: clubs.budget })
      .from(clubs)
      .where(eq(clubs.id, clubId));
    const squad = await db
      .select({ squad: players.squad, salary: players.salary })
      .from(players)
      .where(eq(players.clubId, clubId));
    const budget = Math.max(0, club?.budget ?? 0);
    finance = {
      clubId,
      budget,
      blocked,
      available: Math.max(0, budget - blocked),
      squadCount: squad.filter((p) => p.squad === "first").length,
      leadingCount,
      squadMax: await getSetting(db, "league.squadMax"),
      wageTotal: squad.reduce((s, p) => s + p.salary, 0),
      leadingWages,
      wageCap: wageCap(
        await getSetting(db, "economy.leagueSharePerClub"),
        await getSetting(db, "economy.wageCapMultiple"),
      ),
    };
  }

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
    finance,
    serverTime: now.toISOString(),
  };
}

const bidError = (code: (typeof BID_ERROR_CODES)[number], message: string, details?: unknown) =>
  new HttpError(409, code, message, details);

/**
 * Teklif (GAME_DESIGN › Transfer: açık artırma):
 * - en az taban fiyat ya da en yüksek teklifin %5 fazlası (shared `minNextBid`);
 * - **bloke:** öndeki tekliflerin toplamı kullanılabilir bütçeden düşer; teklif geçilince kendiliğinden
 *   serbest kalır (bloke ayrı yazılmaz, her zaman öndeki tekliflerden hesaplanır);
 * - kadro + önde olunan oyuncular `league.squadMax`'i, maaşlar tavanı geçemez;
 * - **son dakika koruması:** bitişe `auction.extensionMinutes`'ten az kala gelen teklif, o oyuncunun
 *   süresini şu andan itibaren o kadar uzatır.
 *
 * Önce kulübün, sonra oyuncunun satırı kilitlenir: aynı kulübün iki teklifi ve aynı oyuncuya iki
 * teklif sıraya girer, kimse olmayan parayı harcayamaz.
 */
export async function placeBid(
  db: Db,
  bid: { clubId: string; lotId: string; amount: number; view: PotentialView; now: Date },
): Promise<{ lot: AuctionState["lots"][number]; finance: AuctionFinance }> {
  const { clubId, lotId, amount, view, now } = bid;
  const extension = (await getSetting(db, "auction.extensionMinutes")) * 60_000;
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx.execute(sql`select id from clubs where id = ${clubId} for update`);
    await tx.execute(sql`select id from auction_lots where id = ${lotId} for update`);
    const [row] = await tx.select().from(auctionLots).where(eq(auctionLots.id, lotId));
    if (!row) throw new HttpError(404, "not_found", "Oyuncu havuzda yok");

    const before = await auctionState(tx, clubId, view, now);
    const lot = before.lots.find((l) => l.id === lotId);
    const finance = before.finance!;
    if (!lot || before.auction?.status !== "open" || lot.status !== "open") {
      throw bidError("auction_closed", "Bu oyuncunun süresi doldu");
    }
    if (lot.sellerClubId === clubId) {
      throw bidError("own_player", "Kendi oyuncuna teklif veremezsin");
    }
    if (lot.leading) throw bidError("already_leading", "En yüksek teklif zaten senin");
    if (amount < lot.minNextBid) {
      throw bidError("bid_too_low", "Teklif çok düşük", { minNextBid: lot.minNextBid });
    }
    if (amount > finance.available) {
      throw bidError("insufficient_funds", "Kullanılabilir bütçe yetmiyor");
    }
    if (finance.squadCount + finance.leadingCount + 1 > finance.squadMax) {
      throw bidError("squad_full", "Kadro dolu");
    }
    if (finance.wageTotal + finance.leadingWages + lot.salary > finance.wageCap) {
      throw bidError("wage_cap_exceeded", "Maaş tavanı aşılıyor");
    }

    await tx.insert(bids).values({ lotId, clubId, amount, createdAt: now });
    if (row.endsAt.getTime() - now.getTime() < extension) {
      await tx
        .update(auctionLots)
        .set({ endsAt: new Date(now.getTime() + extension) })
        .where(eq(auctionLots.id, lotId));
    }
    const after = await auctionState(tx, clubId, view, now);
    return { lot: after.lots.find((l) => l.id === lotId)!, finance: after.finance! };
  });
}

export interface ClosedAuction {
  season: number;
  kind: Auction["kind"];
  sold: number;
  unsold: number;
}

/** Kulüpte kullanılmayan en küçük forma numarası. */
async function freeShirtNumber(tx: Db, clubId: string): Promise<number | null> {
  const rows = await tx
    .select({ n: players.shirtNumber })
    .from(players)
    .where(eq(players.clubId, clubId));
  const used = new Set(rows.map((r) => r.n));
  for (let n = 1; n <= 99; n++) if (!used.has(n)) return n;
  return null;
}

/**
 * Süresi dolan oyuncuları kesinleştirir ve biten dönemi kapatır (maç günü işi her dakika çağırır):
 * - teklif alan oyuncu en yüksek teklifi verenin A takımına geçer; maaşı ve sözleşmesi yazılır
 *   (sözleşme dönemin sezonundan başlar), bedeli kulübün bütçesinden `transferPurchase` olarak düşer;
 * - teklif almayan oyuncu `unsold` olur;
 * - bütün oyuncuları kesinleşen ve süresi dolan dönem kapanır: satışlar işlem kaydına yazılır,
 *   ligin havuza çıkardığı ve teklif almayan oyuncular silinir.
 */
export async function settleAuctions(db: Db, now: Date): Promise<ClosedAuction[]> {
  const due = await db
    .select({ id: auctionLots.id })
    .from(auctionLots)
    .where(and(eq(auctionLots.status, "open"), lte(auctionLots.endsAt, now)))
    .orderBy(asc(auctionLots.endsAt), asc(auctionLots.id));
  for (const { id } of due) {
    await db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      await tx.execute(sql`select id from auction_lots where id = ${id} for update`);
      const [lot] = await tx.select().from(auctionLots).where(eq(auctionLots.id, id));
      // Bu arada gelen bir teklif süreyi uzatmış olabilir.
      if (!lot || lot.status !== "open" || lot.endsAt.getTime() > now.getTime()) return;
      const [winner] = await tx
        .select({ clubId: bids.clubId, amount: bids.amount })
        .from(bids)
        .where(eq(bids.lotId, id))
        .orderBy(desc(bids.amount), asc(bids.createdAt))
        .limit(1);
      if (!winner) {
        await tx.update(auctionLots).set({ status: "unsold" }).where(eq(auctionLots.id, id));
        return;
      }
      const [auction] = await tx.select().from(auctions).where(eq(auctions.id, lot.auctionId));
      const [player] = await tx.select().from(players).where(eq(players.id, lot.playerId));
      if (!auction || !player) throw new Error(`Açık artırma kaydı eksik: ${id}`);
      await tx
        .update(players)
        .set({
          clubId: winner.clubId,
          squad: "first",
          shirtNumber: await freeShirtNumber(tx, winner.clubId),
          salary: lot.salary,
          contractUntilSeason: auction.season + lot.contractSeasons - 1,
          updatedAt: now,
        })
        .where(eq(players.id, player.id));
      await addTransaction(tx, {
        clubId: winner.clubId,
        amount: -winner.amount,
        kind: "transferPurchase",
        description: `Transfer: ${player.firstName} ${player.lastName}`,
        season: auction.season,
        reference: lot.id,
        at: now,
      });
      await tx
        .update(auctionLots)
        .set({ status: "sold", winnerClubId: winner.clubId })
        .where(eq(auctionLots.id, id));
    });
  }

  // Süresi dolan ve açık oyuncusu kalmayan dönem kapanır.
  const open = await db
    .select()
    .from(auctions)
    .where(and(eq(auctions.status, "open"), lte(auctions.endsAt, now)));
  const closed: ClosedAuction[] = [];
  for (const candidate of open) {
    const result = await db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      await tx.execute(sql`select pg_advisory_xact_lock(${AUCTION_LOCK})`);
      const [auction] = await tx.select().from(auctions).where(eq(auctions.id, candidate.id));
      if (!auction || auction.status !== "open") return null;
      const lots = await tx
        .select({
          status: auctionLots.status,
          winner: clubs.name,
          firstName: players.firstName,
          lastName: players.lastName,
          lotId: auctionLots.id,
        })
        .from(auctionLots)
        .innerJoin(players, eq(players.id, auctionLots.playerId))
        .leftJoin(clubs, eq(clubs.id, auctionLots.winnerClubId))
        .where(eq(auctionLots.auctionId, auction.id))
        .orderBy(asc(auctionLots.id));
      if (lots.some((l) => l.status === "open")) return null;
      const prices = new Map(
        (
          await tx
            .select({ lotId: bids.lotId, amount: sql<number>`max(${bids.amount})::float` })
            .from(bids)
            .innerJoin(auctionLots, eq(auctionLots.id, bids.lotId))
            .where(eq(auctionLots.auctionId, auction.id))
            .groupBy(bids.lotId)
        ).map((b) => [b.lotId, b.amount]),
      );
      const sales = lots
        .filter((l) => l.status === "sold")
        .map((l) => ({
          player: `${l.firstName} ${l.lastName}`,
          club: l.winner,
          amount: prices.get(l.lotId) ?? 0,
        }))
        .sort((a, b) => b.amount - a.amount);
      await tx.update(auctions).set({ status: "closed" }).where(eq(auctions.id, auction.id));
      // Ligin havuza çıkardığı ve teklif almayan oyuncular ligden silinir (GAME_DESIGN › Oyuncu
      // satma ve bırakma); kayıtları da (hiç oynamadılar) birlikte gider.
      const leftovers = await tx
        .select({ playerId: auctionLots.playerId })
        .from(auctionLots)
        .where(
          and(
            eq(auctionLots.auctionId, auction.id),
            eq(auctionLots.status, "unsold"),
            isNull(auctionLots.sellerClubId),
          ),
        );
      if (leftovers.length > 0) {
        await tx.delete(players).where(
          and(
            inArray(
              players.id,
              leftovers.map((l) => l.playerId),
            ),
            isNull(players.clubId),
          ),
        );
      }
      const summary = {
        season: auction.season,
        kind: auction.kind,
        sold: sales.length,
        unsold: lots.length - sales.length,
      };
      await writeAudit(tx, {
        actor: null,
        action: "auction.close",
        target: `${auction.season}:${auction.kind}`,
        after: { ...summary, total: sales.reduce((s, x) => s + x.amount, 0), sales },
      });
      return summary;
    });
    if (result) closed.push(result);
  }
  return closed;
}
