import {
  TRANSFERS_PAGE_DEFAULT,
  dealFee,
  type Transfer,
  type TransfersPage,
  type TransfersQuery,
} from "@kagz/shared";
import { and, asc, desc, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { auctionLots, auctions, bids, clubs, players, tradePlayers, trades } from "../db/schema";

/**
 * Son transferler (kullanıcı isteği, 2026-12-10; GAME_DESIGN › Son transferler ve oyuncu değer
 * sıralaması). Ayrı bir kayıt tutulmaz: satılan açık artırma lotlarından ve kabul edilen
 * takaslardan (takas, doğrudan satış, kiralama) okunur; böylece özellikten önceki transferler de
 * görünür. Hepsi açık bilgidir (açık artırma bitince kimin kaça aldığı; gerçekleşen takasın
 * kulüpleri, oyuncuları ve parası).
 */

/** Sıralanmamış satır: oyuncu ve kulüp adları sonradan eklenir. */
type Row = Omit<Transfer, "player" | "fromClubName" | "toClubName" | "at"> & {
  at: Date;
  playerId: string;
};

const count = sql<number>`count(*)::int`;

/** Satılan lotlar: en yeni `take` satır ve süzgece uyan toplam. */
async function auctionRows(db: Db, clubId: string | undefined, take: number) {
  const where = and(
    eq(auctionLots.status, "sold"),
    isNotNull(auctionLots.winnerClubId),
    clubId
      ? or(eq(auctionLots.winnerClubId, clubId), eq(auctionLots.sellerClubId, clubId))
      : undefined,
  );
  const sold = await db
    .select({
      lotId: auctionLots.id,
      playerId: auctionLots.playerId,
      sellerClubId: auctionLots.sellerClubId,
      origin: auctionLots.origin,
      buyerClubId: auctionLots.winnerClubId,
      basePrice: auctionLots.basePrice,
      at: auctionLots.endsAt,
      season: auctions.season,
      // Kazanan teklif en yüksek tekliftir.
      price: sql<number>`coalesce(max(${bids.amount}), ${auctionLots.basePrice})::float8`,
    })
    .from(auctionLots)
    .innerJoin(auctions, eq(auctions.id, auctionLots.auctionId))
    .leftJoin(bids, eq(bids.lotId, auctionLots.id))
    .where(where)
    .groupBy(auctionLots.id, auctions.season)
    .orderBy(desc(auctionLots.endsAt), asc(auctionLots.id))
    .limit(take);
  const [total] = await db.select({ n: count }).from(auctionLots).where(where);
  const rows = sold.map((l): Row => {
    // Ligin ürettiği oyuncu havuzdan, serbest oyuncu serbestten gelir; kulübün koyduğu (ve 21 yaş
    // kuralıyla kulübü adına çıkan) oyuncu kulübünden. Kulüp artık yoksa serbest sayılır.
    const fromClub = l.origin !== "league" && l.origin !== "free" && l.sellerClubId !== null;
    return {
      id: `auction:${l.lotId}`,
      dealId: `auction:${l.lotId}`,
      kind: "auction",
      at: l.at,
      season: l.season,
      playerId: l.playerId,
      source: fromClub ? "club" : l.origin === "league" ? "league" : "free",
      fromClubId: fromClub ? l.sellerClubId : null,
      toClubId: l.buyerClubId!,
      fee: l.price,
      dealMoney: null,
      valueThen: l.basePrice,
    };
  });
  return { rows, total: total?.n ?? 0 };
}

/** Kabul edilen takasların oyuncuları: en yeni `take` satır ve süzgece uyan toplam. */
async function tradeRows(db: Db, clubId: string | undefined, take: number) {
  const where = and(
    eq(trades.status, "accepted"),
    isNotNull(trades.respondedAt),
    clubId ? or(eq(trades.proposerClubId, clubId), eq(trades.receiverClubId, clubId)) : undefined,
  );
  const moved = await db
    .select({
      tradeId: trades.id,
      kind: trades.kind,
      money: trades.money,
      moneyPayer: trades.moneyPayer,
      proposerClubId: trades.proposerClubId,
      receiverClubId: trades.receiverClubId,
      at: trades.respondedAt,
      season: auctions.season,
      playerId: tradePlayers.playerId,
      fromClubId: tradePlayers.fromClubId,
      basePrice: tradePlayers.basePrice,
    })
    .from(tradePlayers)
    .innerJoin(trades, eq(trades.id, tradePlayers.tradeId))
    .innerJoin(auctions, eq(auctions.id, trades.auctionId))
    .where(where)
    .orderBy(desc(trades.respondedAt), asc(trades.id), asc(tradePlayers.playerId))
    .limit(take);
  const [total] = await db
    .select({ n: count })
    .from(tradePlayers)
    .innerJoin(trades, eq(trades.id, tradePlayers.tradeId))
    .where(where);

  // Anlaşma başına: kaç oyuncu ve kaç taraf oyuncu verdi (bir taraf: satış; iki taraf: takas).
  const tradeIds = [...new Set(moved.map((m) => m.tradeId))];
  const sides = tradeIds.length
    ? await db
        .select({ tradeId: tradePlayers.tradeId, fromClubId: tradePlayers.fromClubId, n: count })
        .from(tradePlayers)
        .where(inArray(tradePlayers.tradeId, tradeIds))
        .groupBy(tradePlayers.tradeId, tradePlayers.fromClubId)
    : [];
  const deal = (tradeId: string) => {
    const own = sides.filter((s) => s.tradeId === tradeId);
    return { players: own.reduce((sum, s) => sum + s.n, 0), givers: own.length };
  };

  const rows = moved.map((m): Row => {
    const { players: playerCount, givers } = deal(m.tradeId);
    const toClubId = m.fromClubId === m.proposerClubId ? m.receiverClubId : m.proposerClubId;
    const payerClubId =
      m.money > 0 && m.moneyPayer
        ? m.moneyPayer === "proposer"
          ? m.proposerClubId
          : m.receiverClubId
        : null;
    return {
      id: `trade:${m.tradeId}:${m.playerId}`,
      dealId: `trade:${m.tradeId}`,
      kind: m.kind === "loan" ? "loan" : givers > 1 ? "trade" : "sale",
      at: m.at!,
      season: m.season,
      playerId: m.playerId,
      source: "club",
      fromClubId: m.fromClubId,
      toClubId,
      ...dealFee({ playerCount, money: m.money, payerClubId, toClubId }),
      valueThen: m.basePrice,
    };
  });
  return { rows, total: total?.n ?? 0 };
}

/**
 * Son transferler, en yeniden eskiye (aynı anda olanlar satır kimliğine göre, kararlı). İki
 * kaynaktan da sayfanın sonuna kadar satır alınır, birleştirilip sayfa kesilir.
 */
export async function recentTransfers(db: Db, query: TransfersQuery): Promise<TransfersPage> {
  const offset = query.offset ?? 0;
  const limit = query.limit ?? TRANSFERS_PAGE_DEFAULT;
  const [auction, trade] = [
    await auctionRows(db, query.clubId, offset + limit),
    await tradeRows(db, query.clubId, offset + limit),
  ];
  const page = [...auction.rows, ...trade.rows]
    .sort((a, b) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(offset, offset + limit);

  const playerIds = [...new Set(page.map((r) => r.playerId))];
  const people = new Map(
    (playerIds.length
      ? await db
          .select({
            id: players.id,
            firstName: players.firstName,
            lastName: players.lastName,
            position: players.position,
            age: players.age,
          })
          .from(players)
          .where(inArray(players.id, playerIds))
      : []
    ).map((p) => [p.id, p]),
  );
  // Çöpteki kulüp de adıyla görünür (transfer geçmişte kaldı).
  const clubNames = new Map(
    (await db.select({ id: clubs.id, name: clubs.name }).from(clubs)).map((c) => [c.id, c.name]),
  );

  const transfers = page.flatMap(({ playerId, at, ...row }): Transfer[] => {
    const player = people.get(playerId);
    const toClubName = clubNames.get(row.toClubId);
    if (!player || toClubName === undefined) return [];
    return [
      {
        ...row,
        at: at.toISOString(),
        player: {
          playerId,
          name: `${player.firstName} ${player.lastName}`,
          position: player.position,
          age: player.age,
        },
        fromClubName: row.fromClubId ? (clubNames.get(row.fromClubId) ?? null) : null,
        toClubName,
      },
    ];
  });
  return { transfers, total: auction.total + trade.total };
}
