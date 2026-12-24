import type {
  PlayerWage,
  ReleasePlayerResponse,
  RenewContractResponse,
  SellPlayerResponse,
  SQUAD_CONTRACT_ERROR_CODES,
} from "@kagz/shared";
import { and, eq, isNull, max, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { activeClub } from "../db/active-clubs";
import { clubs, fixtures, players, seasons } from "../db/schema";
import { isOnLoan } from "../domain/player-loans";
import { dropFromLineup, isLockedFiller, isLockedWeekly } from "../domain/youth";
import {
  contractSeasons,
  contractSeasonsLeft,
  quickSalePrice,
  releaseCompensation,
  seasonSalary,
  type PricingRules,
} from "../domain/pricing";
import { HttpError } from "../http/errors";
import { getSetting } from "../settings/service";
import { listedPlayerIds, pricingRules } from "./auction";
import { addTransaction, blockedOf, leagueWageCap } from "./finance";
import { dropFromTactic } from "./squad-tactic";
import { inInterim } from "./interim";
import { realSeason } from "./competition";

type PlayerRow = typeof players.$inferSelect;

const contractError = (code: (typeof SQUAD_CONTRACT_ERROR_CODES)[number], message: string) =>
  new HttpError(409, code, message);

/**
 * İçinde bulunulan sezon ve bitip bitmediği (yeni sezon henüz başlatılmadıysa bitmiş sayılır).
 * `paused`: ara dönem: admin bu sezonu iptal etti, yeni sezon başlamadı (GAME_DESIGN › Ligi iptal
 * et) ya da lig sıfırlandı, 1. sezon başlamadı (GAME_DESIGN › Ligi sıfırla › Sıfırlamadan sonra ara
 * dönem; `league/interim.ts`).
 */
export async function seasonState(
  db: Db,
): Promise<{ season: number; ended: boolean; paused: boolean }> {
  const [last] = await db
    .select({ season: max(fixtures.season) })
    .from(fixtures)
    .where(realSeason());
  if (last?.season == null) return { season: 1, ended: false, paused: await inInterim(db) };
  const [row] = await db
    .select({ endedAt: seasons.endedAt, cancelledAt: seasons.cancelledAt })
    .from(seasons)
    .where(eq(seasons.season, last.season));
  return { season: last.season, ended: row?.endedAt != null, paused: row?.cancelledAt != null };
}

/**
 * Yenileme teklifi: oyuncu sözleşmesinin son sezonundaysa ve sezon sürüyorsa, güncel MY ve yaşına
 * göre yeni maaş ve eklenecek sezon sayısı; değilse null.
 */
export function renewalOffer(
  player: Pick<PlayerRow, "currentAbility" | "age" | "contractUntilSeason">,
  state: { season: number; ended: boolean },
  rules: PricingRules,
): { salary: number; seasons: number } | null {
  if (state.ended || player.contractUntilSeason !== state.season) return null;
  return {
    salary: seasonSalary(player.currentAbility, player.age, rules),
    seasons: contractSeasons(player.age, rules),
  };
}

/** Finans ayrıntısındaki maaş satırı: sözleşme, yenileme teklifi, tazminat ve havuz durumu. */
export function wageRow(
  player: PlayerRow,
  ctx: {
    state: { season: number; ended: boolean };
    rules: PricingRules;
    releaseRate: number;
    quickSaleRate: number;
    listed: ReadonlySet<string>;
  },
): PlayerWage {
  const left = contractSeasonsLeft(player.contractUntilSeason, ctx.state.season, ctx.state.ended);
  // Kiralık oyuncu (GAME_DESIGN › Kiralık oyuncu): maaşını bu kulüp öder ama sözleşmesi sahibinindir;
  // yenilenemez, bırakılamaz, satılamaz.
  if (isOnLoan(player)) {
    return {
      playerId: player.id,
      name: `${player.firstName} ${player.lastName}`,
      position: player.position,
      salary: player.salary,
      contractSeasonsLeft: Math.min(5, left),
      onLoan: true,
    };
  }
  const renewal = renewalOffer(player, ctx.state, ctx.rules);
  const listed = ctx.listed.has(player.id);
  return {
    playerId: player.id,
    name: `${player.firstName} ${player.lastName}`,
    position: player.position,
    salary: player.salary,
    contractSeasonsLeft: Math.min(5, left),
    ...(renewal ? { renewal } : {}),
    releaseCost: releaseCompensation(player.salary, left, ctx.releaseRate),
    ...(listed ? { listed: true } : {}),
    ...(player.squad === "first" && !listed && !isLockedFiller(player) && !isLockedWeekly(player)
      ? { quickSalePrice: quickSalePrice(player, ctx.rules, ctx.quickSaleRate) }
      : {}),
    ...(isLockedFiller(player) ? { youthFiller: true as const } : {}),
    ...(isLockedWeekly(player) ? { youthWeekly: true as const } : {}),
  };
}

/** Kulübün herkese açık finans özeti (bütçe, maaş toplamı, tavan). */
/** Kulübün herkese açık finans özeti (bütçe eksi olabilir). */
export async function summaryOf(tx: Db, clubId: string) {
  const [club] = await tx.select({ budget: clubs.budget }).from(clubs).where(eq(clubs.id, clubId));
  const [wages] = await tx
    .select({ total: sql<number>`coalesce(sum(${players.salary}), 0)::float` })
    .from(players)
    .where(eq(players.clubId, clubId));
  return {
    clubId,
    // Eksi bütçe gizlenmez: eksideki kulübün satış parası önce eksiyi kapatır.
    budget: club?.budget ?? 0,
    wageTotal: wages?.total ?? 0,
    wageCap: await leagueWageCap(tx),
  };
}

async function ownPlayer(tx: Db, clubId: string, playerId: string): Promise<PlayerRow> {
  // Kulüp satırı kilitlenir: aynı kulübün eşzamanlı işlemleri (teklif, satış, bırakma) sıraya girer.
  await tx.execute(sql`select id from clubs where id = ${clubId} for update`);
  const [player] = await tx
    .select()
    .from(players)
    .where(and(eq(players.id, playerId), eq(players.clubId, clubId)));
  if (!player) throw new HttpError(404, "not_found", "Oyuncu bu kulüpte değil");
  return player;
}

/** Kiralık oyuncu sahibinindir: kiralayan sözleşmesini yenileyemez, bırakamaz, satamaz. */
function assertNotOnLoan(player: PlayerRow): void {
  if (isOnLoan(player)) {
    throw contractError(
      "player_on_loan",
      "Kiralık oynayan oyuncu yenilenemez, bırakılamaz, satılamaz",
    );
  }
}

/**
 * Sözleşme yenileme (GAME_DESIGN › Transfer dönemleri ve ekonomi sayıları): sözleşmesinin son
 * sezonundaki oyuncu, sezonun son maçı bitene kadar yenilenir. Maaş güncel MY ve yaşa göre yeniden
 * hesaplanır ve hemen geçerli olur; süre yaşa göre 1–3 sezon uzar. Maaş tavanı aşılamaz.
 */
export async function renewContract(
  db: Db,
  clubId: string,
  playerId: string,
): Promise<RenewContractResponse> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const player = await ownPlayer(tx, clubId, playerId);
    assertNotOnLoan(player);
    const state = await seasonState(tx);
    const rules = await pricingRules(tx);
    const offer = renewalOffer(player, state, rules);
    if (!offer) {
      throw contractError(
        "not_renewable",
        "Sözleşme yalnızca son sezonunda, sezon bitmeden yenilenebilir",
      );
    }
    const before = await summaryOf(tx, clubId);
    if (before.wageTotal - player.salary + offer.salary > before.wageCap) {
      throw contractError("wage_cap_exceeded", "Maaş tavanı aşılıyor");
    }
    const [updated] = await tx
      .update(players)
      .set({ salary: offer.salary, contractUntilSeason: state.season + offer.seasons })
      .where(eq(players.id, player.id))
      .returning();
    return {
      wage: wageRow(updated!, {
        state,
        rules,
        releaseRate: await getSetting(tx, "economy.releaseCompensationRate"),
        quickSaleRate: await getSetting(tx, "economy.quickSaleRate"),
        listed: await listedPlayerIds(tx, clubId),
      }),
      summary: await summaryOf(tx, clubId),
    };
  });
}

