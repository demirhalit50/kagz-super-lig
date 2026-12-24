/**
 * Mock ekonomi: maaş, sözleşme, taban fiyat, bütçe ve finans ayrıntısı. Açık artırma ve finans
 * mock'u aynı sayıları buradan okur. Sayılar yalnızca mock içindir; gerçek değerler sunucudaki
 * `settings`'ten gelir (GAME_DESIGN > Ekonomi: ortak gelir %60, bilet %25, performans %15).
 */
import {
  INCOME_KINDS,
  YOUTH_MAX_AGE,
  type ClubFinanceDetail,
  type ClubFinanceSummary,
  type FinanceTransaction,
  type PlayerPublic,
  type PlayerWage,
} from "@kagz/shared";
import { clubs, fixtures, fixturesWithScores, playersByClub } from "./data";

export const round = (v: number, to: number) => Math.max(to, Math.round(v / to) * to);

/**
 * Mock taban fiyat: MY ile üstel artar, yaşla düşer. Eşik sunucunun `auction.basePrice` eşiği (62;
 * Hamıbıra kararı, 2026-12-09); yaş çarpanı mock'a özgü kabadır.
 */
export function mockBasePrice(ca: number, age: number): number {
  const ageFactor = age <= 21 ? 1.3 : age <= 27 ? 1 : age <= 30 ? 0.8 : 0.5;
  return round(250_000 * 1.06 ** (ca - 62) * ageFactor, 10_000);
}
export const salaryOf = (ca: number, age: number) => round(mockBasePrice(ca, age) * 0.18, 1_000);
export const contractOf = (age: number) => (age <= 23 ? 3 : age <= 29 ? 2 : 1);

const OPENING = 14_000_000;
const LEAGUE_SHARE = 6_000_000;
/** Maaş tavanı = ortak gelir × bu kat (GAME_DESIGN: "belirli bir katı"). Herkes için aynı. */
const WAGE_CAP_MULTIPLE = 0.6;
const WIN_BONUS = 150_000;
const DRAW_BONUS = 50_000;
const SEASON_ROUNDS = (clubs.length - 1) * 2;
const DAY = 86_400_000;
/** A takımın en az oyuncu sayısı (`league.squadMin`). */
export const SQUAD_MIN = 18;

export const wageCap = () => round(LEAGUE_SHARE * WAGE_CAP_MULTIPLE, 100_000);

/**
 * Sözleşme durumu (mock; GAME_DESIGN › Satış, serbest bırakma ve sözleşme ayrıntıları). Yenilenen
 * oyuncunun maaşı ve kalan sezonu burada; havuza konan oyuncular `listedPlayers` içinde.
 */
const renewed = new Map<string, { salary: number; seasonsLeft: number }>();
export const listedPlayers = new Set<string>();
/** Oynanmış maçların maaşı, kadro ilk değiştiği andaki toplamdan (geçmiş yeniden yazılmasın). */
const pastWages = new Map<string, number>();
export const freezePastWages = (clubId: string) => {
  if (!pastWages.has(clubId)) pastWages.set(clubId, squadWages(clubId));
};
export function resetContracts() {
  renewed.clear();
  listedPlayers.clear();
  pastWages.clear();
}

type WagePlayer = Pick<PlayerPublic, "id" | "currentAbility" | "age">;
export const salaryOfPlayer = (p: WagePlayer) =>
  renewed.get(p.id)?.salary ?? salaryOf(p.currentAbility, p.age);
export const seasonsLeftOf = (p: WagePlayer) => renewed.get(p.id)?.seasonsLeft ?? contractOf(p.age);
/** Serbest bırakma tazminatı: kalan sözleşmenin yarısı. */
export const releaseCostOf = (p: WagePlayer) =>
  round(salaryOfPlayer(p) * seasonsLeftOf(p) * 0.5, 1_000);

/** Lige direkt satış oranı (`economy.quickSaleRate`; Hamıbıra kararı, 2026-12-05). */
const QUICK_SALE_RATE = 0.75;
/** Lige direkt satış fiyatı: taban fiyatın %75'i. */
export const quickSalePriceOf = (p: WagePlayer) =>
  round(mockBasePrice(p.currentAbility, p.age) * QUICK_SALE_RATE, 10_000);

/**
 * Dolgu gençler (GAME_DESIGN › PAF takım ve altyapı › Dolgu genç): PAF mock'u doldurur; işaret A
 * takıma alınınca da kalır. 21 yaşını geçene kadar lige satılamaz.
 */
export const fillerIds = new Set<string>();
export const isLockedFiller = (p: Pick<PlayerPublic, "id" | "age">) =>
  fillerIds.has(p.id) && p.age <= YOUTH_MAX_AGE;

/** Avcının haftalık önerisinden alınan gençler: dolgu gençle aynı kilit. */
export const weeklyIds = new Set<string>();
export const isLockedWeekly = (p: Pick<PlayerPublic, "id" | "age">) =>
  weeklyIds.has(p.id) && p.age <= YOUTH_MAX_AGE;

