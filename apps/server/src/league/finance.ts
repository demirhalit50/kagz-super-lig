import {
  EXPENSE_KINDS,
  INCOME_KINDS,
  computeStandings,
  type AuctionFinance,
  type ClubFinanceDetail,
  type ClubFinanceSummary,
  type FinanceKind,
  type Score,
} from "@kagz/shared";
import { and, asc, desc, eq, inArray, max, sql } from "drizzle-orm";
import { activeClub } from "../db/active-clubs";
import type { Db } from "../db/client";
import {
  budgetTransactions,
  clubs,
  coaches,
  fixtures,
  matches,
  players,
  scouts,
  analysts,
} from "../db/schema";
import { wageCap } from "../domain/pricing";
import { formPoints, ticketIncome, type Result } from "../domain/tickets";
import { isClosedDoorFixture } from "../social/match-fixing-penalty";
import { getSetting } from "../settings/service";
import { listedPlayerIds, pricingRules } from "./auction";
import { seasonState, wageRow } from "./contracts";
import { facilityFinance } from "./facilities";
import { leagueOnly, realSeason } from "./competition";

type FixtureRow = typeof fixtures.$inferSelect;

/**
 * Bütçe hareketi yazar ve kulübün bütçesini aynı anda günceller: bütçe her zaman hareketlerin
 * toplamıdır. `amount` işaretlidir (gelir +, gider −). Çağıran transaction içinde olmalıdır.
 */
export async function addTransaction(
  tx: Db,
  entry: {
    clubId: string;
    amount: number;
    kind: FinanceKind;
    description: string;
    season: number | null;
    reference?: string | null;
    at?: Date;
  },
): Promise<void> {
  await tx.insert(budgetTransactions).values({
    clubId: entry.clubId,
    amount: entry.amount,
    kind: entry.kind,
    description: entry.description,
    season: entry.season,
    reference: entry.reference ?? null,
    ...(entry.at ? { createdAt: entry.at } : {}),
  });
  await tx
    .update(clubs)
    .set({ budget: sql`${clubs.budget} + ${entry.amount}` })
    .where(eq(clubs.id, entry.clubId));
}

/**
 * Açılış bakiyesi (GAME_DESIGN › Ekonomi sayıları): henüz almamış her kulübe bir kez yazılır.
 * Sezon başlatılırken çağrılır. İlk sezonda herkes `economy.openingBudget` (14 M €) alır. Lige
 * sonradan katılan kulüp, menajerli kulüplerin (hiç yoksa bütün kulüplerin) o anki ortalama
 * bütçesinin `economy.lateOpeningBudgetFactor` katını alır; açılış bakiyesinden az değil.
 */
export async function ensureOpeningBudgets(tx: Db, season: number, at: Date): Promise<number> {
  const base = await getSetting(tx, "economy.openingBudget");
  const all = await tx
    .select({ id: clubs.id, budget: clubs.budget, isBot: clubs.isBot })
    .from(clubs)
    .where(activeClub());
  const opened = new Set(
    (
      await tx
        .selectDistinct({ clubId: budgetTransactions.clubId })
        .from(budgetTransactions)
        .where(eq(budgetTransactions.kind, "opening"))
    ).map((t) => t.clubId),
  );
  const newcomers = all.filter((c) => !opened.has(c.id));
  if (newcomers.length === 0) return 0;

  const incumbents = all.filter((c) => opened.has(c.id));
  const managed = incumbents.filter((c) => !c.isBot);
  const pool = managed.length > 0 ? managed : incumbents;
  let amount = base;
  if (pool.length > 0) {
    const average = pool.reduce((sum, c) => sum + c.budget, 0) / pool.length;
    const factor = await getSetting(tx, "economy.lateOpeningBudgetFactor");
    amount = Math.max(base, Math.round(average * factor));
  }
  for (const club of newcomers) {
    await addTransaction(tx, {
      clubId: club.id,
      amount,
      kind: "opening",
      description: amount > base ? "Açılış bakiyesi (lig ortalaması)" : "Açılış bakiyesi",
      season,
      at,
    });
  }
  return newcomers.length;
}

