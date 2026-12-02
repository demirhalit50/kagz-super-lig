import {
  computeStandings,
  type ClubMuseum,
  type ClubRecords,
  type GoalCandidate,
  type Legend,
  type MatchLineups,
  type Trophy,
} from "@kagz/shared";
import { and, desc, eq, inArray, isNotNull, or } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  auctionLots,
  auctions,
  bids,
  clubs,
  fixtures,
  matchEvents,
  matches,
  players,
  seasons,
} from "../db/schema";
import { goalOfWeekResults } from "../db/schema-social";
import { notFound } from "../http/errors";
import { seasonClubIds, seasonLotOrder } from "../league/service";
import { getSetting } from "../settings/service";

/**
 * Kulüp müzesi (GAME_DESIGN › Kulüp müzesi; sözleşme shared `museum.ts`). Tablo yok: her şey
 * bütün sezonların kayıtlarından hesaplanır.
 * - Maç ve gol sayıları maç kayıtlarından gelir (kadrolar adı ve mevkii saklar), bu yüzden kulüpten
 *   ayrılan, emekli olan ya da silinen oyuncu da efsane olarak kalır.
 * - Maç: ilk 11 ya da oyuna giren yedek. Gol: kendi kalesine gol sayılmaz.
 * - Kupa ve sezon ödülleri sunucuda henüz yok: gelince kupa dolabına ve efsanelere eklenmeli.
 */

export interface PlayedMatch {
  fixtureId: string;
  season: number;
  /** Bu kulübün tarafı. */
  side: "home" | "away";
  opponentClubId: string;
  goalsFor: number;
  goalsAgainst: number;
  scheduledAt: Date;
  lineups: MatchLineups;
  /** Maçın `goal`, `ownGoal` ve `substitution` olayları, `seq` sırasıyla. */
  events: { seq: number; type: string; side: string | null; playerId: string | null }[];
}

interface PlayerTally {
  playerId: string;
  playerName: string;
  position: string;
  matches: number;
  goals: number;
  seasons: Set<number>;
  goalsBySeason: Map<number, number>;
  /** Son görüldüğü maçın zamanı (adı ve mevkii en son kayıttan). */
  lastSeen: number;
}

/** Kulüp formasıyla oyuncu başına maç, gol ve sezon. */
export function tallyPlayers(list: PlayedMatch[]): Map<string, PlayerTally> {
  const out = new Map<string, PlayerTally>();
  const touch = (id: string, name: string, position: string, m: PlayedMatch) => {
    const at = m.scheduledAt.getTime();
    const p = out.get(id) ?? {
      playerId: id,
      playerName: name,
      position,
      matches: 0,
      goals: 0,
      seasons: new Set<number>(),
      goalsBySeason: new Map<number, number>(),
      lastSeen: at,
    };
    if (at >= p.lastSeen) Object.assign(p, { playerName: name, position, lastSeen: at });
    out.set(id, p);
    return p;
  };

  for (const m of list) {
    const entries = new Map(
      [...m.lineups[m.side], ...(m.lineups.bench?.[m.side] ?? [])].map((e) => [e.playerId, e]),
    );
    const appeared = new Set(m.lineups[m.side].map((e) => e.playerId));
    for (const e of m.events) {
      if (e.type === "substitution" && e.side === m.side && e.playerId) appeared.add(e.playerId);
    }
    for (const id of appeared) {
      const entry = entries.get(id);
      const p = touch(id, entry?.name ?? "?", entry?.position ?? "?", m);
      p.matches++;
      p.seasons.add(m.season);
    }
    m.events.forEach((e, i) => {
      if (e.type !== "goal" || e.side !== m.side || !e.playerId) return;
      if (m.events[i - 1]?.type === "ownGoal") return;
      const entry = entries.get(e.playerId);
      const p = touch(e.playerId, entry?.name ?? "?", entry?.position ?? "?", m);
      p.goals++;
      p.goalsBySeason.set(m.season, (p.goalsBySeason.get(m.season) ?? 0) + 1);
    });
  }
  return out;
}

