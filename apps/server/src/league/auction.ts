import { randomBytes } from "node:crypto";
import { Rng, generateAuctionPool } from "@kagz/engine";
import { minNextBid, type Auction, type AuctionFinance, type AuctionState } from "@kagz/shared";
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
import { getSetting } from "../settings/service";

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

  const lots = lotRows.map(({ lot, player }) => {
    const highest = top.get(lot.id) ?? null;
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
      status: lot.status,
      leading: lot.status === "open" && clubId !== null && highest?.clubId === clubId,
      winnerClubId: lot.status === "sold" ? lot.winnerClubId : null,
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
    const leading = lots.filter((l) => l.leading);
    const budget = Math.max(0, club?.budget ?? 0);
    const blocked = leading.reduce((s, l) => s + (l.highestBid ?? 0), 0);
    finance = {
      clubId,
      budget,
      blocked,
      available: Math.max(0, budget - blocked),
      squadCount: squad.filter((p) => p.squad === "first").length,
      leadingCount: leading.length,
      squadMax: await getSetting(db, "league.squadMax"),
      wageTotal: squad.reduce((s, p) => s + p.salary, 0),
      leadingWages: leading.reduce((s, l) => s + l.salary, 0),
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