/** Finans sayfasındaki maaş satırı (yenileme teklifi, tazminat, havuz durumu dahil). */
export function wageOf(
  p: WagePlayer & Pick<PlayerPublic, "firstName" | "lastName" | "position" | "loan">,
): PlayerWage {
  const left = seasonsLeftOf(p);
  if (p.loan) {
    // Kiralık oyuncu: yenileme, bırakma ve hızlı satış yok.
    return {
      playerId: p.id,
      name: `${p.firstName} ${p.lastName}`,
      position: p.position,
      salary: salaryOfPlayer(p),
      contractSeasonsLeft: left,
      renewal: null,
      listed: false,
      onLoan: true,
    };
  }
  return {
    playerId: p.id,
    name: `${p.firstName} ${p.lastName}`,
    position: p.position,
    salary: salaryOfPlayer(p),
    contractSeasonsLeft: left,
    renewal:
      left === 1 ? { salary: salaryOf(p.currentAbility, p.age), seasons: contractOf(p.age) } : null,
    releaseCost: releaseCostOf(p),
    listed: listedPlayers.has(p.id),
    ...(listedPlayers.has(p.id) || isLockedFiller(p) || isLockedWeekly(p)
      ? {}
      : { quickSalePrice: quickSalePriceOf(p) }),
    ...(isLockedFiller(p) ? { youthFiller: true as const } : {}),
    ...(isLockedWeekly(p) ? { youthWeekly: true as const } : {}),
  };
}

export const squadWages = (clubId: string) =>
  (playersByClub.get(clubId) ?? []).reduce((s, p) => s + salaryOfPlayer(p), 0);

/** Sözleşmeyi yenile: yalnızca son sezonunda; maaş güncel MY ve yaşa göre, süre yaşa göre. */
export function renewPlayer(clubId: string, p: WagePlayer): string | null {
  if (seasonsLeftOf(p) !== 1) return "not_renewable";
  const salary = salaryOf(p.currentAbility, p.age);
  if (squadWages(clubId) - salaryOfPlayer(p) + salary > wageCap()) return "wage_cap_exceeded";
  freezePastWages(clubId);
  renewed.set(p.id, { salary, seasonsLeft: 1 + contractOf(p.age) });
  return null;
}

/** Serbest bırak: tazminat bütçeden düşer, oyuncu kadrodan çıkar. */
export function releasePlayer(clubId: string, p: WagePlayer, available: number, now = Date.now()) {
  const squad = playersByClub.get(clubId) ?? [];
  const cost = releaseCostOf(p);
  if (listedPlayers.has(p.id)) return { error: "player_listed" } as const;
  if (squad.length - 1 < SQUAD_MIN) return { error: "squad_too_small" } as const;
  if (cost > available) return { error: "insufficient_funds" } as const;
  freezePastWages(clubId);
  addTransaction(clubId, {
    id: `${clubId}-release-${p.id}`,
    at: new Date(now).toISOString(),
    kind: "releaseCompensation",
    amount: -cost,
    description: "Serbest bırakma tazminatı",
  });
  playersByClub.set(
    clubId,
    squad.filter((x) => x.id !== p.id),
  );
  renewed.delete(p.id);
  return { cost } as const;
}

/**
 * Lige direkt sat: taban fiyatın %75'i bütçeye girer, oyuncu kadrodan çıkar (sunucuda serbest kalıp
 * sıradaki dönemin havuzuna düşer). Havuzdaki oyuncu satılamaz; A takım en az 18 kalır.
 */
/** Admin bütçe düzeltmesi: bütçe hareketi olarak yazılır (bütçe eksiye düşebilir). */
export function adjustBudget(clubId: string, amount: number, reason: string, now = Date.now()) {
  const before = budgetOf(clubId);
  addTransaction(clubId, {
    id: `${clubId}-adjust-${now}-${amount}`,
    at: new Date(now).toISOString(),
    kind: "adminAdjustment",
    amount,
    description: `Admin düzeltmesi: ${reason}`,
  });
  return { before, after: before + amount };
}

export function sellPlayer(clubId: string, p: WagePlayer, now = Date.now()) {
  const squad = playersByClub.get(clubId) ?? [];
  if (isLockedFiller(p)) return { error: "youth_filler" } as const;
  if (isLockedWeekly(p)) return { error: "youth_weekly" } as const;
  if (listedPlayers.has(p.id)) return { error: "player_listed" } as const;
  if (squad.length - 1 < SQUAD_MIN) return { error: "squad_too_small" } as const;
  const price = quickSalePriceOf(p);
  freezePastWages(clubId);
  addTransaction(clubId, {
    id: `${clubId}-sale-${p.id}`,
    at: new Date(now).toISOString(),
    kind: "transferSale",
    amount: price,
    description: "Lige satış",
  });
  playersByClub.set(
    clubId,
    squad.filter((x) => x.id !== p.id),
  );
  renewed.delete(p.id);
  return { price } as const;
}