/**
 * Serbest bırakma (GAME_DESIGN › Oyuncu satma ve bırakma): kalan sözleşmenin yarısı tazminat olarak
 * ödenir; oyuncu serbest kalır ve sıradaki transfer döneminin havuzuna düşer. Havuza konmuş oyuncu
 * bırakılamaz; A takım en az `league.squadMin` kişi kalmalıdır. Dolgu genç (21 yaşını geçmemiş)
 * havuza düşmez, ligden ayrılır. PAF oyuncusu da bırakılır (GAME_DESIGN › PAF takım ve altyapı ›
 * Serbest bırakma): sözleşmesi ve maaşı olmadığı için tazminat yoktur, PAF maç kadrosundan çıkar.
 */
export async function releasePlayer(
  db: Db,
  clubId: string,
  playerId: string,
  now: Date,
): Promise<ReleasePlayerResponse> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const player = await ownPlayer(tx, clubId, playerId);
    assertNotOnLoan(player);
    const listed = await listedPlayerIds(tx, clubId);
    if (listed.has(player.id)) {
      throw contractError("player_listed", "Havuza konmuş oyuncu serbest bırakılamaz");
    }
    if (player.squad === "first") await assertSquadAfterLeaving(tx, clubId, player.id, listed);
    const state = await seasonState(tx);
    const compensation = releaseCompensation(
      player.salary,
      contractSeasonsLeft(player.contractUntilSeason, state.season, state.ended),
      await getSetting(tx, "economy.releaseCompensationRate"),
    );
    const before = await summaryOf(tx, clubId);
    if (compensation > before.budget - (await blockedOf(tx, clubId))) {
      throw contractError("insufficient_funds", "Tazminata kullanılabilir bütçe yetmiyor");
    }
    if (compensation > 0) {
      await addTransaction(tx, {
        clubId,
        amount: -compensation,
        kind: "releaseCompensation",
        description: `Serbest bırakma: ${player.firstName} ${player.lastName}`,
        season: state.season,
        reference: player.id,
        at: now,
      });
    }
    await freePlayer(tx, player, now);
    // Dolgu genç ve haftalık öneriden alınan genç havuza girmez, ligden ayrılır (havuz dolmasın).
    if (isLockedFiller(player) || isLockedWeekly(player)) {
      await tx
        .update(players)
        .set({ retiredSeason: state.season })
        .where(eq(players.id, player.id));
    }
    return { compensation, summary: await summaryOf(tx, clubId) };
  });
}