/** Lig ortak geliri: sezon başında sezonun her kulübüne eşit (GAME_DESIGN: gelirin %60'ı). */
export async function payLeagueShare(
  tx: Db,
  season: number,
  clubIds: readonly string[],
  at: Date,
  /** Kulübün gelir çarpanı (iki ligde 1. Lig `league.firstDivisionIncomeFactor`); yoksa 1. */
  factor: (clubId: string) => number = () => 1,
): Promise<void> {
  const base = await getSetting(tx, "economy.leagueSharePerClub");
  if (base <= 0) return;
  for (const clubId of clubIds) {
    const amount = Math.round(base * factor(clubId));
    if (amount <= 0) continue;
    await addTransaction(tx, {
      clubId,
      amount,
      kind: "leagueShare",
      description: "Lig ortak geliri (sezonluk)",
      season,
      reference: `season:${season}`,
      at,
    });
  }
}

/**
 * Kesinleşen maçın parası (GAME_DESIGN › Stadyum ve ekonomi):
 * - **Bilet geliri** ev sahibine: doluluk, son 5 maçtaki formuna ve rakibin puan tablosundaki
 *   sırasına bağlıdır (`domain/tickets.ts`).
 * - **Performans primi:** galibiyet ve beraberlik başına.
 * - **Oyuncu maaşları:** kulübün sezonluk maaş toplamı sezonun hafta sayısına bölünür, her hafta
 *   maçtan sonra ödenir (sezon ortasında alınan oyuncunun maaşı sonraki haftalardan itibaren).
 * - **Antrenör ve genç yetenek avcısı maaşı:** aynı şekilde haftalık ödenir.
 * - **Tesis bakımı:** stadyum ve altyapının sezonluk bakımı da haftalık ödenir.
 *
 * Maç yeniden oynatılırsa (admin) parası bir kez daha yazılmaz: ilk maçın hareketleri geçerli kalır.
 *
 * `score` null: admin maçı iptal etti ya da hükmen verdi (GAME_DESIGN › Maç iptali). Maç
 * oynanmadığı için bilet geliri ve prim yazılmaz; haftalık maaşlar ve tesis bakımı yine ödenir
 * (Hamıbıra kararı, 2026-12-03).
 */
