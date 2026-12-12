import {
  AWARD_KINDS,
  HEAD_TO_HEAD_RECENT,
  type Competition,
  type Division,
  type HeadToHead,
  type HeadToHeadMatch,
  type ManagerAward,
  type ManagerClub,
  type ManagerLeagueFinish,
  type ManagerProfile,
  type ManagerRecord,
  type ManagerRef,
  type ManagerSummary,
  type ManagerTitle,
  type ManagerTournamentTitle,
} from "@kagz/shared";
import { and, asc, desc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { activeClub } from "../db/active-clubs";
import type { Db } from "../db/client";
import {
  awardCandidates,
  clubs,
  cupRounds,
  cupTies,
  fixtures,
  matches,
  seasons,
  tournaments,
  tournamentTies,
  users,
} from "../db/schema";
import { walletTransactions } from "../db/schema-social";
import { badRequest, notFound } from "../http/errors";
import { isExhibition } from "./competition";
import { divisionMapOf, divisionTable } from "./divisions";
import { managerOfMonthAwards } from "../social/manager-of-month";
import { achievedSeasonGoals } from "./season-goals";

/**
 * Menajer sayfası ve ikili geçmiş (GAME_DESIGN › Menajer sayfası ve ikili geçmiş; sözleşme shared
 * `manager.ts`). Ayrı tablo yok: her maçın iki menajeri `matches` satırındadır
 * (`homeManagerUserId` / `awayManagerUserId`, maç başlarken kulübün sahibi), her şey bu kayıtlardan
 * hesaplanır. Kulüp el değiştirse de kayıt menajerle kalır.
 * - Yalnızca kesinleşmiş (`played`) maçlar sayılır: yayını süren maçın sonucu sızmaz.
 * - Hükmen biten maç sayılara girmez; yalnızca "sezon biterken kulübü kim yönetiyordu" sorusunda
 *   kullanılır (son lig maçı hükmen bittiyse o da kayıttır).
 * - Lig sırası, lig şampiyonluğu ve oyuncu ödülleri: sezonun son lig maçında kulübü yönetene.
 *   Kupa: finali yönetene.
 * - Dostluk ve Salı Turnuvası maçı resmi sayılara girmez; ikili geçmişte ayrı satırlardadır. Salı
 *   Turnuvası şampiyonluğu (ayrı liste) finali yönetene yazılır.
 */

export interface ManagedMatch {
  fixtureId: string;
  season: number;
  competition: Competition;
  scheduledAt: Date;
  homeClubId: string;
  awayClubId: string;
  homeScore: number;
  awayScore: number;
  penalties: { home: number; away: number } | null;
  forfeit: boolean;
  /** Ev sahibinin ve deplasmanın menajeri (bot ya da sahipsiz kulüpte null). */
  home: string | null;
  away: string | null;
}

type Side = "home" | "away";

/** Menajerin o maçtaki tarafı; maçı yönetmediyse null. */
export const sideOf = (m: ManagedMatch, userId: string): Side | null =>
  m.home === userId ? "home" : m.away === userId ? "away" : null;

const official = (m: ManagedMatch) => !isExhibition(m.competition) && !m.forfeit;
const friendly = (m: ManagedMatch) => m.competition === "friendly" && !m.forfeit;
const tournament = (m: ManagedMatch) => m.competition === "tournament" && !m.forfeit;

export const emptyRecord = (): ManagerRecord => ({
  played: 0,
  wins: 0,
  draws: 0,
  losses: 0,
  goalsFor: 0,
  goalsAgainst: 0,
});

/** Menajerin maç sayıları: skora göre (penaltı atışlarıyla biten maç beraberliktir). */
export function recordOf(list: ManagedMatch[], userId: string): ManagerRecord {
  const out = emptyRecord();
  for (const m of list) {
    const side = sideOf(m, userId);
    if (!side) continue;
    const [gf, ga] = side === "home" ? [m.homeScore, m.awayScore] : [m.awayScore, m.homeScore];
    out.played++;
    out.goalsFor += gf;
    out.goalsAgainst += ga;
    if (gf > ga) out.wins++;
    else if (gf < ga) out.losses++;
    else out.draws++;
  }
  return out;
}

/** Menajerin resmi maçları (hükmen bitenler hariç). */
export const officialMatches = (list: ManagedMatch[], userId: string) =>
  list.filter((m) => official(m) && sideOf(m, userId) !== null);

/** En az bir resmi maç yönettiği sezon sayısı. */
export const seasonsManaged = (list: ManagedMatch[], userId: string) =>
  new Set(officialMatches(list, userId).map((m) => m.season)).size;

/** Yönettiği kulüpler (resmi maçlardan), yeniden eskiye. */
export function clubsManaged(
  list: ManagedMatch[],
  userId: string,
  clubName: (clubId: string) => string,
): ManagerClub[] {
  const out = new Map<string, ManagerClub>();
  for (const m of officialMatches(list, userId)) {
    const clubId = sideOf(m, userId) === "home" ? m.homeClubId : m.awayClubId;
    const c = out.get(clubId) ?? {
      clubId,
      clubName: clubName(clubId),
      firstSeason: m.season,
      lastSeason: m.season,
      played: 0,
    };
    c.firstSeason = Math.min(c.firstSeason, m.season);
    c.lastSeason = Math.max(c.lastSeason, m.season);
    c.played++;
    out.set(clubId, c);
  }
  return [...out.values()].sort(
    (a, b) => b.lastSeason - a.lastSeason || b.firstSeason - a.firstSeason || b.played - a.played,
  );
}

const key = (season: number, clubId: string) => `${season}:${clubId}`;

/**
 * Sezon biterken kulübü yöneten: kulübün o sezondaki son lig maçının menajeri (hükmen biten maç
 * dahil; bot ya da sahipsizse null). Liste maç saatine göre sıralı olmalı.
 */
export function seasonEndManagers(list: ManagedMatch[]): Map<string, string | null> {
  const out = new Map<string, string | null>();
  for (const m of list) {
    if (m.competition !== "league") continue;
    out.set(key(m.season, m.homeClubId), m.home);
    out.set(key(m.season, m.awayClubId), m.away);
  }
  return out;
}

const toMatch = (m: ManagedMatch, managerSide: Side): HeadToHeadMatch => ({
  fixtureId: m.fixtureId,
  season: m.season,
  competition: m.competition,
  scheduledAt: m.scheduledAt.toISOString(),
  homeClubId: m.homeClubId,
  awayClubId: m.awayClubId,
  homeScore: m.homeScore,
  awayScore: m.awayScore,
  penalties: m.penalties,
  managerSide,
});

/** İki menajerin ikili geçmişi (`manager` açısından). Liste maç saatine göre sıralı olmalı. */
export function headToHeadOf(
  list: ManagedMatch[],
  manager: ManagerRef,
  opponent: ManagerRef,
): HeadToHead {
  const between = list.filter((m) => {
    const side = sideOf(m, manager.userId);
    return side !== null && (side === "home" ? m.away : m.home) === opponent.userId;
  });
  const games = between.filter(official);
  const margin = (m: ManagedMatch) => Math.abs(m.homeScore - m.awayScore);
  const goals = (m: ManagedMatch) => m.homeScore + m.awayScore;
  // En farklı maç: fark, sonra toplam gol, sonra yeni olan.
  const biggest = games.reduce<ManagedMatch | null>(
    (best, m) =>
      !best || margin(m) > margin(best) || (margin(m) === margin(best) && goals(m) >= goals(best))
        ? m
        : best,
    null,
  );
  const row = (m: ManagedMatch) => toMatch(m, sideOf(m, manager.userId)!);
  return {
    manager,
    opponent,
    record: recordOf(games, manager.userId),
    biggestMargin: biggest ? row(biggest) : null,
    recent: games.slice(-HEAD_TO_HEAD_RECENT).reverse().map(row),
    friendly: recordOf(between.filter(friendly), manager.userId),
    tournament: recordOf(between.filter(tournament), manager.userId),
  };
}

// --- Veritabanı ---

/** Maç başlarken iki kulübün sahipleri: `matches` satırına yazılır (bot ya da sahipsizse null). */
export async function fixtureManagers(
  db: Db,
  fixture: { homeClubId: string; awayClubId: string },
): Promise<{ homeManagerUserId: string | null; awayManagerUserId: string | null }> {
  const rows = await db
    .select({ id: clubs.id, owner: clubs.ownerUserId })
    .from(clubs)
    .where(inArray(clubs.id, [fixture.homeClubId, fixture.awayClubId]));
  const owner = (clubId: string) => rows.find((r) => r.id === clubId)?.owner ?? null;
  return {
    homeManagerUserId: owner(fixture.homeClubId),
    awayManagerUserId: owner(fixture.awayClubId),
  };
}

/** Kesinleşmiş, en az bir tarafında menajer olan bütün maçlar; maç saatine göre. */
async function managedMatches(db: Db): Promise<ManagedMatch[]> {
  const rows = await db
    .select({
      fixtureId: fixtures.id,
      season: fixtures.season,
      competition: fixtures.competition,
      scheduledAt: fixtures.scheduledAt,
      homeClubId: fixtures.homeClubId,
      awayClubId: fixtures.awayClubId,
      forfeit: fixtures.forfeit,
      homeScore: matches.homeScore,
      awayScore: matches.awayScore,
      penaltiesHome: matches.penaltiesHome,
      penaltiesAway: matches.penaltiesAway,
      home: matches.homeManagerUserId,
      away: matches.awayManagerUserId,
    })
    .from(fixtures)
    .innerJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(
      and(
        eq(fixtures.status, "played"),
        or(isNotNull(matches.homeManagerUserId), isNotNull(matches.awayManagerUserId)),
      ),
    )
    .orderBy(asc(fixtures.scheduledAt), asc(fixtures.id));
  return rows.map(({ penaltiesHome, penaltiesAway, ...r }) => ({
    ...r,
    penalties:
      penaltiesHome !== null && penaltiesAway !== null
        ? { home: penaltiesHome, away: penaltiesAway }
        : null,
  }));
}

/** Menajerler: şu an kulübü olan ya da en az bir maç yönetmiş kullanıcılar. */
async function managerRefs(db: Db, list: ManagedMatch[]): Promise<Map<string, ManagerRef>> {
  const owners = await db
    .select({ userId: clubs.ownerUserId, clubId: clubs.id })
    .from(clubs)
    .where(and(isNotNull(clubs.ownerUserId), activeClub()));
  const clubOf = new Map(owners.map((o) => [o.userId!, o.clubId]));
  const ids = new Set<string>(clubOf.keys());
  for (const m of list) {
    if (m.home) ids.add(m.home);
    if (m.away) ids.add(m.away);
  }
  if (ids.size === 0) return new Map();
  const rows = await db
    .select({ id: users.id, name: users.displayName })
    .from(users)
    .where(inArray(users.id, [...ids]));
  return new Map(
    rows.map((u) => [u.id, { userId: u.id, name: u.name, clubId: clubOf.get(u.id) ?? null }]),
  );
}

interface LeagueFinish extends ManagerLeagueFinish {
  userId: string;
  /** Genel sıra (önce Süper Lig, sonra 1. Lig): en iyi sıra buna göre seçilir. */
  general: number;
  champion: boolean;
}

/** Biten (iptal edilmemiş) sezonların lig sıraları, sezon biterken kulübü yöneten menajerle. */
async function leagueFinishes(db: Db, list: ManagedMatch[]): Promise<LeagueFinish[]> {
  const atEnd = seasonEndManagers(list);
  const ended = await db
    .select({ season: seasons.season })
    .from(seasons)
    .where(and(isNotNull(seasons.endedAt), isNull(seasons.cancelledAt)))
    .orderBy(asc(seasons.season));
  const out: LeagueFinish[] = [];
  for (const { season } of ended) {
    const map = await divisionMapOf(db, season);
    const divisions: (Division | null)[] = map ? ["super", "first"] : [null];
    let offset = 0;
    for (const division of divisions) {
      const table = await divisionTable(db, season, division);
      for (const row of table) {
        const userId = atEnd.get(key(season, row.clubId));
        if (!userId || row.played === 0) continue;
        out.push({
          userId,
          season,
          clubId: row.clubId,
          position: row.position,
          ...(division ? { division } : {}),
          general: offset + row.position,
          champion: row.position === 1,
        });
      }
      offset += table.length;
    }
  }
  return out;
}

/** Kupa şampiyonlukları: finali kazanan kulübü o maçta yöneten menajere. */
async function cupTitles(db: Db): Promise<(ManagerTitle & { userId: string })[]> {
  const rows = await db
    .select({
      season: cupTies.season,
      winnerClubId: cupTies.winnerClubId,
      homeClubId: fixtures.homeClubId,
      home: matches.homeManagerUserId,
      away: matches.awayManagerUserId,
    })
    .from(cupTies)
    .innerJoin(
      cupRounds,
      and(eq(cupRounds.season, cupTies.season), eq(cupRounds.position, cupTies.position)),
    )
    .innerJoin(fixtures, eq(fixtures.id, cupTies.fixtureId))
    .innerJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(
      and(
        eq(cupRounds.key, "final"),
        isNotNull(cupTies.winnerClubId),
        eq(fixtures.status, "played"),
      ),
    );
  return rows.flatMap((r) => {
    const userId = r.winnerClubId === r.homeClubId ? r.home : r.away;
    return userId
      ? [{ userId, kind: "cup" as const, season: r.season, clubId: r.winnerClubId! }]
      : [];
  });
}

/** Salı Turnuvası şampiyonlukları (yeniden eskiye): finali kazanan kulübü o maçta yöneten menajere. */
async function tournamentTitles(db: Db): Promise<(ManagerTournamentTitle & { userId: string })[]> {
  const rows = await db
    .select({
      tournamentId: tournaments.id,
      season: tournaments.season,
      startsAt: tournaments.startsAt,
      clubId: tournaments.championClubId,
      round: tournamentTies.round,
      homeClubId: fixtures.homeClubId,
      home: matches.homeManagerUserId,
      away: matches.awayManagerUserId,
    })
    .from(tournaments)
    .innerJoin(
      tournamentTies,
      and(
        eq(tournamentTies.tournamentId, tournaments.id),
        eq(tournamentTies.winnerClubId, tournaments.championClubId),
      ),
    )
    .innerJoin(fixtures, eq(fixtures.id, tournamentTies.fixtureId))
    .innerJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(and(eq(tournaments.status, "finished"), eq(fixtures.status, "played")))
    // Şampiyonun kazandığı son eşleşme finaldir.
    .orderBy(desc(tournaments.startsAt), desc(tournamentTies.round));
  const seen = new Set<string>();
  return rows.flatMap((r) => {
    if (seen.has(r.tournamentId)) return [];
    seen.add(r.tournamentId);
    const userId = r.clubId === r.homeClubId ? r.home : r.away;
    return userId && r.clubId
      ? [
          {
            userId,
            tournamentId: r.tournamentId,
            season: r.season,
            startsAt: r.startsAt.toISOString(),
            clubId: r.clubId,
          },
        ]
      : [];
  });
}

const leagueTitle = (f: LeagueFinish): ManagerTitle => ({
  kind: "league",
  season: f.season,
  clubId: f.clubId,
  ...(f.division ? { division: f.division } : {}),
});

/** Yeniden eskiye; aynı sezonda önce lig. */
const sortTitles = (list: ManagerTitle[]) =>
  [...list].sort(
    (a, b) => b.season - a.season || Number(a.kind === "cup") - Number(b.kind === "cup"),
  );

/** Açıklanmış sezon ödülleri: ödül anındaki kulübü sezon biterken yöneten menajere. */
async function playerAwards(
  db: Db,
  list: ManagedMatch[],
): Promise<(ManagerAward & { userId: string })[]> {
  const atEnd = seasonEndManagers(list);
  const rows = await db
    .select({
      season: awardCandidates.season,
      kind: awardCandidates.kind,
      playerId: awardCandidates.playerId,
      playerName: awardCandidates.playerName,
      clubId: awardCandidates.clubId,
    })
    .from(awardCandidates)
    .where(and(eq(awardCandidates.winner, true), isNotNull(awardCandidates.clubId)));
  const order = (kind: ManagerAward["kind"]) => AWARD_KINDS.indexOf(kind);
  // Yeniden eskiye; aynı sezonda ödül sırası (Kürdon'dor, Puskás, genç oyuncu, Yılın Çöpü).
  return rows
    .sort((a, b) => b.season - a.season || order(a.kind) - order(b.kind))
    .flatMap((r) => {
      const userId = atEnd.get(key(r.season, r.clubId!));
      return userId ? [{ ...r, clubId: r.clubId!, userId }] : [];
    });
}

/** İddiadaki net jeton kazancı: ödenenler eksi yatırılanlar (maç öncesi ve canlı). */
async function bettingNet(db: Db, userId: string): Promise<number> {
  const [row] = await db
    .select({ net: sql<number>`coalesce(sum(${walletTransactions.amount}), 0)::int` })
    .from(walletTransactions)
    .where(
      and(
        eq(walletTransactions.userId, userId),
        inArray(walletTransactions.kind, ["stake", "payout"]),
      ),
    );
  return row?.net ?? 0;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Menajerler listesi: galibiyete, sonra maça, sonra ada göre. */
export async function listManagers(db: Db): Promise<ManagerSummary[]> {
  const list = await managedMatches(db);
  const refs = await managerRefs(db, list);
  const titles = new Map<string, number>();
  const count = (userId: string) => titles.set(userId, (titles.get(userId) ?? 0) + 1);
  for (const f of await leagueFinishes(db, list)) if (f.champion) count(f.userId);
  for (const t of await cupTitles(db)) count(t.userId);
  return [...refs.values()]
    .map((manager) => ({
      manager,
      seasons: seasonsManaged(list, manager.userId),
      record: recordOf(officialMatches(list, manager.userId), manager.userId),
      titles: titles.get(manager.userId) ?? 0,
    }))
    .sort(
      (a, b) =>
        b.record.wins - a.record.wins ||
        b.record.played - a.record.played ||
        a.manager.name.localeCompare(b.manager.name, "tr"),
    );
}

export async function managerProfile(db: Db, userId: string): Promise<ManagerProfile> {
  if (!UUID.test(userId)) throw notFound("Menajer");
  const list = await managedMatches(db);
  const manager = (await managerRefs(db, list)).get(userId);
  if (!manager) throw notFound("Menajer");

  const finishes = (await leagueFinishes(db, list)).filter((f) => f.userId === userId);
  // En iyi sıra: genel sıraya göre, eşitlikte yeni sezon.
  const best = finishes.reduce<LeagueFinish | null>(
    (b, f) =>
      !b || f.general < b.general || (f.general === b.general && f.season > b.season) ? f : b,
    null,
  );
  const cups = (await cupTitles(db)).filter((t) => t.userId === userId);
  const awards = (await playerAwards(db, list)).filter((a) => a.userId === userId);
  const tuesdays = (await tournamentTitles(db)).filter((t) => t.userId === userId);
  const games = officialMatches(list, userId);
  const clubIds = [...new Set(games.flatMap((m) => [m.homeClubId, m.awayClubId]))];
  const names = new Map(
    (clubIds.length
      ? await db
          .select({ id: clubs.id, name: clubs.name })
          .from(clubs)
          .where(inArray(clubs.id, clubIds))
      : []
    ).map((c) => [c.id, c.name]),
  );

  return {
    manager,
    seasons: seasonsManaged(list, userId),
    record: recordOf(games, userId),
    titles: sortTitles([
      ...finishes.filter((f) => f.champion).map(leagueTitle),
      ...cups.map(({ userId: _userId, ...t }) => t),
    ]),
    bestLeagueFinish: best
      ? {
          season: best.season,
          clubId: best.clubId,
          position: best.position,
          ...(best.division ? { division: best.division } : {}),
        }
      : null,
    awards: awards.map(({ userId: _userId, ...a }) => a),
    bettingNet: await bettingNet(db, userId),
    clubs: clubsManaged(list, userId, (id) => names.get(id) ?? "?"),
    seasonGoals: await achievedSeasonGoals(db, userId),
    tournamentTitles: tuesdays.map(({ userId: _userId, ...t }) => t),
    managerOfMonth: await managerOfMonthAwards(db, userId),
  };
}

export async function headToHead(
  db: Db,
  userId: string,
  opponentUserId: string,
): Promise<HeadToHead> {
  if (!UUID.test(userId) || !UUID.test(opponentUserId)) throw notFound("Menajer");
  if (userId === opponentUserId) throw badRequest("İkili geçmiş iki ayrı menajer arasındadır");
  const list = await managedMatches(db);
  const refs = await managerRefs(db, list);
  const manager = refs.get(userId);
  const opponent = refs.get(opponentUserId);
  if (!manager || !opponent) throw notFound("Menajer");
  return headToHeadOf(list, manager, opponent);
}

/**
 * Bir maçın iki menajerinin ikili geçmişi (`manager` ev sahibinin menajeri). Maç başladıysa o maçı
 * yönetenler, başlamadıysa kulüplerin şu anki sahipleri. Taraflardan biri bot ya da sahipsizse null.
 */
export async function matchHeadToHead(db: Db, fixtureId: string): Promise<HeadToHead | null> {
  if (!UUID.test(fixtureId)) throw notFound("Maç");
  const [row] = await db
    .select({
      homeClubId: fixtures.homeClubId,
      awayClubId: fixtures.awayClubId,
      started: matches.fixtureId,
      home: matches.homeManagerUserId,
      away: matches.awayManagerUserId,
    })
    .from(fixtures)
    .leftJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(eq(fixtures.id, fixtureId));
  if (!row) throw notFound("Maç");
  const { homeManagerUserId: home, awayManagerUserId: away } = row.started
    ? { homeManagerUserId: row.home, awayManagerUserId: row.away }
    : await fixtureManagers(db, row);
  if (!home || !away || home === away) return null;
  const list = await managedMatches(db);
  const refs = await managerRefs(db, list);
  const manager = refs.get(home);
  const opponent = refs.get(away);
  if (!manager || !opponent) return null;
  return headToHeadOf(list, manager, opponent);
}