/** Oynanmış maçlar (skor için motor çalışır; oynanmış maç listesi değişmedikçe önbellekte). */
let scoresKey = "";
let scored: ReturnType<typeof fixturesWithScores> = [];
function playedMatches() {
  const key = fixtures
    .filter((f) => f.status === "played")
    .map((f) => f.id + f.seedHash)
    .join();
  if (key !== scoresKey) {
    scoresKey = key;
    scored = fixturesWithScores().filter((f) => f.status === "played" && f.score);
  }
  return scored;
}

/** Sonradan eklenen hareketler (ör. hoca tazminatı). `resetExtraTransactions` ile temizlenir. */
const extra = new Map<string, FinanceTransaction[]>();
export function addTransaction(clubId: string, tx: FinanceTransaction) {
  extra.set(clubId, [...(extra.get(clubId) ?? []), tx]);
}
export function resetExtraTransactions() {
  extra.clear();
}

export const currentSeason = () => Math.max(...fixtures.map((f) => f.season));

function clubTransactions(clubId: string): FinanceTransaction[] {
  const seasonStart = Date.parse(fixtures[0]!.scheduledAt) - 7 * DAY;
  const at = (ms: number) => new Date(ms).toISOString();
  const tx: FinanceTransaction[] = [
    {
      id: `${clubId}-tx-open`,
      at: at(seasonStart),
      kind: "opening",
      amount: OPENING,
      description: "Sezon başı bakiye",
    },
    {
      id: `${clubId}-tx-share`,
      at: at(seasonStart + 60_000),
      kind: "leagueShare",
      amount: LEAGUE_SHARE,
      description: "Lig ortak geliri (sezonluk)",
    },
  ];
  const ci = clubs.findIndex((c) => c.id === clubId);
  const weekly = Math.round((pastWages.get(clubId) ?? squadWages(clubId)) / SEASON_ROUNDS);
  for (const f of playedMatches()) {
    const home = f.homeClubId === clubId;
    if (!home && f.awayClubId !== clubId) continue;
    const t = Date.parse(f.scheduledAt) + 2 * 3_600_000;
    const rival = clubs.find((c) => c.id === (home ? f.awayClubId : f.homeClubId))?.name ?? "?";
    if (home) {
      const tickets = round(180_000 + ((ci * 7_919 + f.round * 104_729) % 60_000), 1_000);
      tx.push({
        id: `${f.id}-tickets`,
        at: at(t),
        kind: "tickets",
        amount: tickets,
        description: `Bilet geliri: ${rival} maçı`,
      });
    }
    const mine = home ? f.score!.home : f.score!.away;
    const theirs = home ? f.score!.away : f.score!.home;
    const bonus = mine > theirs ? WIN_BONUS : mine === theirs ? DRAW_BONUS : 0;
    if (bonus) {
      tx.push({
        id: `${f.id}-bonus`,
        at: at(t + 1),
        kind: "performance",
        amount: bonus,
        description: `${mine > theirs ? "Galibiyet" : "Beraberlik"} primi: ${rival}`,
      });
    }
    tx.push({
      id: `${f.id}-wages`,
      at: at(t + 2),
      kind: "playerWages",
      amount: -weekly,
      description: `Oyuncu maaşları, ${f.round}. hafta`,
    });
  }
  tx.push(...(extra.get(clubId) ?? []));
  return tx.sort((a, b) => b.at.localeCompare(a.at));
}

export function budgetOf(clubId: string): number {
  return clubTransactions(clubId).reduce((s, t) => s + t.amount, 0);
}

export function financeSummary(clubId: string): ClubFinanceSummary {
  return { clubId, budget: budgetOf(clubId), wageTotal: squadWages(clubId), wageCap: wageCap() };
}

export function financeDetail(clubId: string, blocked: number): ClubFinanceDetail {
  const transactions = clubTransactions(clubId);
  const sum = (kind: FinanceTransaction["kind"]) =>
    Math.abs(transactions.filter((t) => t.kind === kind).reduce((s, t) => s + t.amount, 0));
  const summary = financeSummary(clubId);
  const wages: PlayerWage[] = (playersByClub.get(clubId) ?? [])
    .map(wageOf)
    .sort((a, b) => b.salary - a.salary);
  return {
    summary,
    season: currentSeason(),
    blocked,
    available: Math.max(0, summary.budget - blocked),
    income: INCOME_KINDS.map((kind) => ({
      kind,
      amount: sum(kind),
    })),
    expenses: (
      [
        "playerWages",
        "coachWages",
        "facilityUpkeep",
        "investment",
        "transferPurchase",
        "releaseCompensation",
      ] as const
    ).map((kind) => ({ kind, amount: sum(kind) })),
    wages,
    transactions,
  };
}