export async function recordMatchFinance(
  tx: Db,
  fixture: FixtureRow,
  score: Score | null,
  at: Date,
): Promise<void> {
  const [already] = await tx
    .select({ id: budgetTransactions.id })
    .from(budgetTransactions)
    .where(eq(budgetTransactions.reference, fixture.id))
    .limit(1);
  if (already) return;

  const rows = await tx
    .select({
      id: fixtures.id,
      homeClubId: fixtures.homeClubId,
      awayClubId: fixtures.awayClubId,
      round: fixtures.round,
      scheduledAt: fixtures.scheduledAt,
      status: fixtures.status,
      homeScore: matches.homeScore,
      awayScore: matches.awayScore,
    })
    .from(fixtures)
    .leftJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(
      and(
        eq(fixtures.season, fixture.season),
        leagueOnly(),
        // İki ligde form, sıra ve hafta sayısı maçın ligine göre.
        fixture.division === null ? undefined : eq(fixtures.division, fixture.division),
      ),
    )
    .orderBy(asc(fixtures.scheduledAt), asc(fixtures.round));
  const rounds = rows.reduce((m, r) => Math.max(m, r.round), 1);
  // Bu maçtan önce oynanmış maçlar: form ve sıra bunlardan.
  const earlier = rows
    .filter(
      (r) =>
        r.id !== fixture.id &&
        r.status === "played" &&
        r.homeScore !== null &&
        r.awayScore !== null,
    )
    .map((r) => ({
      homeClubId: r.homeClubId,
      awayClubId: r.awayClubId,
      round: r.round,
      scheduledAt: r.scheduledAt.toISOString(),
      status: "played" as const,
      score: { home: r.homeScore!, away: r.awayScore! },
    }));
  // Sıra yalnızca doluluk için: eşitlikte kura sırasına bakmaya gerek yok.
  const clubIds = [...new Set(rows.flatMap((r) => [r.homeClubId, r.awayClubId]))];
  const table = computeStandings(clubIds, earlier);
  const home = table.find((r) => r.clubId === fixture.homeClubId);
  const away = table.find((r) => r.clubId === fixture.awayClubId);
  // Rakip en az bir maç oynamadıysa sırası anlamsızdır.
  const opponentRank = away && away.played > 0 ? away.position : null;

  const names = new Map(
    (
      await tx
        .select({ id: clubs.id, name: clubs.name })
        .from(clubs)
        .where(inArray(clubs.id, [fixture.homeClubId, fixture.awayClubId]))
    ).map((c) => [c.id, c.name]),
  );
  const wages = new Map(
    (
      await tx
        .select({ clubId: players.clubId, total: sql<number>`sum(${players.salary})::float` })
        .from(players)
        .where(inArray(players.clubId, [fixture.homeClubId, fixture.awayClubId]))
        .groupBy(players.clubId)
    ).map((w) => [w.clubId, w.total]),
  );
  const coachWages = new Map(
    (
      await tx
        .select({ clubId: coaches.clubId, salary: coaches.salary })
        .from(coaches)
        .where(inArray(coaches.clubId, [fixture.homeClubId, fixture.awayClubId]))
    ).map((c) => [c.clubId, c.salary]),
  );
  const scoutWages = new Map(
    (
      await tx
        .select({ clubId: scouts.clubId, salary: scouts.salary })
        .from(scouts)
        .where(inArray(scouts.clubId, [fixture.homeClubId, fixture.awayClubId]))
    ).map((c) => [c.clubId, c.salary]),
  );
  const analystWages = new Map(
    (
      await tx
        .select({ clubId: analysts.clubId, salary: analysts.salary })
        .from(analysts)
        .where(inArray(analysts.clubId, [fixture.homeClubId, fixture.awayClubId]))
    ).map((c) => [c.clubId, c.salary]),
  );
  const facility = await facilityFinance(tx, [fixture.homeClubId, fixture.awayClubId]);
  // 1. Lig'de maç geliri Süper Lig'in `league.firstDivisionIncomeFactor` oranı.
  const divisionFactor =
    fixture.division === "first" ? await getSetting(tx, "league.firstDivisionIncomeFactor") : 1;
  const fullTickets = ticketIncome(
    formPoints((home?.form ?? []) as Result[]),
    opponentRank,
    clubIds.length,
    await getSetting(tx, "economy.tickets"),
    // Büyük stadyum aynı dolulukta daha çok bilet satar.
    facility.capacityFactor(fixture.homeClubId),
    // Derbide stadyum daha dolu (GAME_DESIGN › Derbiler).
    fixture.derby ? await getSetting(tx, "derby.attendanceBonus") : 0,
  );
  // Şike cezası: taraftarsız maçta bilet geliri yok.
  const closedDoors = await isClosedDoorFixture(tx, fixture);
  const tickets =
    score === null || closedDoors ? 0 : Math.round((fullTickets * divisionFactor) / 1_000) * 1_000;
  const winBonus = await getSetting(tx, "economy.winBonus");
  const drawBonus = await getSetting(tx, "economy.drawBonus");

  const base = { season: fixture.season, reference: fixture.id, at };
  for (const side of ["home", "away"] as const) {
    const clubId = side === "home" ? fixture.homeClubId : fixture.awayClubId;
    const rival = names.get(side === "home" ? fixture.awayClubId : fixture.homeClubId) ?? "?";
    const mine = score?.[side] ?? 0;
    const theirs = score?.[side === "home" ? "away" : "home"] ?? 0;
    if (side === "home" && tickets > 0) {
      await addTransaction(tx, {
        ...base,
        clubId,
        amount: tickets,
        kind: "tickets",
        description: `Bilet geliri: ${rival} maçı`,
      });
    }
    const bonus = score === null ? 0 : mine > theirs ? winBonus : mine === theirs ? drawBonus : 0;
    if (bonus > 0) {
      await addTransaction(tx, {
        ...base,
        clubId,
        amount: bonus,
        kind: "performance",
        description: `${mine > theirs ? "Galibiyet" : "Beraberlik"} primi: ${rival}`,
      });
    }
    const weekly = Math.round((wages.get(clubId) ?? 0) / rounds);
    if (weekly > 0) {
      await addTransaction(tx, {
        ...base,
        clubId,
        amount: -weekly,
        kind: "playerWages",
        description: `Oyuncu maaşları, ${fixture.round}. hafta`,
      });
    }
    const coachWeekly = Math.round((coachWages.get(clubId) ?? 0) / rounds);
    if (coachWeekly > 0) {
      await addTransaction(tx, {
        ...base,
        clubId,
        amount: -coachWeekly,
        kind: "coachWages",
        description: `Antrenör maaşı, ${fixture.round}. hafta`,
      });
    }
    // Tesis bakımı: stadyum ve altyapının sezonluk bakımı haftalara bölünür.
    const upkeepWeekly = Math.round(facility.upkeep(clubId) / rounds);
    if (upkeepWeekly > 0) {
      await addTransaction(tx, {
        ...base,
        clubId,
        amount: -upkeepWeekly,
        kind: "facilityUpkeep",
        description: `Tesis bakımı, ${fixture.round}. hafta`,
      });
    }
    // Avcının maaşı da personel gideridir (`coachWages` kalemi).
    const scoutWeekly = Math.round((scoutWages.get(clubId) ?? 0) / rounds);
    if (scoutWeekly > 0) {
      await addTransaction(tx, {
        ...base,
        clubId,
        amount: -scoutWeekly,
        kind: "coachWages",
        description: `Yetenek avcısı maaşı, ${fixture.round}. hafta`,
      });
    }
    // Analistin maaşı da personel gideridir (`coachWages` kalemi).
    const analystWeekly = Math.round((analystWages.get(clubId) ?? 0) / rounds);
    if (analystWeekly > 0) {
      await addTransaction(tx, {
        ...base,
        clubId,
        amount: -analystWeekly,
        kind: "coachWages",
        description: `Analist maaşı, ${fixture.round}. hafta`,
      });
    }
  }
}

