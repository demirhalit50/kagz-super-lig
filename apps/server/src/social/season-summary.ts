import {
  type Competition,
  type Division,
  type ManagerRecord,
  type MatchRatings,
  type SeasonGoalKind,
  type SeasonGoalStatus,
  type SeasonSummaries,
  type SeasonSummaryBuy,
  type SeasonSummaryCard,
} from "@kagz/shared";
import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { activeClub } from "../db/active-clubs";
import type { Db } from "../db/client";
import {
  auctionLots,
  auctions,
  awardSeasons,
  bids,
  clubs,
  fixtures,
  matchEvents,
  matches,
  players,
  seasonGoals,
  seasons,
  users,
} from "../db/schema";
import { walletTransactions } from "../db/schema-social";
import { notFound } from "../http/errors";
import { official } from "../league/competition";
import { divisionMapOf, divisionTable } from "../league/divisions";
import { getSetting } from "../settings/service";

/**
 * Sezon özeti kartı (GAME_DESIGN › Sezon özeti kartı; sözleşme shared `season-summary.ts`). Tablo
 * yok: kart, ödül töreni açıklanmış (iptal edilmemiş) her sezon için kayıtlardan hesaplanır. Sayılar
 * menajerin o sezon yönettiği resmi maçlardandır (`matches.home/awayManagerUserId`; hükmen bitenler
 * hariç), kulüp el değiştirse de kayıt menajerle kalır.
 * - Kulüp: menajerin sezonda yönettiği son lig maçının kulübü. Lig sırası yalnızca sezonun son lig
 *   maçında kulübü o yönettiyse yazılır.
 * - Alım: kulübün o sezonun açık artırmalarında aldığı oyuncu; değeri "ödenen her euroya düşen maç
 *   puanı" (ortalama puan / bedel; bedel en az 100 bin € sayılır). En iyi ve en kötü alım bu orana
 *   göre; tek alım varsa en kötü alım yazılmaz.
 * - Puanlı sıralamalar (en yüksek puan, alımlar) en az `seasonSummary.minRatedMatches` maçla.
 */

/** Bedel bundan düşük sayılmaz: bedava oyuncunun oranı sonsuza gitmesin. */
const FEE_FLOOR = 100_000;

export interface SummaryMatch {
  fixtureId: string;
  season: number;
  competition: Competition;
  homeClubId: string;
  awayClubId: string;
  homeScore: number;
  awayScore: number;
  home: string | null;
  away: string | null;
  ratings: MatchRatings | null;
  /** Gol olayları (kendi kalesine gol hariç). */
  goals: { side: "home" | "away"; playerId: string | null }[];
}

export interface SummaryBuy {
  season: number;
  clubId: string;
  playerId: string;
  fee: number;
}

export interface SummaryContext {
  userId: string;
  /** Ödül töreni açıklanmış sezonlar. */
  seasons: number[];
  /** Maç saatine göre sıralı resmi maçlar (bütün menajerler; sezon sonu menajeri için). */
  matches: SummaryMatch[];
  buys: SummaryBuy[];
  minRatedMatches: number;
  clubName: (id: string) => string;
  userName: (id: string) => string;
  playerName: (id: string) => string;
  /** Kulübün o sezonki lig sırası ve ligi. */
  standing: (season: number, clubId: string) => { position: number; division?: Division } | null;
  seasonGoal: (
    season: number,
  ) => { kind: SeasonGoalKind; status: SeasonGoalStatus; reward: number | null } | null;
  bettingNet: (season: number) => number;
}

type Side = "home" | "away";
const sideOf = (m: SummaryMatch, userId: string): Side | null =>
  m.home === userId ? "home" : m.away === userId ? "away" : null;
const clubOf = (m: SummaryMatch, side: Side) => (side === "home" ? m.homeClubId : m.awayClubId);
const scoreOf = (m: SummaryMatch, side: Side) =>
  side === "home" ? ([m.homeScore, m.awayScore] as const) : ([m.awayScore, m.homeScore] as const);

function emptyRecord(): ManagerRecord {
  return { played: 0, wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0 };
}