/** En çok maç ve en çok gol listelerinin ilk `count`'u (birleşik), maç sayısına göre azalan. */
export function pickLegends(
  tallies: Map<string, PlayerTally>,
  count: number,
  atClub: (playerId: string) => boolean,
): Legend[] {
  const all = [...tallies.values()];
  const byMatches = [...all].sort((a, b) => b.matches - a.matches || b.goals - a.goals);
  const byGoals = all
    .filter((p) => p.goals > 0)
    .sort((a, b) => b.goals - a.goals || b.matches - a.matches);
  const chosen = new Set([...byMatches.slice(0, count), ...byGoals.slice(0, count)]);
  return [...chosen]
    .sort((a, b) => b.matches - a.matches || b.goals - a.goals)
    .map((p) => ({
      playerId: p.playerId,
      playerName: p.playerName,
      position: p.position,
      matches: p.matches,
      goals: p.goals,
      seasons: p.seasons.size,
      awards: [],
      atClub: atClub(p.playerId),
    }));
}

/** En büyük galibiyet (fark; eşitse çok gol, o da eşitse önceki maç). */
export function biggestWin(list: PlayedMatch[]): ClubRecords["biggestWin"] {
  const wins = list
    .filter((m) => m.goalsFor > m.goalsAgainst)
    .sort(
      (a, b) =>
        b.goalsFor - b.goalsAgainst - (a.goalsFor - a.goalsAgainst) ||
        b.goalsFor - a.goalsFor ||
        a.scheduledAt.getTime() - b.scheduledAt.getTime(),
    );
  const m = wins[0];
  return m
    ? {
        fixtureId: m.fixtureId,
        season: m.season,
        opponentClubId: m.opponentClubId,
        goalsFor: m.goalsFor,
        goalsAgainst: m.goalsAgainst,
      }
    : null;
}

/** Bir oyuncunun kulüpte bir sezonda attığı en çok gol (eşitse önceki sezon). */
export function mostGoalsInSeason(
  tallies: Map<string, PlayerTally>,
): ClubRecords["mostGoalsInSeason"] {
  let best: ClubRecords["mostGoalsInSeason"] = null;
  for (const p of tallies.values()) {
    for (const [season, goals] of p.goalsBySeason) {
      if (!best || goals > best.goals || (goals === best.goals && season < best.season)) {
        best = { playerId: p.playerId, playerName: p.playerName, season, goals };
      }
    }
  }
  return best;
}

/** Yeniden eskiye: sezon, sonra hafta (lig şampiyonluğu sezonun sonunda, haftalardan önce). */
export function sortTrophies(list: Trophy[]): Trophy[] {
  return [...list].sort(
    (a, b) => b.season - a.season || (b.week ?? Infinity) - (a.week ?? Infinity),
  );
}

// --- Veritabanı ---

async function playedMatches(db: Db, clubId: string): Promise<PlayedMatch[]> {
  const rows = await db
    .select({
      fixtureId: fixtures.id,
      season: fixtures.season,
      homeClubId: fixtures.homeClubId,
      awayClubId: fixtures.awayClubId,
      scheduledAt: fixtures.scheduledAt,
      homeScore: matches.homeScore,
      awayScore: matches.awayScore,
      lineups: matches.lineups,
    })
    .from(fixtures)
    .innerJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(
      and(
        eq(fixtures.status, "played"),
        or(eq(fixtures.homeClubId, clubId), eq(fixtures.awayClubId, clubId)),
      ),
    );
  if (!rows.length) return [];
  const events = await db
    .select({
      fixtureId: matchEvents.fixtureId,
      seq: matchEvents.seq,
      type: matchEvents.type,
      side: matchEvents.side,
      playerId: matchEvents.playerId,
    })
    .from(matchEvents)
    .where(
      and(
        inArray(
          matchEvents.fixtureId,
          rows.map((r) => r.fixtureId),
        ),
        inArray(matchEvents.type, ["goal", "ownGoal", "substitution"]),
      ),
    )
    .orderBy(matchEvents.fixtureId, matchEvents.seq);
  const byFixture = new Map<string, PlayedMatch["events"]>();
  for (const { fixtureId, ...e } of events) {
    byFixture.set(fixtureId, [...(byFixture.get(fixtureId) ?? []), e]);
  }
  return rows.map((r) => {
    const home = r.homeClubId === clubId;
    return {
      fixtureId: r.fixtureId,
      season: r.season,
      side: home ? "home" : "away",
      opponentClubId: home ? r.awayClubId : r.homeClubId,
      goalsFor: home ? r.homeScore : r.awayScore,
      goalsAgainst: home ? r.awayScore : r.homeScore,
      scheduledAt: r.scheduledAt,
      lineups: r.lineups,
      events: byFixture.get(r.fixtureId) ?? [],
    };
  });
}