/** Maaş tavanı (€): herkes için aynı. */
export async function leagueWageCap(db: Db): Promise<number> {
  return wageCap(
    await getSetting(db, "economy.leagueSharePerClub"),
    await getSetting(db, "economy.wageCapMultiple"),
  );
}

/** Herkese açık özet: bütçe, maaş toplamı ve tavan (GAME_DESIGN › Finans görünürlüğü). */
export async function financeSummaries(db: Db): Promise<ClubFinanceSummary[]> {
  const cap = await leagueWageCap(db);
  const rows = await db
    .select({
      clubId: clubs.id,
      budget: clubs.budget,
      wageTotal: sql<number>`coalesce(sum(${players.salary}), 0)::float`,
    })
    .from(clubs)
    .leftJoin(players, eq(players.clubId, clubs.id))
    .where(activeClub())
    .groupBy(clubs.id)
    .orderBy(asc(clubs.name));
  // Bütçe eksi olabilir (maaş, bakım, ceza); gizlenmez: gelen para önce eksiyi kapatır.
  return rows.map((r) => ({
    clubId: r.clubId,
    budget: r.budget,
    wageTotal: r.wageTotal,
    wageCap: cap,
  }));
}

/**
 * Kulübün finans ayrıntısı (yalnızca sahibine): bu sezonun kalem kalem gelir-gideri, oyuncu
 * maaşları ve bütün bütçe hareketleri. `blocked` açık artırmada önde olunan tekliflerin toplamıdır.
 */