/** Bir sezonun kartı; menajer o sezon resmi maç yönetmediyse null. */
export function seasonCard(ctx: SummaryContext, season: number): SeasonSummaryCard | null {
  const all = ctx.matches.filter((m) => m.season === season);
  const mine = all.flatMap((m) => {
    const side = sideOf(m, ctx.userId);
    return side ? [{ m, side }] : [];
  });
  if (mine.length === 0) return null;
  const leagueGames = mine.filter((g) => g.m.competition === "league");
  const last = (leagueGames.length ? leagueGames : mine).at(-1)!;
  const clubId = clubOf(last.m, last.side);

  // Sezon sonu menajeri: kulübün son lig maçını yöneten.
  const lastClubLeague = all
    .filter(
      (m) => m.competition === "league" && (m.homeClubId === clubId || m.awayClubId === clubId),
    )
    .at(-1);
  const endManager = lastClubLeague
    ? lastClubLeague.homeClubId === clubId
      ? lastClubLeague.home
      : lastClubLeague.away
    : null;
  const standing = endManager === ctx.userId ? ctx.standing(season, clubId) : null;

  const league = emptyRecord();
  const lost = new Map<string, { points: number; played: number }>();
  const goals = new Map<string, number>();
  const ratings = new Map<string, { sum: number; n: number; clubs: Set<string> }>();
  let biggest: SeasonSummaryCard["biggestWin"] = null;

  for (const { m, side } of mine) {
    const [gf, ga] = scoreOf(m, side);
    const club = clubOf(m, side);
    if (m.competition === "league") {
      league.played++;
      league.goalsFor += gf;
      league.goalsAgainst += ga;
      if (gf > ga) league.wins++;
      else if (gf < ga) league.losses++;
      else league.draws++;
      const opponent = side === "home" ? m.away : m.home;
      if (opponent && opponent !== ctx.userId) {
        const o = lost.get(opponent) ?? { points: 0, played: 0 };
        o.points += 3 - (gf > ga ? 3 : gf === ga ? 1 : 0);
        o.played++;
        lost.set(opponent, o);
      }
    }
    if (gf > ga) {
      const margin = gf - ga;
      const best = biggest ? biggest.goalsFor - biggest.goalsAgainst : -1;
      // Eşit farkta çok gollü olan, yine eşitse sonraki maç.
      if (margin > best || (margin === best && gf >= biggest!.goalsFor)) {
        const opponentClubId = side === "home" ? m.awayClubId : m.homeClubId;
        biggest = {
          fixtureId: m.fixtureId,
          competition: m.competition,
          opponentClubId,
          opponentClubName: ctx.clubName(opponentClubId),
          goalsFor: gf,
          goalsAgainst: ga,
        };
      }
    }
    for (const g of m.goals) {
      if (g.side === side && g.playerId) goals.set(g.playerId, (goals.get(g.playerId) ?? 0) + 1);
    }
    for (const r of m.ratings?.[side] ?? []) {
      const e = ratings.get(r.playerId) ?? { sum: 0, n: 0, clubs: new Set<string>() };
      e.sum += r.rating;
      e.n++;
      e.clubs.add(club);
      ratings.set(r.playerId, e);
    }
  }

  const round1 = (x: number) => Math.round(x * 10) / 10;
  const avg = (id: string) => {
    const e = ratings.get(id);
    return e && e.n >= ctx.minRatedMatches
      ? { averageRating: round1(e.sum / e.n), matches: e.n }
      : null;
  };

  const topScorer = [...goals].reduce<[string, number] | null>(
    (b, g) => (!b || g[1] > b[1] ? g : b),
    null,
  );
  const topRated = [...ratings.keys()]
    .map((id) => ({ id, a: avg(id) }))
    .filter((x) => x.a)
    .reduce<{ id: string; a: { averageRating: number; matches: number } } | null>(
      (b, x) =>
        !b ||
        x.a!.averageRating > b.a.averageRating ||
        (x.a!.averageRating === b.a.averageRating && x.a!.matches > b.a.matches)
          ? { id: x.id, a: x.a! }
          : b,
      null,
    );

  const managedClubs = new Set(mine.map((g) => clubOf(g.m, g.side)));
  const buys: (SeasonSummaryBuy & { value: number })[] = ctx.buys
    .filter((b) => b.season === season && managedClubs.has(b.clubId))
    .flatMap((b) => {
      const e = ratings.get(b.playerId);
      const a = e?.clubs.has(b.clubId) ? avg(b.playerId) : null;
      return a
        ? [
            {
              playerId: b.playerId,
              playerName: ctx.playerName(b.playerId),
              fee: b.fee,
              ...a,
              value: a.averageRating / Math.max(b.fee, FEE_FLOOR),
            },
          ]
        : [];
    })
    .sort((x, y) => y.value - x.value || x.fee - y.fee);
  const strip = ({ value: _v, ...b }: SeasonSummaryBuy & { value: number }) => b;

  const nemesis = [...lost]
    .filter(([, o]) => o.points > 0)
    .reduce<[string, { points: number; played: number }] | null>(
      (b, o) => (!b || o[1].points > b[1].points ? o : b),
      null,
    );

  return {
    season,
    clubId,
    clubName: ctx.clubName(clubId),
    ...(standing?.division ? { division: standing.division } : {}),
    position: standing?.position ?? null,
    league,
    topScorer: topScorer
      ? { playerId: topScorer[0], playerName: ctx.playerName(topScorer[0]), goals: topScorer[1] }
      : null,
    topRated: topRated
      ? { playerId: topRated.id, playerName: ctx.playerName(topRated.id), ...topRated.a }
      : null,
    bestBuy: buys[0] ? strip(buys[0]) : null,
    worstBuy: buys.length > 1 ? strip(buys.at(-1)!) : null,
    nemesis: nemesis
      ? {
          userId: nemesis[0],
          name: ctx.userName(nemesis[0]),
          pointsLost: nemesis[1].points,
          played: nemesis[1].played,
        }
      : null,
    biggestWin: biggest,
    seasonGoal: ctx.seasonGoal(season),
    bettingNet: ctx.bettingNet(season),
  };
}