/** Biten sezonların lig şampiyonu (puan tablosuyla aynı hesap). */
async function championships(db: Db, clubId: string): Promise<Trophy[]> {
  const ended = await db
    .select({ season: seasons.season })
    .from(seasons)
    .where(isNotNull(seasons.endedAt));
  const out: Trophy[] = [];
  for (const { season } of ended) {
    const clubIds = await seasonClubIds(db, season);
    if (!clubIds.includes(clubId)) continue;
    const rows = await db
      .select({
        homeClubId: fixtures.homeClubId,
        awayClubId: fixtures.awayClubId,
        round: fixtures.round,
        scheduledAt: fixtures.scheduledAt,
        status: fixtures.status,
        homeScore: matches.homeScore,
        awayScore: matches.awayScore,
      })
      .from(fixtures)
      .innerJoin(matches, eq(matches.fixtureId, fixtures.id))
      .where(and(eq(fixtures.season, season), eq(fixtures.status, "played")));
    const table = computeStandings(
      await seasonLotOrder(db, season, clubIds),
      rows.map((r) => ({
        ...r,
        scheduledAt: r.scheduledAt.toISOString(),
        score: { home: r.homeScore, away: r.awayScore },
      })),
    );
    if (table[0]?.clubId === clubId) {
      out.push({
        kind: "league",
        season,
        award: null,
        week: null,
        playerId: null,
        playerName: null,
        goal: null,
      });
    }
  }
  return out;
}

/** Kulüp oyuncularının kazandığı haftanın golleri. */
async function goalsOfWeek(db: Db, clubId: string): Promise<Trophy[]> {
  const rows = await db.select().from(goalOfWeekResults);
  const out: Trophy[] = [];
  for (const r of rows) {
    const c: GoalCandidate | undefined = r.candidates.find((x) => x.id === r.winnerId);
    if (!c || c.clubId !== clubId) continue;
    out.push({
      kind: "goalOfWeek",
      season: r.season,
      award: null,
      week: r.week,
      playerId: c.playerId,
      playerName: c.playerName,
      goal: { fixtureId: c.fixtureId, t: c.t },
    });
  }
  return out;
}

/** Açık artırmada kulübün ödediği en yüksek bedel (kazanılan oyuncunun en yüksek teklifi). */
async function mostExpensiveTransfer(
  db: Db,
  clubId: string,
): Promise<ClubRecords["mostExpensiveTransfer"]> {
  const [row] = await db
    .select({
      playerId: auctionLots.playerId,
      season: auctions.season,
      fee: bids.amount,
      firstName: players.firstName,
      lastName: players.lastName,
    })
    .from(auctionLots)
    .innerJoin(auctions, eq(auctions.id, auctionLots.auctionId))
    .innerJoin(bids, and(eq(bids.lotId, auctionLots.id), eq(bids.clubId, clubId)))
    .leftJoin(players, eq(players.id, auctionLots.playerId))
    .where(and(eq(auctionLots.status, "sold"), eq(auctionLots.winnerClubId, clubId)))
    .orderBy(desc(bids.amount), auctions.season)
    .limit(1);
  if (!row) return null;
  return {
    playerId: row.playerId,
    playerName: row.firstName ? `${row.firstName} ${row.lastName}` : "?",
    season: row.season,
    fee: row.fee,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function clubMuseum(db: Db, clubId: string): Promise<ClubMuseum> {
  if (!UUID.test(clubId)) throw notFound("Kulüp");
  const [club] = await db.select({ id: clubs.id }).from(clubs).where(eq(clubs.id, clubId));
  if (!club) throw notFound("Kulüp");

  const list = await playedMatches(db, clubId);
  const tallies = tallyPlayers(list);
  const legendCount = await getSetting(db, "museum.legendCount");
  const ids = [...tallies.keys()];
  const current = new Set(
    (ids.length
      ? await db
          .select({ id: players.id })
          .from(players)
          .where(and(inArray(players.id, ids), eq(players.clubId, clubId)))
      : []
    ).map((p) => p.id),
  );

  return {
    clubId,
    trophies: sortTrophies([
      ...(await championships(db, clubId)),
      ...(await goalsOfWeek(db, clubId)),
    ]),
    legends: pickLegends(tallies, legendCount, (id) => current.has(id)),
    records: {
      biggestWin: biggestWin(list),
      mostGoalsInSeason: mostGoalsInSeason(tallies),
      mostExpensiveTransfer: await mostExpensiveTransfer(db, clubId),
    },
    rules: { legendCount },
  };
}