export async function financeDetail(
  db: Db,
  clubId: string,
  blocked: number,
): Promise<ClubFinanceDetail | null> {
  const [club] = await db.select({ budget: clubs.budget }).from(clubs).where(eq(clubs.id, clubId));
  if (!club) return null;
  const [last] = await db
    .select({ season: max(fixtures.season) })
    .from(fixtures)
    .where(realSeason());
  const season = last?.season ?? 1;
  const squad = await db
    .select()
    .from(players)
    .where(eq(players.clubId, clubId))
    .orderBy(desc(players.salary), asc(players.lastName));
  const txs = await db
    .select()
    .from(budgetTransactions)
    .where(eq(budgetTransactions.clubId, clubId))
    .orderBy(desc(budgetTransactions.createdAt), desc(budgetTransactions.id));
  const sums = new Map<FinanceKind, number>();
  for (const t of txs) {
    if (t.season === season) sums.set(t.kind, (sums.get(t.kind) ?? 0) + t.amount);
  }
  // Eksi bütçe olduğu gibi gösterilir; harcanabilir tutar (`available`) sıfırın altına inmez.
  const budget = club.budget;
  const wageContext = {
    state: await seasonState(db),
    rules: await pricingRules(db),
    releaseRate: await getSetting(db, "economy.releaseCompensationRate"),
    quickSaleRate: await getSetting(db, "economy.quickSaleRate"),
    listed: await listedPlayerIds(db, clubId),
  };
  return {
    summary: {
      clubId,
      budget,
      wageTotal: squad.reduce((s, p) => s + p.salary, 0),
      wageCap: await leagueWageCap(db),
    },
    season,
    blocked,
    available: Math.max(0, budget - blocked),
    income: INCOME_KINDS.map((kind) => ({ kind, amount: Math.max(0, sums.get(kind) ?? 0) })),
    expenses: EXPENSE_KINDS.map((kind) => ({ kind, amount: Math.max(0, -(sums.get(kind) ?? 0)) })),
    // Maaş listesi: A takım ve sözleşmesi olan PAF oyuncuları (altyapıdan gelen genç maaşsızdır).
    wages: squad
      .filter((p) => p.squad === "first" || p.contractUntilSeason !== null)
      .map((p) => wageRow(p, wageContext)),
    transactions: txs.map((t) => ({
      id: String(t.id),
      at: t.createdAt.toISOString(),
      kind: t.kind,
      amount: t.amount,
      description: t.description,
    })),
  };
}

/**
 * Kulübün açık artırmada önde olduğu, henüz kesinleşmemiş oyuncu teklifleri: toplamı, sayısı ve
 * maaşları. Bloke ayrı yazılmaz, her zaman öndeki tekliflerden hesaplanır (antrenör ve avcı
 * doğrudan anlaşmayla tutulur, bloke yok).
 */
async function leadingBids(
  db: Db,
  clubId: string,
): Promise<{ players: number; count: number; wages: number }> {
  const [players] = await db.execute<{ blocked: number; count: number; wages: number }>(sql`
    select coalesce(sum(top.amount), 0)::float as blocked,
           count(*)::int as count,
           coalesce(sum(l.salary), 0)::float as wages
    from auction_lots l
    join lateral (
      select b.club_id, b.amount from bids b
      where b.lot_id = l.id order by b.amount desc, b.created_at asc limit 1
    ) top on true
    where l.status = 'open' and top.club_id = ${clubId}
  `);
  return {
    players: players?.blocked ?? 0,
    count: players?.count ?? 0,
    wages: players?.wages ?? 0,
  };
}

/** Bloke (€): önde olunan oyuncu tekliflerinin toplamı. */
export async function blockedOf(db: Db, clubId: string): Promise<number> {
  return (await leadingBids(db, clubId)).players;
}

/**
 * Kulübün açık artırmadaki para ve kadro durumu (shared `AuctionFinance`). Maaş tavanı ve kadro
 * sayısı yalnızca oyuncuları sayar (antrenör ve avcı imzası kendi maaşını da ekleyerek denetler).
 */
export async function auctionFinance(db: Db, clubId: string): Promise<AuctionFinance> {
  const [club] = await db.select({ budget: clubs.budget }).from(clubs).where(eq(clubs.id, clubId));
  const squad = await db
    .select({ squad: players.squad, salary: players.salary })
    .from(players)
    .where(eq(players.clubId, clubId));
  const leading = await leadingBids(db, clubId);
  const budget = Math.max(0, club?.budget ?? 0);
  const blocked = leading.players;
  return {
    clubId,
    budget,
    blocked,
    available: Math.max(0, budget - blocked),
    squadCount: squad.filter((p) => p.squad === "first").length,
    leadingCount: leading.count,
    squadMax: await getSetting(db, "league.squadMax"),
    wageTotal: squad.reduce((s, p) => s + p.salary, 0),
    leadingWages: leading.wages,
    wageCap: await leagueWageCap(db),
  };
}