/**
 * A takımdan bir oyuncu ayrılınca en az `league.squadMin` kişi kalmalı. Havuza konanlar da satılıp
 * gidecek sayılır.
 */
async function assertSquadAfterLeaving(
  tx: Db,
  clubId: string,
  playerId: string,
  listed: ReadonlySet<string>,
): Promise<void> {
  const squad = await tx
    .select({ id: players.id })
    .from(players)
    .where(and(eq(players.clubId, clubId), eq(players.squad, "first")));
  const staying = squad.filter((p) => p.id !== playerId && !listed.has(p.id)).length;
  if (staying < (await getSetting(tx, "league.squadMin"))) {
    throw contractError("squad_too_small", "A takım en az kadro sayısının altına düşer");
  }
}

/**
 * Lige direkt satış (Hamıbıra kararı, 2026-12-05; GAME_DESIGN › Oyuncu satma ve bırakma): A takım
 * oyuncusu her an, transfer dönemi beklenmeden taban fiyatın `economy.quickSaleRate`'ine (%75)
 * satılır. Para kesintisiz hemen bütçeye girer (`transferSale`); oyuncu serbest kalır ve sıradaki
 * transfer döneminin havuzuna düşer (eski kulübü o satıştan bir şey almaz). Havuza konmuş oyuncu
 * satılamaz; A takım en az `league.squadMin` kişi kalmalıdır. Dolgu genç 21 yaşını geçmeden lige
 * satılamaz (`isLockedFiller`). Oyuncunun açık takas teklifleri, oyuncu kulüpten ayrıldığı için
 * kendiliğinden düşer (`trades.ts` › `effectiveStatus`).
 */
