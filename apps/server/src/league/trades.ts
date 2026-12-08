import {
  tradeSideValue,
  tradeValueGapOk,
  type ClubTrades,
  type ProposeTradeBody,
  type Trade,
  type TradeBoard,
  type TradeBoardPlayer,
  type TradeErrorCode,
  type TradeKind,
  type TradeMoney,
  type TradeRules,
  type TradeSide,
  type TradeStatus,
  type TradeWindow,
} from "@kagz/shared";
import { and, asc, desc, eq, gt, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { activeClub } from "../db/active-clubs";
import type { Db } from "../db/client";
import { auctions, clubs, news, players, tradePlayers, trades } from "../db/schema";
import { isOnLoan, loanBlock, loanSalary } from "../domain/player-loans";
import { rowToPublic } from "../domain/players";
import type { PotentialView } from "../domain/potential";
import { basePrice, contractSeasonsLeft } from "../domain/pricing";
import { forbidden, HttpError, notFound } from "../http/errors";
import { queueClubEmails } from "../mail/notifications";
import { getSetting } from "../settings/service";
import { freeShirtNumber, listedPlayerIds, pricingRules } from "./auction";
import { SYSTEM_NEWS_AUTHOR } from "./big-moments";
import { seasonState } from "./contracts";
import { addTransaction, auctionFinance } from "./finance";
import { transferBanned } from "./loans";
import { activeLoans, loanCounts, loanRules, loanSeason, startLoan } from "./player-loans";
import { playingTimeRequestsOf, withPlayingTime } from "./playing-time";
import { dropFromTactic } from "./squad-tactic";

/**
 * Takas ve doğrudan satış (GAME_DESIGN › Takas ve doğrudan satış; shared `trade.ts`).
 *
 * Bekleyen teklif okunurken süresi dolduysa ya da gönderildiği transfer dönemi artık açık değilse
 * `expired`, oyunculardan biri kulübünün A takımından ayrıldıysa `cancelled` sayılır; satır
 * `pending` kalır (ayrı bir temizlik işi yok). Kabul edilen takas, oyuncuların diğer bekleyen
 * tekliflerini kalıcı olarak `cancelled` yapar.
 *
 * Kiralama (`trades.kind = 'loan'`; GAME_DESIGN › Kiralık oyuncu) aynı akıştan geçer: oyuncular tek
 * yönde gider (A takım ya da PAF), adalet sınırı aranmaz, kabulde oyuncu kiralayanın A takımına
 * geçer ve `player-loans.ts` kiralamayı kaydeder (sezon sonunda geri döner).
 */

type TradeRow = typeof trades.$inferSelect;
type PlayerRow = typeof players.$inferSelect;
type AuctionRow = typeof auctions.$inferSelect;

const HOUR_MS = 3_600_000;

const tradeError = (code: TradeErrorCode, message: string, details?: unknown) =>
  new HttpError(409, code, message, details);

/** Takas penceresi: açık transfer dönemi. Admin dönemi erken kapattıysa takas kapanır. */
async function openWindow(db: Db): Promise<AuctionRow | null> {
  const [row] = await db
    .select()
    .from(auctions)
    .where(and(eq(auctions.status, "open"), isNull(auctions.closedEarlyAt)))
    .orderBy(asc(auctions.startsAt))
    .limit(1);
  return row ?? null;
}

const windowView = (auction: AuctionRow | null): TradeWindow => ({
  open: auction !== null,
  endsAt: auction ? auction.endsAt.toISOString() : null,
});

async function tradeRules(db: Db): Promise<TradeRules> {
  return {
    maxValueGap: await getSetting(db, "trade.maxValueGap"),
    maxOpen: await getSetting(db, "trade.maxOpen"),
    ttlHours: await getSetting(db, "trade.ttlHours"),
    squadMin: await getSetting(db, "league.squadMin"),
    squadMax: await getSetting(db, "league.squadMax"),
    loan: await loanRules(db),
  };
}

/** Kulüpleri id sırasıyla kilitler: iki kulübün eşzamanlı işlemleri kilitlenmeden sıraya girer. */
async function lockClubs(tx: Db, ids: readonly string[]) {
  const sorted = [...new Set(ids)].sort();
  for (const id of sorted) await tx.execute(sql`select id from clubs where id = ${id} for update`);
}

/** Takas yapabilen kulüp: ligde (çöpte değil), menajerli, bot değil. */
async function tradingClub(db: Db, clubId: string) {
  const [club] = await db
    .select({ id: clubs.id, name: clubs.name, budget: clubs.budget })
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

const moneyOf = (row: TradeRow): TradeMoney | null =>
  row.money > 0 && row.moneyPayer ? { amount: row.money, payer: row.moneyPayer } : null;

/** Bekleyen teklifin okunduğu andaki durumu (bkz. dosya başı). */
function effectiveStatus(
  row: TradeRow,
  window: AuctionRow | null,
  playersInPlace: boolean,
  now: Date,
): TradeStatus {
  if (row.status !== "pending") return row.status;
  if (row.expiresAt.getTime() <= now.getTime() || window?.id !== row.auctionId) return "expired";
  if (!playersInPlace) return "cancelled";
  return "pending";
}

/** Tekliflerin istemci görünümü (oyuncular güncel kayıtlarıyla, potansiyel soranın hocasına göre). */
async function tradeViews(
  db: Db,
  rows: readonly TradeRow[],
  view: PotentialView,
  now: Date,
): Promise<Trade[]> {
  if (rows.length === 0) return [];
  const window = await openWindow(db);
  const state = await seasonState(db);
  const pricing = rows.some((r) => r.kind === "loan") ? await pricingRules(db) : null;
  const items = await db
    .select({ item: tradePlayers, player: players })
    .from(tradePlayers)
    .innerJoin(players, eq(players.id, tradePlayers.playerId))
    .where(
      inArray(
        tradePlayers.tradeId,
        rows.map((r) => r.id),
      ),
    )
    .orderBy(desc(tradePlayers.basePrice), asc(players.lastName));
  const byTrade = new Map<string, typeof items>();
  for (const it of items) {
    const list = byTrade.get(it.item.tradeId) ?? [];
    list.push(it);
    byTrade.set(it.item.tradeId, list);
  }
  return rows.map((row) => {
    const list = byTrade.get(row.id) ?? [];
    const loan = row.kind === "loan";
    // Kiralamada PAF oyuncusu da olur; kiralık oynayan oyuncu hiçbir teklifte yerinde sayılmaz.
    const inPlace = list.every(
      ({ item, player }) =>
        player.clubId === item.fromClubId &&
        !isOnLoan(player) &&
        (loan || player.squad === "first"),
    );
    const side = (clubId: string) =>
      list
        .filter(({ item }) => item.fromClubId === clubId)
        .map(({ item, player }) => ({
          player: rowToPublic(player, view),
          basePrice: item.basePrice,
          salary: loan && pricing ? loanSalary(player, pricing) : player.salary,
          contractSeasonsLeft: Math.min(
            5,
            contractSeasonsLeft(player.contractUntilSeason, state.season, state.ended),
          ),
        }));
    return {
      id: row.id,
      ...(loan ? { kind: "loan" as const } : {}),
      proposerClubId: row.proposerClubId,
      receiverClubId: row.receiverClubId,
      proposerPlayers: side(row.proposerClubId),
      receiverPlayers: side(row.receiverClubId),
      money: moneyOf(row),
      values: { proposer: row.proposerValue, receiver: row.receiverValue },
      status: effectiveStatus(row, window, inPlace, now),
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      respondedAt: row.respondedAt ? row.respondedAt.toISOString() : null,
    };
  });
}

async function tradeView(db: Db, row: TradeRow, view: PotentialView, now: Date): Promise<Trade> {
  return (await tradeViews(db, [row], view, now))[0]!;
}

/** Kulübün gelen ve giden teklifleri (yeniden eskiye, son 50). */
export async function clubTrades(
  db: Db,
  clubId: string,
  view: PotentialView,
  now: Date,
): Promise<ClubTrades> {
  const rows = await db
    .select()
    .from(trades)
    .where(or(eq(trades.proposerClubId, clubId), eq(trades.receiverClubId, clubId)))
    .orderBy(desc(trades.createdAt), desc(trades.id))
    .limit(50);
  return {
    trades: await tradeViews(db, rows, view, now),
    window: windowView(await openWindow(db)),
    rules: await tradeRules(db),
    loans: await activeLoans(db, clubId, view),
  };
}

/** Kulübün açık (süresi dolmamış, bu dönemdeki) giden teklif sayısı. */
async function openCount(db: Db, clubId: string, window: AuctionRow | null, now: Date) {
  if (!window) return 0;
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(trades)
    .where(
      and(
        eq(trades.proposerClubId, clubId),
        eq(trades.status, "pending"),
        eq(trades.auctionId, window.id),
        gt(trades.expiresAt, now),
      ),
    );
  return row?.n ?? 0;
}

/** Kulübün A takımı (MY'ye göre). */
async function firstSquad(db: Db, clubId: string): Promise<PlayerRow[]> {
  return db
    .select()
    .from(players)
    .where(and(eq(players.clubId, clubId), eq(players.squad, "first")))
    .orderBy(desc(players.currentAbility), asc(players.lastName));
}

/** Teklif hazırlama ekranı (shared `TradeBoard`). */
export async function tradeBoard(
  db: Db,
  input: { clubId: string; partnerClubId: string; view: PotentialView; now: Date },
): Promise<TradeBoard> {
  const { clubId, partnerClubId, view, now } = input;
  const partner = partnerClubId === clubId ? null : await tradingClub(db, partnerClubId);
  if (!partner) throw tradeError("invalid_partner", "Bu kulüple takas yapılamaz");
  const window = await openWindow(db);
  const pricing = await pricingRules(db);
  const rules = await tradeRules(db);
  const loanCtx = { maxAge: rules.loan!.maxAge, season: await loanSeason(db, window) };
  // Kulübün tahtası: A takım (takas ve kiralama), PAF (yalnızca kiralama) ve süren kiralamalar.
  const boardSide = async (id: string, own: boolean) => {
    const listed = await listedPlayerIds(db, id);
    const squad = await db
      .select()
      .from(players)
      .where(eq(players.clubId, id))
      .orderBy(desc(players.currentAbility), asc(players.lastName));
    // "Süre istiyor" etiketi takas tahtasında öne çıkar (GAME_DESIGN › Süre isteyen oyuncu).
    const wantsTime = await playingTimeRequestsOf(
      db,
      squad.map((p) => p.id),
      now,
    );
    const boardPlayer = (p: PlayerRow): TradeBoardPlayer => ({
      player: withPlayingTime(rowToPublic(p, view), wantsTime),
      basePrice: basePrice(p.currentAbility, p.age, pricing),
      // PAF oyuncusunda (sözleşmesiz) kiralayanın ödeyeceği maaş.
      salary: own ? loanSalary(p, pricing) : null,
      listed: listed.has(p.id),
      loanable: !listed.has(p.id) && loanBlock(p, loanCtx) === null,
    });
    const counts = await loanCounts(db, id);
    return {
      players: squad.filter((p) => p.squad === "first").map(boardPlayer),
      youthPlayers: squad.filter((p) => p.squad === "paf").map(boardPlayer),
      loanedIn: counts.in,
      loanedOut: counts.out,
    };
  };
  const finance = await auctionFinance(db, clubId);
  const partnerFinance = await auctionFinance(db, partnerClubId);
  return {
    window: windowView(window),
    rules,
    own: {
      clubId,
      ...(await boardSide(clubId, true)),
      available: finance.available,
      squadCount: finance.squadCount,
      leadingCount: finance.leadingCount,
      wageTotal: finance.wageTotal,
      leadingWages: finance.leadingWages,
      wageCap: finance.wageCap,
      openCount: await openCount(db, clubId, window, now),
    },
    partner: {
      clubId: partnerClubId,
      ...(await boardSide(partnerClubId, false)),
      // Herkese açık özet (GAME_DESIGN › Finans görünürlüğü): bloke ve kullanılabilir bütçe yok.
      budget: partnerFinance.budget,
      squadCount: partnerFinance.squadCount,
      wageTotal: partnerFinance.wageTotal,
      wageCap: partnerFinance.wageCap,
    },
  };
}

/**
 * Bir kulübün takastan sonraki durumu (GAME_DESIGN › Takas: kadro ve maaş): A takım
 * `league.squadMin`–`league.squadMax` arasında (havuza konanlar gitmiş, açık artırmada önde olunan
 * oyuncular gelmiş sayılır), maaş toplamı (önde olunan tekliflerin maaşlarıyla) tavanın altında,
 * ödenecek para kullanılabilir bütçenin içinde. Zaten sınırın dışındaki kulüp, durumunu
 * kötüleştirmeyen takası yapabilir.
 */
async function assertSide(
  tx: Db,
  side: {
    clubId: string;
    leaving: readonly PlayerRow[];
    arriving: readonly PlayerRow[];
    pays: number;
    rules: TradeRules;
  },
) {
  const { clubId, leaving, arriving, pays, rules } = side;
  // Kredi borcu transfer yasağı (GAME_DESIGN › Kredi): iki taraftan biri yasaklıysa takas olmaz.
  if (await transferBanned(tx, clubId)) {
    throw tradeError("transfer_ban", "Kulüp kredi borcu yüzünden transfer yasaklı", { clubId });
  }
  const finance = await auctionFinance(tx, clubId);
  const listed = await listedPlayerIds(tx, clubId);
  const listedFirst = (await firstSquad(tx, clubId)).filter((p) => listed.has(p.id)).length;
  // Gelen her oyuncu A takıma girer; gidenlerden yalnızca A takımdakiler kadroyu küçültür
  // (kiralamada PAF oyuncusu da gidebilir).
  const leavingFirst = leaving.filter((p) => p.squad === "first").length;
  const after = finance.squadCount - leavingFirst + arriving.length;
  if (
    (after + finance.leadingCount > rules.squadMax && arriving.length > leavingFirst) ||
    (after - listedFirst < rules.squadMin && leavingFirst > arriving.length)
  ) {
    throw tradeError("squad_size", "Takastan sonra kadro sınırların dışına çıkıyor", { clubId });
  }
  const outWages = leaving.reduce((s, p) => s + p.salary, 0);
  const inWages = arriving.reduce((s, p) => s + p.salary, 0);
  const wagesAfter = finance.wageTotal - outWages + inWages + finance.leadingWages;
  if (wagesAfter > finance.wageCap && inWages > outWages) {
    throw tradeError("wage_cap_exceeded", "Takastan sonra maaş tavanı aşılıyor", { clubId });
  }
  if (pays > finance.available) {
    throw tradeError("insufficient_funds", "Kullanılabilir bütçe yetmiyor", { clubId });
  }
}

/**
 * İstenen oyuncular kulübün A takımında mı (kiralamada PAF da olur), kiralık ya da havuzda değil mi.
 */
async function sidePlayers(
  tx: Db,
  clubId: string,
  ids: readonly string[],
  kind: TradeKind = "trade",
): Promise<PlayerRow[]> {
  if (ids.length === 0) return [];
  const rows = (
    await tx
      .select()
      .from(players)
      .where(and(inArray(players.id, [...ids]), eq(players.clubId, clubId)))
  ).filter((p) => kind === "loan" || p.squad === "first");
  if (rows.length !== ids.length) {
    throw tradeError(
      "player_unavailable",
      kind === "loan"
        ? "Oyunculardan biri o kulüpte değil"
        : "Oyunculardan biri o kulübün A takımında değil",
    );
  }
  // Kiralık oynayan oyuncu sahibinindir: takasa konamaz, yeniden kiralanamaz.
  if (rows.some(isOnLoan)) {
    throw tradeError("player_on_loan", "Kiralık oynayan oyuncu teklife konamaz");
  }
  const listed = await listedPlayerIds(tx, clubId);
  if (rows.some((p) => listed.has(p.id))) {
    throw tradeError("player_listed", "Havuza konmuş oyuncu teklife konamaz");
  }
  return rows;
}

const LOAN_BLOCK_MESSAGES = {
  player_on_loan: "Kiralık oynayan oyuncu teklife konamaz",
  loan_too_old: "Oyuncu kiralama için yaş sınırının üstünde",
  loan_contract_ending: "Sözleşmesi bu sezon biten oyuncu kiralanamaz",
} as const;

interface LoanTerms {
  ownerId: string;
  borrowerId: string;
  /** Kiralamanın bittiği sezon. */
  season: number;
  /** Kiralanan oyuncular; `salary` kiralayanın ödeyeceği maaştır (`loanSalary`). */
  borrowed: PlayerRow[];
}

/**
 * Kiralama teklifinin tarafları ve kuralları (GAME_DESIGN › Kiralık oyuncu): oyuncular tek yönde,
 * yaş sınırı içinde ve sözleşmesi kiralama sezonunda bitmiyor; iki kulüp de kiralama sınırının
 * (`loanPlayer.maxIn` / `maxOut`) içinde. Teklif gönderilirken ve kabul edilirken çağrılır.
 */
async function loanTerms(
  tx: Db,
  offer: {
    window: AuctionRow;
    proposerId: string;
    receiverId: string;
    fromProposer: readonly PlayerRow[];
    fromReceiver: readonly PlayerRow[];
    rules: TradeRules;
  },
): Promise<LoanTerms> {
  const { window, proposerId, receiverId, fromProposer, fromReceiver, rules } = offer;
  if (fromProposer.length > 0 && fromReceiver.length > 0) {
    throw tradeError("player_unavailable", "Kiralamada oyuncular tek yönde gider");
  }
  const lending = fromProposer.length > 0;
  const ownerId = lending ? proposerId : receiverId;
  const borrowerId = lending ? receiverId : proposerId;
  const list = lending ? fromProposer : fromReceiver;
  const limits = rules.loan ?? (await loanRules(tx));
  const season = await loanSeason(tx, window);
  for (const p of list) {
    const block = loanBlock(p, { maxAge: limits.maxAge, season });
    if (block) throw tradeError(block, LOAN_BLOCK_MESSAGES[block], { playerId: p.id });
  }
  if ((await loanCounts(tx, borrowerId)).in + list.length > limits.maxIn) {
    throw tradeError("loan_limit", "Kiralayan kulüp kiralama sınırına ulaştı", {
      clubId: borrowerId,
      side: "in",
    });
  }
  if ((await loanCounts(tx, ownerId)).out + list.length > limits.maxOut) {
    throw tradeError("loan_limit", "Kiraya veren kulüp kiralama sınırına ulaştı", {
      clubId: ownerId,
      side: "out",
    });
  }
  const pricing = await pricingRules(tx);
  return {
    ownerId,
    borrowerId,
    season,
    borrowed: list.map((p) => ({ ...p, salary: loanSalary(p, pricing) })),
  };
}

/** Teklif gönder (shared `proposeTrade`). */
export async function proposeTrade(
  db: Db,
  input: { clubId: string; body: ProposeTradeBody; view: PotentialView; now: Date },
): Promise<Trade> {
  const { clubId, body, view, now } = input;
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const receiverId = body.receiverClubId;
    await lockClubs(tx, [clubId, receiverId]);
    const window = await openWindow(tx);
    if (!window)
      throw tradeError("window_closed", "Takas yalnızca transfer dönemi açıkken yapılır");
    const proposer = await tradingClub(tx, clubId);
    const receiver = receiverId === clubId ? null : await tradingClub(tx, receiverId);
    if (!proposer || !receiver) throw tradeError("invalid_partner", "Bu kulüple takas yapılamaz");
    // Kredi borcu transfer yasağı (GAME_DESIGN › Kredi): yasaklı kulüp teklif gönderemez, ona da
    // teklif gönderilmez (kabulde `assertSide` yeniden denetler).
    for (const id of [clubId, receiverId]) {
      if (await transferBanned(tx, id)) {
        throw tradeError("transfer_ban", "Kulüp kredi borcu yüzünden transfer yasaklı", {
          clubId: id,
        });
      }
    }
    const rules = await tradeRules(tx);
    if ((await openCount(tx, clubId, window, now)) >= rules.maxOpen) {
      throw tradeError("too_many_open", "Açık teklif sınırına ulaştın");
    }

    const kind = body.kind ?? "trade";
    const offered = await sidePlayers(tx, clubId, body.offeredPlayerIds, kind);
    const requested = await sidePlayers(tx, receiverId, body.requestedPlayerIds, kind);
    const loan =
      kind === "loan"
        ? await loanTerms(tx, {
            window,
            proposerId: clubId,
            receiverId,
            fromProposer: offered,
            fromReceiver: requested,
            rules,
          })
        : null;
    const pricing = await pricingRules(tx);
    const priceOf = (p: PlayerRow) => basePrice(p.currentAbility, p.age, pricing);
    const money = body.money ?? null;
    // Kiralama bedelini kiralayan öder (gövde şeması da denetler).
    if (loan && money && (money.payer === "proposer" ? clubId : receiverId) !== loan.borrowerId) {
      throw new HttpError(400, "validation_error", "Kiralama bedelini kiralayan kulüp öder");
    }
    const values = {
      proposer: tradeSideValue("proposer", offered.map(priceOf), money),
      receiver: tradeSideValue("receiver", requested.map(priceOf), money),
    };
    // Kiralamada adalet sınırı yok: oyuncu geri döner, bedel isteğe bağlıdır.
    if (!loan && !tradeValueGapOk(values.proposer, values.receiver, rules.maxValueGap)) {
      throw tradeError("value_gap", "Değerler arasındaki fark çok büyük", {
        ...values,
        minRatio: 1 - rules.maxValueGap,
      });
    }
    // Gönderen kendi tarafı için kabuldeki denetimden şimdi de geçer.
    await assertSide(tx, {
      clubId,
      leaving: offered,
      arriving: loan?.borrowerId === clubId ? loan.borrowed : requested,
      pays: money?.payer === "proposer" ? money.amount : 0,
      rules,
    });

    const expiresAt = new Date(
      Math.min(now.getTime() + rules.ttlHours * HOUR_MS, window.endsAt.getTime()),
    );
    const [row] = await tx
      .insert(trades)
      .values({
        auctionId: window.id,
        proposerClubId: clubId,
        receiverClubId: receiverId,
        kind,
        money: money?.amount ?? 0,
        moneyPayer: money?.payer ?? null,
        proposerValue: values.proposer,
        receiverValue: values.receiver,
        expiresAt,
        createdAt: now,
      })
      .returning();
    const items = [
      ...offered.map((p) => ({ player: p, from: clubId })),
      ...requested.map((p) => ({ player: p, from: receiverId })),
    ];
    await tx.insert(tradePlayers).values(
      items.map(({ player, from }) => ({
        tradeId: row!.id,
        playerId: player.id,
        fromClubId: from,
        basePrice: priceOf(player),
      })),
    );
    const names = (list: PlayerRow[]) =>
      list.length ? list.map(fullName).join(", ") : "oyuncu yok";
    const whoPays = money?.payer === "proposer" ? `${proposer.name} öder` : "sen ödersin";
    await queueClubEmails(tx, [
      {
        clubId: receiverId,
        topic: "trade",
        key: `trade:${row!.id}:proposed`,
        title: `${proposer.name} ${loan ? "kiralama" : "takas"} teklif etti`,
        body: (loan
          ? [
              offered.length
                ? `Sezon sonuna kadar kiraya vermek istediği: ${names(offered)}.`
                : `Sezon sonuna kadar kiralamak istediği: ${names(requested)}.`,
              money ? `Kiralama bedeli: ${euros(money.amount)} (${whoPays}).` : null,
            ]
          : [
              `Verdiği: ${names(offered)}.`,
              `İstediği: ${names(requested)}.`,
              money ? `Para: ${euros(money.amount)} (${whoPays}).` : null,
            ]
        )
          .filter(Boolean)
          .join(" "),
        path: "/trades",
      },
    ]);
    return tradeView(tx, row!, view, now);
  });
}

