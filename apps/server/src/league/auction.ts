import { leaguePortraits } from "../domain/portraits";
import { randomBytes } from "node:crypto";
import { Rng } from "@kagz/engine";
import {
  minNextBid,
  type Auction,
  type AuctionFinance,
  type AuctionState,
  type BID_ERROR_CODES,
  type LISTING_ERROR_CODES,
} from "@kagz/shared";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { inActiveClub } from "../db/active-clubs";
import { auctionLots, auctions, bids, clubs, players } from "../db/schema";
import { isOnLoan } from "../domain/player-loans";
import { rowToPublic } from "../domain/players";
import type { PotentialView } from "../domain/potential";
import {
  basePrice,
  contractSeasons,
  initialContractSeasons,
  saleProceeds,
  seasonSalary,
  type PricingRules,
} from "../domain/pricing";
import { HttpError } from "../http/errors";
import { money, queueClubEmails, queueOutbid } from "../mail/notifications";
import { getSetting } from "../settings/service";
import { insertPoolPlayers, leagueAbility } from "./auction-pool";
import {
  assignWavesByPosition,
  nextWave,
  poolPositions,
  waveCount,
  waveEndsAt,
  waveOf,
  waveOpensAt,
  waveRules,
} from "./auction-waves";
import { addTransaction, auctionFinance } from "./finance";
import { inInterim, viewAuction } from "./interim";
import { transferBanned } from "./loans";
import { dropFromTactic } from "./squad-tactic";
import { youthIntake } from "./youth";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** Aynı dönem iki kez açılmasın (transaction boyunca tutulan danışma kilidi). */
export const AUCTION_LOCK = 7_210_005;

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
 * A takımda olup sözleşmesi olmayan oyunculara maaş ve sözleşme yazar (MY ve yaşa göre; `season`
 * sözleşmenin ilk sezonudur). Sezon başlatılırken çağrılır: ilk sezonda bütün kadrolar, sonraki
 * sezonlarda yeni katılanlar (bot kadroları, PAF'tan gelenler, üretilen oyuncular) sözleşmelenir.
 * PAF oyuncusuna maaş ödenmez: A takıma alınınca sözleşmesi yazılır (bkz. `league/youth.ts`).
 */
export async function ensureContracts(tx: Db, season: number): Promise<number> {
  const rules = await pricingRules(tx);
  const rows = await tx
    .select({ id: players.id, age: players.age, currentAbility: players.currentAbility })
    .from(players)
    .where(
      and(
        isNotNull(players.clubId),
        isNull(players.contractUntilSeason),
        // Kiralık gelen sözleşmesiz PAF oyuncusu sahibinindir: kiralayan sözleşme yazmaz.
        isNull(players.loanFromClubId),
        eq(players.squad, "first"),
        inActiveClub(tx),
      ),
    );
  for (const p of rows) {
    await tx
      .update(players)
      .set({
        salary: seasonSalary(p.currentAbility, p.age, rules),
        contractUntilSeason: season + initialContractSeasons(p.age, rules, p.id) - 1,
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
 * İkisi de `auction.windowHours` sürer; oyuncular bu sürede dalgalar halinde çıkar (bkz.
 * `runDueAuctions`). `auction.enabled` kapalıysa hiçbir şey yazılmaz.
 *
 * @param dates Sezonun maç günleri, hafta sırasıyla.
 */
export async function scheduleAuctions(
  tx: Db,
  season: number,
  dates: readonly Date[],
  now: Date,
  /** Bu sezona zaten ait olan dönem türleri (sezon numarası yeniden kullanılırken): kurulmaz. */
  skip: readonly Auction["kind"][] = [],
): Promise<TransferWindow[]> {
  const first = dates[0];
  if (!first || !(await getSetting(tx, "auction.enabled"))) return [];
  const duration = (await waveRules(tx)).windowMs;
  const lead = (await getSetting(tx, "auction.summerOpensDaysBefore")) * DAY_MS;
  const window = (kind: Auction["kind"], startsAt: Date): TransferWindow => ({
    kind,
    startsAt,
    endsAt: new Date(startsAt.getTime() + duration),
  });

  const windows = [window("summer", new Date(Math.max(now.getTime(), first.getTime() - lead)))];
  const winter = await winterStart(tx, dates);
  if (winter) windows.push(window("winter", winter));
  const planned = windows.filter((w) => !skip.includes(w.kind));
  if (planned.length > 0) await tx.insert(auctions).values(planned.map((w) => ({ season, ...w })));
  return planned;
}

/** Kış döneminin açılışı: ilk yarının son maçından `auction.winterOpensAfterHours` sonra. */
async function winterStart(tx: Db, dates: readonly Date[]): Promise<Date | null> {
  const lastOfFirstHalf = dates[Math.floor(dates.length / 2) - 1];
  if (!lastOfFirstHalf || dates.length < 2) return null;
  const after = (await getSetting(tx, "auction.winterOpensAfterHours")) * HOUR_MS;
  return new Date(lastOfFirstHalf.getTime() + after);
}

/**
 * Fikstür yeniden çekilince (takım silme / geri alma) hafta sayısı değişmiş olabilir: henüz açılmamış
 * kış dönemi yeni devre arasına kayar. Yaz dönemi ilk maç gününe bağlıdır, o değişmez.
 */
export async function rescheduleWinterWindow(
  tx: Db,
  season: number,
  dates: readonly Date[],
): Promise<void> {
  const startsAt = await winterStart(tx, dates);
  if (!startsAt) return;
  const duration = (await waveRules(tx)).windowMs;
  await tx
    .update(auctions)
    .set({ startsAt, endsAt: new Date(startsAt.getTime() + duration) })
    .where(
      and(
        eq(auctions.season, season),
        eq(auctions.kind, "winter"),
        eq(auctions.status, "scheduled"),
      ),
    );
}

export interface OpenedAuction {
  season: number;
  kind: Auction["kind"];
  lots: number;
}

type AuctionRow = typeof auctions.$inferSelect;

/**
 * Saati gelen transfer dönemlerini açar (maç günü işi her dakika çağırır, bkz. `openAuction`).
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
      return openAuction(tx, auction, null);
    });
    if (result) opened.push(result);
  }
  return opened;
}

/**
 * Transfer dönemini açar (`AUCTION_LOCK` tutan transaction'da): lig, havuzu üretir ve her oyuncuya
 * taban fiyat, maaş ve sözleşme süresi yazar.
 *
 * **Dalgalar (Halit kararı, 2026-12-04):** dönem `auction.windowHours` sürer; `auction.waveHours`'te
 * bir dalga açılır. Ligin oyuncuları her dalgada her mevkiden `auction.poolPerPosition` olacak
 * şekilde üretilir ve mevki mevki dalgalara bölünür (`assignWavesByPosition`); serbest oyuncular bu
 * sayının üstüne eklenir. Her oyuncunun açık artırması dalgası açıldıktan `auction.waveHours` sonra
 * biter. Dalgası açılmamış oyuncu yalnızca onu havuza koyan kulübe görünür (`auctionState`);
 * dalgalar ayrıca "açılmaz", saat gelince görünür.
 *
 * @param admin Admin erken açtıysa (bkz. `openTransferWindow`): işlem kaydına yazılır.
 */
export async function openAuction(
  tx: Db,
  auction: AuctionRow,
  admin: { actor: { id: string; email?: string | null } | null; reason: string } | null,
): Promise<OpenedAuction> {
  const rules = await waveRules(tx);
  const waves = waveCount(rules);
  const startsAt = auction.startsAt;
  // Takvime eski süreyle yazılmış dönem de açılırken güncel süreye uzar.
  const endsAt = new Date(startsAt.getTime() + rules.windowMs);
  const rng = new Rng(randomBytes(16).toString("hex"));

  // Dönem açılmadan konan oyuncular ilk dalgada çıkar.
  await tx
    .update(auctionLots)
    .set({ opensAt: startsAt, endsAt: waveEndsAt(startsAt, rules) })
    .where(eq(auctionLots.auctionId, auction.id));

  // Serbest oyuncular (sözleşmesi biten, bırakılan) da havuza girer: aynı formülle fiyatlanır.
  const free = await tx
    .select({
      id: players.id,
      age: players.age,
      ability: players.currentAbility,
      position: players.position,
      pooledBy: players.pooledByClubId,
    })
    .from(players)
    .where(
      and(
        isNull(players.clubId),
        isNull(players.retiredSeason),
        sql`not exists (select 1 from ${auctionLots} where ${auctionLots.playerId} = ${players.id} and (${auctionLots.auctionId} = ${auction.id} or ${auctionLots.status} = 'open'))`,
      ),
    );
  // Ligin ürettiği oyuncular: her dalgada her mevkiden `auction.poolPerPosition`.
  const perPosition = (await getSetting(tx, "auction.poolPerPosition"))[auction.kind];
  const ability = await leagueAbility(tx);
  const generated =
    ability === null
      ? []
      : await insertPoolPlayers(tx, rng, poolPositions(perPosition, waves), ability);
  // Ligin çıkardığı oyuncular (üretilenler ve serbestler) dalgalara bölünür; hangisinin hangi
  // dalgada çıkacağı dalgası açılana kadar görünmez (GAME_DESIGN › Dalgalı havuz).
  const entries = [
    ...generated.map((p) => ({ ...p, origin: "league" as const, sellerClubId: null })),
    // 21 yaş kuralıyla havuza konan genç eski kulübü adına çıkar (bedeli ona yatar).
    ...free.map((p) => ({
      id: p.id,
      age: p.age,
      ability: p.ability,
      position: p.position,
      origin: p.pooledBy ? ("youth" as const) : ("free" as const),
      sellerClubId: p.pooledBy,
    })),
  ];
  if (entries.length > 0) {
    const pricing = await pricingRules(tx);
    // Üretilenler kendi aralarında bölünür (her dalgada her mevkiden tam `poolPerPosition`), serbest
    // oyuncular ayrıca: sayının üstüne eklenirler.
    const assigned = [
      ...assignWavesByPosition(generated, waves, rng),
      ...assignWavesByPosition(free, waves, rng),
    ];
    await tx.insert(auctionLots).values(
      entries.map((p, i) => {
        const opensAt = waveOpensAt(startsAt, assigned[i]!, rules);
        return {
          auctionId: auction.id,
          playerId: p.id,
          origin: p.origin,
          sellerClubId: p.sellerClubId,
          basePrice: basePrice(p.ability, p.age, pricing),
          salary: seasonSalary(p.ability, p.age, pricing),
          contractSeasons: contractSeasons(p.age, pricing),
          opensAt,
          endsAt: waveEndsAt(opensAt, rules),
        };
      }),
    );
  }
  if (free.length > 0) {
    await tx
      .update(players)
      .set({ pooledByClubId: null })
      .where(
        inArray(
          players.id,
          free.map((p) => p.id),
        ),
      );
  }
  const [count] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(auctionLots)
    .where(eq(auctionLots.auctionId, auction.id));
  const lots = count?.n ?? 0;
  const listed = lots - generated.length - free.length;

  await tx.update(auctions).set({ status: "open", endsAt }).where(eq(auctions.id, auction.id));
  await writeAudit(tx, {
    actor: admin?.actor ?? null,
    action: "auction.open",
    target: `${auction.season}:${auction.kind}`,
    after: {
      season: auction.season,
      kind: auction.kind,
      ...(admin ? { reason: admin.reason } : {}),
      lots,
      waves,
      ...(free.length ? { freeAgents: free.length } : {}),
      ...(listed > 0 ? { listed } : {}),
      endsAt: endsAt.toISOString(),
    },
  });
  return { season: auction.season, kind: auction.kind, lots };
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
  // Dalgası açılmamış oyuncu (dönem açılmadan önce hepsi) yalnızca onu havuza koyan kulübe görünür:
  // hangi oyuncunun hangi dalgada çıkacağı önceden bilinmez (GAME_DESIGN › Dalgalı havuz).
  const own = clubId ? eq(auctionLots.sellerClubId, clubId) : null;
  const opened = auction?.status === "scheduled" ? null : lte(auctionLots.opensAt, now);
  const shown = opened && own ? or(opened, own) : (opened ?? own);
  const visible = auction && shown ? and(eq(auctionLots.auctionId, auction.id), shown) : null;
  const lotRows = visible
    ? await db
        .select({ lot: auctionLots, player: players })
        .from(auctionLots)
        .innerJoin(players, eq(players.id, auctionLots.playerId))
        .where(visible)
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
  /** Soran kulübün her oyuncudaki en yüksek teklifi (geçilmiş olsa da). */
  const myBest = new Map<string, number>();
  for (const b of bidRows) {
    if (!top.has(b.lotId)) top.set(b.lotId, b);
    if (b.clubId === clubId && !myBest.has(b.lotId)) myBest.set(b.lotId, b.amount);
    counts.set(b.lotId, (counts.get(b.lotId) ?? 0) + 1);
  }

  const rules = await waveRules(db);
  const photos = lotRows.length ? await leaguePortraits(db) : new Map<string, number>();
  const lots = lotRows.map(({ lot, player }) => {
    const highest = top.get(lot.id) ?? null;
    const mine = clubId !== null && highest?.clubId === clubId;
    const ended = lot.endsAt.getTime() <= now.getTime();
    const status = lot.status === "open" && ended ? (highest ? "sold" : "unsold") : lot.status;
    return {
      id: lot.id,
      player: { ...rowToPublic(player, view), portraitSlot: photos.get(player.id) ?? null },
      salary: lot.salary,
      contractSeasons: lot.contractSeasons,
      basePrice: lot.basePrice,
      highestBid: highest?.amount ?? null,
      bidCount: counts.get(lot.id) ?? 0,
      minNextBid: minNextBid(lot.basePrice, highest?.amount ?? null),
      endsAt: lot.endsAt.toISOString(),
      status,
      leading: status === "open" && mine,
      myBid: myBest.get(lot.id) ?? null,
      winnerClubId: status === "sold" ? (lot.winnerClubId ?? highest?.clubId ?? null) : null,
      sellerClubId: lot.sellerClubId,
      wave: waveOf(auction!.startsAt, lot.opensAt, rules),
    };
  });

  // Kesinleşmemiş her oyuncuda (ve antrenörde) öndeki teklif blokedir, süresi dolmuş olsa bile.
  const finance = clubId ? await auctionFinance(db, clubId) : null;

  return {
    auction: auction ? await viewAuction(db, auction, now) : null,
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
    if (await transferBanned(tx, clubId)) {
      throw bidError("transfer_ban", "Kredi borcu yüzünden transfer yasağı var");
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

    // Önde olan başka kulüpse "teklifin geçildi" hatırlatması (GAME_DESIGN › Teknik notlar › E-posta).
    const [previous] = await tx
      .select({ clubId: bids.clubId })
      .from(bids)
      .where(eq(bids.lotId, lotId))
      .orderBy(desc(bids.amount), asc(bids.createdAt))
      .limit(1);
    const [inserted] = await tx
      .insert(bids)
      .values({ lotId, clubId, amount, createdAt: now })
      .returning({ id: bids.id });
    if (previous && previous.clubId !== clubId) {
      await queueOutbid(tx, {
        lotId,
        bidId: inserted!.id,
        clubId: previous.clubId,
        playerName: `${lot.player.firstName} ${lot.player.lastName}`,
        amount,
      });
    }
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

const listingError = (code: (typeof LISTING_ERROR_CODES)[number], message: string) =>
  new HttpError(409, code, message);

/** Oyuncunun havuza konabileceği dönem: açık olan, yoksa sıradaki planlanmış. */
async function listingAuction(tx: Db) {
  const auction = await currentAuction(tx);
  return auction && auction.status !== "closed" ? auction : null;
}

/**
 * Kulüp kendi oyuncusunu havuza koyar (shared `LISTING_ERROR_CODES`). Oyuncu satılana kadar
 * kulübünde kalır; taban fiyat, maaş ve sözleşme formülle belirlenir. A takım, havuza konanlar
 * düşüldükten sonra en az `league.squadMin` kişi kalmalıdır.
 */
export async function listPlayer(
  db: Db,
  listing: { clubId: string; playerId: string; view: PotentialView; now: Date },
): Promise<AuctionState["lots"][number]> {
  const { clubId, playerId, view, now } = listing;
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx.execute(sql`select id from clubs where id = ${clubId} for update`);
    const [player] = await tx
      .select()
      .from(players)
      .where(and(eq(players.id, playerId), eq(players.clubId, clubId)));
    if (!player) throw new HttpError(404, "not_found", "Oyuncu bu kulüpte değil");
    // Kiralık oyuncu sahibinindir (GAME_DESIGN › Kiralık oyuncu): kiralayan havuza koyamaz.
    if (isOnLoan(player)) {
      throw listingError("player_on_loan", "Kiralık oynayan oyuncu havuza konamaz");
    }

    const auction = await listingAuction(tx);
    if (!auction) throw listingError("no_auction", "Planlanmış ya da açık bir transfer dönemi yok");
    if (auction.closedEarlyAt) {
      throw listingError("listing_closed", "Transfer dönemi erken kapatıldı; oyuncu konamaz");
    }
    // Konduktan sonra açılan ilk dalgaya girer; son dalga açıldıktan sonra oyuncu konmaz.
    const rules = await waveRules(tx);
    const wave = auction.status === "scheduled" ? 1 : nextWave(auction.startsAt, now, rules);
    if (wave === null) {
      throw listingError("listing_closed", "Son dalga açıldı; bu dönem için oyuncu konamaz");
    }
    const opensAt = waveOpensAt(auction.startsAt, wave, rules);
    const mine = await tx
      .select({ playerId: auctionLots.playerId, squad: players.squad })
      .from(auctionLots)
      .innerJoin(players, eq(players.id, auctionLots.playerId))
      .where(
        and(
          eq(auctionLots.auctionId, auction.id),
          eq(auctionLots.sellerClubId, clubId),
          eq(auctionLots.status, "open"),
        ),
      );
    if (mine.some((l) => l.playerId === playerId)) {
      throw listingError("already_listed", "Oyuncu zaten havuzda");
    }
    if (player.squad === "first") {
      const [squad] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(players)
        .where(and(eq(players.clubId, clubId), eq(players.squad, "first")));
      const leaving = mine.filter((l) => l.squad === "first").length + 1;
      if ((squad?.n ?? 0) - leaving < (await getSetting(tx, "league.squadMin"))) {
        throw listingError("squad_too_small", "A takım en az kadro sayısının altına düşer");
      }
    }
    const pricing = await pricingRules(tx);
    const [lot] = await tx
      .insert(auctionLots)
      .values({
        auctionId: auction.id,
        playerId,
        sellerClubId: clubId,
        origin: "listed",
        basePrice: basePrice(player.currentAbility, player.age, pricing),
        salary: seasonSalary(player.currentAbility, player.age, pricing),
        contractSeasons: contractSeasons(player.age, pricing),
        opensAt,
        endsAt: waveEndsAt(opensAt, rules),
      })
      .returning({ id: auctionLots.id });
    const state = await auctionState(tx, clubId, view, now);
    return state.lots.find((l) => l.id === lot!.id)!;
  });
}

/** Havuza konan oyuncuyu geri alır: yalnızca dönem açılmadan önce. */
export async function unlistPlayer(db: Db, clubId: string, playerId: string): Promise<void> {
  await db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const [row] = await tx
      .select({ lotId: auctionLots.id, status: auctions.status })
      .from(auctionLots)
      .innerJoin(auctions, eq(auctions.id, auctionLots.auctionId))
      .where(
        and(
          eq(auctionLots.playerId, playerId),
          eq(auctionLots.sellerClubId, clubId),
          eq(auctionLots.status, "open"),
        ),
      )
      .for("update", { of: auctionLots });
    if (!row) throw listingError("not_listed", "Oyuncu havuzda değil");
    if (row.status !== "scheduled") {
      throw listingError("listing_started", "Dönem açıldı; oyuncu artık geri alınamaz");
    }
    await tx.delete(auctionLots).where(eq(auctionLots.id, row.lotId));
  });
}

/** Kulübün açık (kesinleşmemiş) havuz kayıtlarındaki oyuncuları. */
export async function listedPlayerIds(db: Db, clubId: string): Promise<Set<string>> {
  const rows = await db
    .select({ playerId: auctionLots.playerId })
    .from(auctionLots)
    .where(and(eq(auctionLots.sellerClubId, clubId), eq(auctionLots.status, "open")));
  return new Set(rows.map((r) => r.playerId));
}

export interface ClosedAuction {
  season: number;
  kind: Auction["kind"];
  sold: number;
  unsold: number;
}

/** Kulüpte kullanılmayan en küçük forma numarası. */
export async function freeShirtNumber(tx: Db, clubId: string): Promise<number | null> {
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
 * - kulübünün havuza koyduğu oyuncu satılırsa bedelin kesintiden kalanı (`economy.sellLevyRate`)
 *   satan kulübe `transferSale` olarak yatar;
 * - bütün oyuncuları kesinleşen ve süresi dolan dönem kapanır: satışlar işlem kaydına yazılır;
 *   teklif almayan lig oyuncusu silinir, serbest oyuncu ligden ayrılır, kulübün koyduğu oyuncu
 *   kulübünde kalır.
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
        if (lot.sellerClubId) {
          const [p] = await tx
            .select({ firstName: players.firstName, lastName: players.lastName })
            .from(players)
            .where(eq(players.id, lot.playerId));
          await queueClubEmails(tx, [
            {
              clubId: lot.sellerClubId,
              topic: "squad",
              key: `lot:${lot.id}:unsold`,
              title: "Oyuncun satılmadı",
              body: `${p ? `${p.firstName} ${p.lastName}` : "Oyuncun"} için teklif gelmedi; kadronda kalıyor.`,
              path: "/club",
            },
          ]);
        }
        return;
      }
      const [auction] = await tx.select().from(auctions).where(eq(auctions.id, lot.auctionId));
      const [player] = await tx.select().from(players).where(eq(players.id, lot.playerId));
      if (!auction || !player) throw new Error(`Açık artırma kaydı eksik: ${id}`);
      // Kulübün koyduğu oyuncu bu arada kulüpten ayrıldıysa (emeklilik gibi) satış düşer.
      if (lot.origin === "listed" && lot.sellerClubId !== player.clubId) {
        await tx.update(auctionLots).set({ status: "unsold" }).where(eq(auctionLots.id, id));
        return;
      }
      const name = `${player.firstName} ${player.lastName}`;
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
        description: `Transfer: ${name}`,
        season: auction.season,
        reference: lot.id,
        at: now,
      });
      if (lot.sellerClubId) {
        // Satan kulüp: bedelin kesintiden kalanı yatar, oyuncu kayıtlı taktiğinden çıkar.
        const levy = await getSetting(tx, "economy.sellLevyRate");
        await addTransaction(tx, {
          clubId: lot.sellerClubId,
          amount: saleProceeds(winner.amount, levy),
          kind: "transferSale",
          description: `Oyuncu satışı: ${name}`,
          season: auction.season,
          reference: lot.id,
          at: now,
        });
        await dropFromTactic(tx, lot.sellerClubId, player.id);
      }
      await tx
        .update(auctionLots)
        .set({ status: "sold", winnerClubId: winner.clubId })
        .where(eq(auctionLots.id, id));
      // Mesaj kutusu ve e-posta: kazanan kulübe gelen, satan kulübe giden oyuncu.
      await queueClubEmails(tx, [
        {
          clubId: winner.clubId,
          topic: "squad",
          key: `lot:${lot.id}:won`,
          title: `${name} takımına katıldı`,
          body: `Açık artırmayı ${money(winner.amount)} teklifle kazandın. Sezonluk maaşı ${money(lot.salary)}, sözleşmesi ${lot.contractSeasons} sezon.`,
          path: `/players/${player.id}`,
        },
        ...(lot.sellerClubId
          ? [
              {
                clubId: lot.sellerClubId,
                topic: "squad" as const,
                key: `lot:${lot.id}:sold`,
                title: `${name} satıldı`,
                body: `Açık artırmada ${money(winner.amount)} bedelle satıldı; kesintiden sonra kalan kasana yattı.`,
                path: "/finance",
              },
            ]
          : []),
      ]);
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
      // Ara dönemin dönemi planlanan bitişinde kapanmaz: 1. sezon başlatılınca kapanır. Admin erken
      // kapattıysa açık dalgaları bitince kapanır.
      if (!auction.closedEarlyAt && (await inInterim(tx))) return null;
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
      // Teklif almayanlar (GAME_DESIGN › Oyuncu satma ve bırakma): ligin ürettiği oyuncu silinir
      // (hiç oynamadı, kaydı da gider); serbest oyuncu ligden ayrılır (kaydı geçmiş için durur);
      // kulübün koyduğu oyuncu kulübünde kalır.
      const leftovers = await tx
        .select({ playerId: auctionLots.playerId, origin: auctionLots.origin })
        .from(auctionLots)
        .where(and(eq(auctionLots.auctionId, auction.id), eq(auctionLots.status, "unsold")));
      const idsOf = (...origins: ("league" | "free" | "youth")[]) =>
        leftovers.filter((l) => origins.some((o) => o === l.origin)).map((l) => l.playerId);
      if (idsOf("free", "youth").length > 0) {
        await tx
          .update(players)
          .set({ retiredSeason: auction.season, updatedAt: now })
          .where(and(inArray(players.id, idsOf("free", "youth")), isNull(players.clubId)));
      }
      if (idsOf("league").length > 0) {
        await tx
          .delete(players)
          .where(and(inArray(players.id, idsOf("league")), isNull(players.clubId)));
      }
      // Yaz dönemi kapanınca altyapıdan yeni gençler gelir: kulübün o anki avcısı sayılır.
      const intake = auction.kind === "summer" ? await youthIntake(tx, auction.season, now) : null;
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
        after: {
          ...summary,
          total: sales.reduce((s, x) => s + x.amount, 0),
          sales,
          ...(intake?.players ? { youthIntake: intake } : {}),
        },
      });
      return summary;
    });
    if (result) closed.push(result);
  }
  return closed;
}