export async function sellPlayer(
  db: Db,
  clubId: string,
  playerId: string,
  now: Date,
): Promise<SellPlayerResponse> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const player = await ownPlayer(tx, clubId, playerId);
    assertNotOnLoan(player);
    if (player.squad !== "first") {
      throw contractError("not_first_team", "Yalnızca A takım oyuncusu lige satılır");
    }
    if (isLockedFiller(player)) {
      throw contractError("youth_filler", "Dolgu genç 21 yaşını geçmeden lige satılamaz");
    }
    if (isLockedWeekly(player)) {
      throw contractError(
        "youth_weekly",
        "Avcının haftalık önerisinden gelen genç 21 yaşını geçmeden lige satılamaz",
      );
    }
    const listed = await listedPlayerIds(tx, clubId);
    if (listed.has(player.id)) {
      throw contractError("player_listed", "Havuza konmuş oyuncu lige satılamaz");
    }
    await assertSquadAfterLeaving(tx, clubId, player.id, listed);
    const price = quickSalePrice(
      player,
      await pricingRules(tx),
      await getSetting(tx, "economy.quickSaleRate"),
    );
    const state = await seasonState(tx);
    if (price > 0) {
      await addTransaction(tx, {
        clubId,
        amount: price,
        kind: "transferSale",
        description: `Lige satış: ${player.firstName} ${player.lastName}`,
        season: state.season,
        reference: player.id,
        at: now,
      });
    }
    await freePlayer(tx, player, now);
    return { price, summary: await summaryOf(tx, clubId) };
  });
}

/** Oyuncuyu kulüpsüz bırakır (serbest oyuncu): sıradaki transfer döneminde havuza girer. */
export async function freePlayer(tx: Db, player: PlayerRow, now: Date): Promise<void> {
  await tx
    .update(players)
    .set({
      clubId: null,
      shirtNumber: null,
      salary: 0,
      contractUntilSeason: null,
      // Serbest oyuncu kimsenin PAF'ında değildir (havuzdan alan kulübün A takımına gelir); 21 yaş
      // kararı da kulübünden ayrılınca düşer.
      squad: "first",
      ageOutDecision: null,
      updatedAt: now,
    })
    .where(eq(players.id, player.id));
  if (!player.clubId) return;
  await dropFromTactic(tx, player.clubId, player.id);
  if (player.squad === "paf") await dropFromYouthLineup(tx, player.clubId, player.id);
}

/** PAF'tan ayrılan oyuncu kulübün kayıtlı PAF maç kadrosundan çıkar (yerine ilk yedek geçer). */
async function dropFromYouthLineup(tx: Db, clubId: string, playerId: string): Promise<void> {
  const [club] = await tx
    .select({ lineup: clubs.youthLineup })
    .from(clubs)
    .where(eq(clubs.id, clubId));
  if (!club?.lineup) return;
  await tx
    .update(clubs)
    .set({ youthLineup: dropFromLineup(club.lineup, playerId) })
    .where(eq(clubs.id, clubId));
}

export interface ContractExpiry {
  /** Sözleşmesi bittiği için serbest kalanlar: "Ad Soyad (Kulüp)". */
  expired: string[];
  /** Bot kulüplerin kendiliğinden yenilediği sözleşme sayısı. */
  renewedByBots: number;
}

/**
 * Sezon sonunda sözleşmesi bitenler (Hamıbıra kararı, 2026-12-02): menajerin yenilemediği oyuncu
 * serbest kalır ve yaz havuzuna düşer (eski kulübü para almaz); bot kulüp kendiliğinden yeniler
 * (maaş ve süre oyuncunun yeni yaşına ve MY'sine göre). Yaşlanma ve emeklilikten SONRA çağrılır.
 */
export async function expireContracts(tx: Db, season: number, now: Date): Promise<ContractExpiry> {
  const rules = await pricingRules(tx);
  const rows = await tx
    .select({ player: players, club: clubs.name, isBot: clubs.isBot })
    .from(players)
    .innerJoin(clubs, eq(clubs.id, players.clubId))
    // Süren kiralamadaki oyuncunun sözleşmesi sahibinindir (dönüşte işlenir); burada dokunulmaz.
    .where(
      and(
        sql`${players.contractUntilSeason} <= ${season}`,
        isNull(players.loanFromClubId),
        activeClub(),
      ),
    )
    .orderBy(players.id);
  const out: ContractExpiry = { expired: [], renewedByBots: 0 };
  for (const { player, club, isBot } of rows) {
    if (isBot) {
      await tx
        .update(players)
        .set({
          salary: seasonSalary(player.currentAbility, player.age, rules),
          contractUntilSeason: season + contractSeasons(player.age, rules),
        })
        .where(eq(players.id, player.id));
      out.renewedByBots++;
    } else {
      await freePlayer(tx, player, now);
      out.expired.push(`${player.firstName} ${player.lastName} (${club})`);
    }
  }
  return out;
}