/** Bütün kartlar, yeniden eskiye. */
export function seasonCards(ctx: SummaryContext): SeasonSummaryCard[] {
  return [...ctx.seasons]
    .sort((a, b) => b - a)
    .flatMap((s) => {
      const card = seasonCard(ctx, s);
      return card ? [card] : [];
    });
}

// --- Veritabanı ---

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function seasonSummaries(db: Db, userId: string, now: Date): Promise<SeasonSummaries> {
  if (!UUID.test(userId)) throw notFound("Menajer");
  const [user] = await db
    .select({ id: users.id, name: users.displayName })
    .from(users)
    .where(eq(users.id, userId));
  if (!user) throw notFound("Menajer");
  const [owned] = await db
    .select({ id: clubs.id })
    .from(clubs)
    .where(and(eq(clubs.ownerUserId, userId), activeClub()));
  const [anyMatch] = await db
    .select({ id: matches.fixtureId })
    .from(matches)
    .where(or(eq(matches.homeManagerUserId, userId), eq(matches.awayManagerUserId, userId)))
    .limit(1);
  if (!owned && !anyMatch) throw notFound("Menajer");
  const manager = { userId, name: user.name, clubId: owned?.id ?? null };

  const seasonRows = await db
    .select({ season: seasons.season, startsOn: seasons.startsOn, endedAt: seasons.endedAt })
    .from(seasons)
    .innerJoin(awardSeasons, eq(awardSeasons.season, seasons.season))
    .where(
      and(
        isNotNull(seasons.endedAt),
        isNull(seasons.cancelledAt),
        isNotNull(awardSeasons.revealedAt),
        lte(awardSeasons.revealedAt, now),
      ),
    );
  if (seasonRows.length === 0 || !anyMatch) return { manager, cards: [] };
  const seasonList = seasonRows.map((s) => s.season);

  const rows = await db
    .select({
      fixtureId: fixtures.id,
      season: fixtures.season,
      competition: fixtures.competition,
      homeClubId: fixtures.homeClubId,
      awayClubId: fixtures.awayClubId,
      homeScore: matches.homeScore,
      awayScore: matches.awayScore,
      home: matches.homeManagerUserId,
      away: matches.awayManagerUserId,
      ratings: matches.ratings,
    })
    .from(fixtures)
    .innerJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(
      and(
        inArray(fixtures.season, seasonList),
        eq(fixtures.status, "played"),
        eq(fixtures.forfeit, false),
        official(),
      ),
    )
    .orderBy(asc(fixtures.scheduledAt), asc(fixtures.id));
  const mineIds = rows
    .filter((r) => r.home === userId || r.away === userId)
    .map((r) => r.fixtureId);
  const goalRows = mineIds.length
    ? await db
        .select({
          fixtureId: matchEvents.fixtureId,
          side: matchEvents.side,
          playerId: matchEvents.playerId,
        })
        .from(matchEvents)
        .where(and(inArray(matchEvents.fixtureId, mineIds), eq(matchEvents.type, "goal")))
    : [];
  const goalsBy = new Map<string, SummaryMatch["goals"]>();
  for (const g of goalRows) {
    if (g.side !== "home" && g.side !== "away") continue;
    goalsBy.set(g.fixtureId, [
      ...(goalsBy.get(g.fixtureId) ?? []),
      { side: g.side, playerId: g.playerId },
    ]);
  }
  const list: SummaryMatch[] = rows.map((r) => ({ ...r, goals: goalsBy.get(r.fixtureId) ?? [] }));

  const clubIds = [
    ...new Set(
      list
        .filter((m) => m.home === userId || m.away === userId)
        .map((m) => (m.home === userId ? m.homeClubId : m.awayClubId)),
    ),
  ];
  const buyRows = clubIds.length
    ? await db
        .select({
          season: auctions.season,
          clubId: auctionLots.winnerClubId,
          playerId: auctionLots.playerId,
          fee: sql<number>`max(${bids.amount})::bigint`.mapWith(Number),
        })
        .from(auctionLots)
        .innerJoin(auctions, eq(auctions.id, auctionLots.auctionId))
        .innerJoin(
          bids,
          and(eq(bids.lotId, auctionLots.id), eq(bids.clubId, auctionLots.winnerClubId)),
        )
        .where(
          and(
            eq(auctionLots.status, "sold"),
            inArray(auctionLots.winnerClubId, clubIds),
            inArray(auctions.season, seasonList),
          ),
        )
        .groupBy(auctions.season, auctionLots.winnerClubId, auctionLots.playerId)
    : [];

  const nameIds = <T>(xs: (T | null | undefined)[]) => [...new Set(xs.filter((x): x is T => !!x))];
  const playerIds = nameIds([
    ...list.flatMap((m) => [
      ...m.goals.map((g) => g.playerId),
      ...(m.ratings?.home ?? []).map((r) => r.playerId),
      ...(m.ratings?.away ?? []).map((r) => r.playerId),
    ]),
    ...buyRows.map((b) => b.playerId),
  ]);
  const playerRows = playerIds.length
    ? await db
        .select({ id: players.id, firstName: players.firstName, lastName: players.lastName })
        .from(players)
        .where(inArray(players.id, playerIds))
    : [];
  const userIds = nameIds(list.flatMap((m) => [m.home, m.away]));
  const userRows = await db
    .select({ id: users.id, name: users.displayName })
    .from(users)
    .where(inArray(users.id, userIds));
  const allClubIds = nameIds(list.flatMap((m) => [m.homeClubId, m.awayClubId]));
  const clubRows = await db
    .select({ id: clubs.id, name: clubs.name })
    .from(clubs)
    .where(inArray(clubs.id, allClubIds));

  const standings = new Map<string, { position: number; division?: Division }>();
  for (const season of seasonList) {
    const map = await divisionMapOf(db, season);
    for (const division of map ? (["super", "first"] as const) : [null]) {
      for (const row of await divisionTable(db, season, division)) {
        if (row.played === 0) continue;
        standings.set(`${season}:${row.clubId}`, {
          position: row.position,
          ...(division ? { division } : {}),
        });
      }
    }
  }

  const goalRowsDb = await db
    .select({
      season: seasonGoals.season,
      kind: seasonGoals.kind,
      status: seasonGoals.status,
      reward: seasonGoals.reward,
    })
    .from(seasonGoals)
    .where(and(eq(seasonGoals.userId, userId), inArray(seasonGoals.season, seasonList)));

  const betting = new Map<number, number>();
  for (const s of seasonRows) {
    const [row] = await db
      .select({ net: sql<number>`coalesce(sum(${walletTransactions.amount}), 0)::int` })
      .from(walletTransactions)
      .where(
        and(
          eq(walletTransactions.userId, userId),
          inArray(walletTransactions.kind, ["stake", "payout"]),
          gte(walletTransactions.at, new Date(`${s.startsOn}T00:00:00Z`)),
          lte(walletTransactions.at, s.endedAt!),
        ),
      );
    betting.set(s.season, row?.net ?? 0);
  }

  const players_ = new Map(playerRows.map((p) => [p.id, `${p.firstName} ${p.lastName}`]));
  const userNames = new Map(userRows.map((u) => [u.id, u.name]));
  const clubNames = new Map(clubRows.map((c) => [c.id, c.name]));

  const cards = seasonCards({
    userId,
    seasons: seasonList,
    matches: list,
    buys: buyRows.flatMap((b) => (b.clubId ? [{ ...b, clubId: b.clubId }] : [])),
    minRatedMatches: await getSetting(db, "seasonSummary.minRatedMatches"),
    clubName: (id) => clubNames.get(id) ?? "?",
    userName: (id) => userNames.get(id) ?? "?",
    playerName: (id) => players_.get(id) ?? "?",
    standing: (season, clubId) => standings.get(`${season}:${clubId}`) ?? null,
    seasonGoal: (season) => {
      const g = goalRowsDb.find((r) => r.season === season);
      return g ? { kind: g.kind, status: g.status, reward: g.reward } : null;
    },
    bettingNet: (season) => betting.get(season) ?? 0,
  });
  return { manager, cards };
}