/** Teklifi kilitler; kulüp teklifin tarafı değilse 404. */
async function lockTrade(tx: Db, tradeId: string, clubId: string): Promise<TradeRow> {
  const [row] = await tx.select().from(trades).where(eq(trades.id, tradeId)).for("update");
  if (!row || (row.proposerClubId !== clubId && row.receiverClubId !== clubId)) {
    throw notFound("Teklif");
  }
  return row;
}

/** Bekleyen ve süresi dolmamış mı (kabul, ret ve geri çekme için). */
function assertPending(row: TradeRow, now: Date) {
  if (row.status !== "pending" || row.expiresAt.getTime() <= now.getTime()) {
    throw tradeError("not_pending", "Bu teklif artık beklemede değil");
  }
}

const euros = (amount: number) =>
  amount >= 1_000_000
    ? `${(amount / 1_000_000).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} M €`
    : `${Math.round(amount / 1000).toLocaleString("tr-TR")} bin €`;

const fullName = (p: PlayerRow) => `${p.firstName} ${p.lastName}`;

/** Gelen teklifi kabul et: takas hemen gerçekleşir (shared `acceptTrade`). */
export async function acceptTrade(
  db: Db,
  input: { clubId: string; tradeId: string; view: PotentialView; now: Date },
): Promise<Trade> {
  const { clubId, tradeId, view, now } = input;
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const row = await lockTrade(tx, tradeId, clubId);
    if (row.receiverClubId !== clubId) throw forbidden("Teklifi yalnızca karşı taraf kabul eder");
    await lockClubs(tx, [row.proposerClubId, row.receiverClubId]);
    if (row.status !== "pending")
      throw tradeError("not_pending", "Bu teklif artık beklemede değil");
    const window = await openWindow(tx);
    if (!window || window.id !== row.auctionId) {
      throw tradeError("window_closed", "Takas yalnızca transfer dönemi açıkken yapılır");
    }
    assertPending(row, now);
    const proposer = await tradingClub(tx, row.proposerClubId);
    const receiver = await tradingClub(tx, row.receiverClubId);
    if (!proposer || !receiver) throw tradeError("invalid_partner", "Bu kulüple takas yapılamaz");

    const items = await tx.select().from(tradePlayers).where(eq(tradePlayers.tradeId, row.id));
    const idsFrom = (clubId: string) =>
      items.filter((i) => i.fromClubId === clubId).map((i) => i.playerId);
    const fromProposer = await sidePlayers(
      tx,
      row.proposerClubId,
      idsFrom(row.proposerClubId),
      row.kind,
    );
    const fromReceiver = await sidePlayers(
      tx,
      row.receiverClubId,
      idsFrom(row.receiverClubId),
      row.kind,
    );
    const rules = await tradeRules(tx);
    // Kiralama kuralları (yaş, sözleşme, sınırlar) kabulde yeniden denetlenir.
    const loan =
      row.kind === "loan"
        ? await loanTerms(tx, {
            window,
            proposerId: row.proposerClubId,
            receiverId: row.receiverClubId,
            fromProposer,
            fromReceiver,
            rules,
          })
        : null;
    // Kiralayan için gelen oyuncunun maaşı, ödeyeceği maaştır (sözleşmesiz PAF oyuncusunda formül).
    const arrivingAt = (clubId: string, list: PlayerRow[]) =>
      loan?.borrowerId === clubId ? loan.borrowed : list;
    const money = moneyOf(row);
    const pays = (side: TradeSide) => (money?.payer === side ? money.amount : 0);
    await assertSide(tx, {
      clubId: row.proposerClubId,
      leaving: fromProposer,
      arriving: arrivingAt(row.proposerClubId, fromReceiver),
      pays: pays("proposer"),
      rules,
    });
    await assertSide(tx, {
      clubId: row.receiverClubId,
      leaving: fromReceiver,
      arriving: arrivingAt(row.receiverClubId, fromProposer),
      pays: pays("receiver"),
      rules,
    });

    // Oyuncular sözleşmesiyle geçer: önce hepsi yeni kulübe (numarasız), sonra numara verilir
    // (eski numarası yeni kulüpte boşsa o, değilse en küçük boş numara). Kiralamada oyuncu
    // kiralayanın A takımına geçer ve kiralama kaydedilir (maaşı kiralayan öder).
    const moves = [
      ...fromProposer.map((p) => ({ player: p, from: row.proposerClubId, to: row.receiverClubId })),
      ...fromReceiver.map((p) => ({ player: p, from: row.receiverClubId, to: row.proposerClubId })),
    ];
    for (const { player, from, to } of moves) {
      await tx
        .update(players)
        .set({ clubId: to, squad: "first", shirtNumber: null, updatedAt: now })
        .where(eq(players.id, player.id));
      if (loan) {
        await startLoan(tx, {
          player,
          ownerClubId: from,
          borrowerClubId: to,
          season: loan.season,
          salary: loan.borrowed.find((b) => b.id === player.id)?.salary ?? player.salary,
          tradeId: row.id,
          now,
        });
      }
    }
    for (const { player, from, to } of moves) {
      const [taken] = player.shirtNumber
        ? await tx
            .select({ id: players.id })
            .from(players)
            .where(and(eq(players.clubId, to), eq(players.shirtNumber, player.shirtNumber)))
        : [];
      await tx
        .update(players)
        .set({
          shirtNumber:
            player.shirtNumber && !taken ? player.shirtNumber : await freeShirtNumber(tx, to),
        })
        .where(eq(players.id, player.id));
      await dropFromTactic(tx, from, player.id);
    }

    // Para kesintisiz geçer (kiralamada kiralama bedeli).
    if (money) {
      const payer = money.payer === "proposer" ? proposer : receiver;
      const payee = money.payer === "proposer" ? receiver : proposer;
      const what = loan ? "Kiralama" : "Takas";
      await addTransaction(tx, {
        clubId: payer.id,
        amount: -money.amount,
        kind: "transferPurchase",
        description: `${what}: ${payee.name}`,
        season: window.season,
        reference: row.id,
        at: now,
      });
      await addTransaction(tx, {
        clubId: payee.id,
        amount: money.amount,
        kind: "transferSale",
        description: `${what}: ${payer.name}`,
        season: window.season,
        reference: row.id,
        at: now,
      });
    }

    const [accepted] = await tx
      .update(trades)
      .set({ status: "accepted", respondedAt: now })
      .where(eq(trades.id, row.id))
      .returning();
    // Oyuncuların diğer bekleyen teklifleri düşer.
    const moved = moves.map((m) => m.player.id);
    const others = await tx
      .selectDistinct({ id: tradePlayers.tradeId })
      .from(tradePlayers)
      .where(and(inArray(tradePlayers.playerId, moved), ne(tradePlayers.tradeId, row.id)));
    if (others.length > 0) {
      await tx
        .update(trades)
        .set({ status: "cancelled", respondedAt: now })
        .where(
          and(
            inArray(
              trades.id,
              others.map((o) => o.id),
            ),
            eq(trades.status, "pending"),
          ),
        );
    }

    // Gerçekleşen takas haber akışına düşer (GAME_DESIGN › Takas: görünürlük).
    const line = (from: { name: string }, to: { name: string }, list: PlayerRow[]) =>
      list.length ? `${from.name} → ${to.name}: ${list.map(fullName).join(", ")}` : null;
    const body = [
      loan ? "Sezon sonuna kadar kiralık." : null,
      line(proposer, receiver, fromProposer),
      line(receiver, proposer, fromReceiver),
      money
        ? `${loan ? "Kiralama bedeli" : "Para"}: ${euros(money.amount)} (${(money.payer === "proposer" ? proposer : receiver).name} öder)`
        : null,
    ]
      .filter((l): l is string => l !== null)
      .join("\n");
    // Mesaj kutusu ve e-posta: gönderene kabul, iki kulübe kadro hareketi.
    const moveLine = (arriving: PlayerRow[], leaving: PlayerRow[]) =>
      (loan
        ? [
            arriving.length
              ? `Kiralık gelen: ${arriving.map(fullName).join(", ")} (sezon sonuna kadar; maaşını sen ödersin).`
              : null,
            leaving.length
              ? `Kiraya giden: ${leaving.map(fullName).join(", ")} (sezon sonunda döner).`
              : null,
          ]
        : [
            arriving.length ? `Gelen: ${arriving.map(fullName).join(", ")}.` : null,
            leaving.length ? `Giden: ${leaving.map(fullName).join(", ")}.` : null,
          ]
      )
        .filter(Boolean)
        .join(" ");
    const noun = loan ? "Kiralama" : "Takas";
    await queueClubEmails(tx, [
      {
        clubId: proposer.id,
        topic: "trade",
        key: `trade:${row.id}:accepted`,
        title: `${receiver.name} ${noun.toLocaleLowerCase("tr-TR")} teklifini kabul etti`,
        body: moveLine(fromReceiver, fromProposer),
        path: "/trades",
      },
      {
        clubId: proposer.id,
        topic: "squad",
        key: `trade:${row.id}:squad`,
        title: `${noun} tamam: ${receiver.name}`,
        body: moveLine(fromReceiver, fromProposer),
        path: "/club",
      },
      {
        clubId: receiver.id,
        topic: "squad",
        key: `trade:${row.id}:squad`,
        title: `${noun} tamam: ${proposer.name}`,
        body: moveLine(fromProposer, fromReceiver),
        path: "/club",
      },
    ]);

    await tx.insert(news).values({
      kind: "headline",
      title: `${loan ? "Kiralık" : "Takas"}: ${proposer.name} – ${receiver.name}`,
      body,
      author: SYSTEM_NEWS_AUTHOR,
      source: "system",
      clubIds: [proposer.id, receiver.id],
      playerIds: moved,
      createdAt: now,
    });
    return tradeView(tx, accepted!, view, now);
  });
}

