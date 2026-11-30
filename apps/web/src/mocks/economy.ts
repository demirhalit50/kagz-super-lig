/**
 * Mock ekonomi: maaş, sözleşme, taban fiyat, bütçe ve finans ayrıntısı. Açık artırma ve finans
 * mock'u aynı sayıları buradan okur. Sayılar yalnızca mock içindir; gerçek değerler sunucudaki
 * `settings`'ten gelir (GAME_DESIGN > Ekonomi: ortak gelir %60, bilet %25, performans %15).
 */
import type {
  ClubFinanceDetail,
  ClubFinanceSummary,
  FinanceTransaction,
  PlayerWage,
} from "@kagz/shared";
import { clubs, fixtures, fixturesWithScores, playersByClub } from "./data";

export const round = (v: number, to: number) => Math.max(to, Math.round(v / to) * to);

/** Mock taban fiyat: MY ile üstel artar, yaşla düşer. */
export function mockBasePrice(ca: number, age: number): number {
  const ageFactor = age <= 21 ? 1.3 : age <= 27 ? 1 : age <= 30 ? 0.8 : 0.5;
  return round(250_000 * 1.06 ** (ca - 50) * ageFactor, 10_000);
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

export const wageCap = () => round(LEAGUE_SHARE * WAGE_CAP_MULTIPLE, 100_000);

export const squadWages = (clubId: string) =>
  (playersByClub.get(clubId) ?? []).reduce((s, p) => s + salaryOf(p.currentAbility, p.age), 0);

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
  const weekly = Math.round(squadWages(clubId) / SEASON_ROUNDS);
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
    .map((p) => ({
      playerId: p.id,
      name: `${p.firstName} ${p.lastName}`,
      position: p.position,
      salary: salaryOf(p.currentAbility, p.age),
      contractSeasonsLeft: contractOf(p.age),
    }))
    .sort((a, b) => b.salary - a.salary);
  return {
    summary,
    season: currentSeason(),
    blocked,
    available: Math.max(0, summary.budget - blocked),
    income: (["leagueShare", "tickets", "performance", "transferSale"] as const).map((kind) => ({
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