/** Gelen teklifi reddet ya da gönderdiğin teklifi geri çek. */
export async function closeTrade(
  db: Db,
  input: {
    clubId: string;
    tradeId: string;
    action: "reject" | "withdraw";
    view: PotentialView;
    now: Date;
  },
): Promise<Trade> {
  const { clubId, tradeId, action, view, now } = input;
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const row = await lockTrade(tx, tradeId, clubId);
    if (action === "reject" && row.receiverClubId !== clubId) {
      throw forbidden("Teklifi yalnızca karşı taraf reddeder");
    }
    if (action === "withdraw" && row.proposerClubId !== clubId) {
      throw forbidden("Teklifi yalnızca gönderen geri çeker");
    }
    assertPending(row, now);
    if ((await openWindow(tx))?.id !== row.auctionId) {
      throw tradeError("not_pending", "Bu teklif artık beklemede değil");
    }
    const [updated] = await tx
      .update(trades)
      .set({ status: action === "reject" ? "rejected" : "withdrawn", respondedAt: now })
      .where(eq(trades.id, row.id))
      .returning();
    const [actor] = await tx.select({ name: clubs.name }).from(clubs).where(eq(clubs.id, clubId));
    const noun = row.kind === "loan" ? "kiralama" : "takas";
    await queueClubEmails(tx, [
      action === "reject"
        ? {
            clubId: row.proposerClubId,
            topic: "trade",
            key: `trade:${row.id}:rejected`,
            title: `${actor?.name ?? "Karşı taraf"} ${noun} teklifini reddetti`,
            body: "Teklifin reddedildi; oyuncular yerinde kaldı.",
            path: "/trades",
          }
        : {
            clubId: row.receiverClubId,
            topic: "trade",
            key: `trade:${row.id}:withdrawn`,
            title: `${actor?.name ?? "Gönderen"} ${noun} teklifini geri çekti`,
            body: `Sana gelen ${noun} teklifi artık geçerli değil.`,
            path: "/trades",
          },
    ]);
    return tradeView(tx, updated!, view, now);
  });
}
