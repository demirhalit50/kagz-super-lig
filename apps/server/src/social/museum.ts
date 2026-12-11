import {
  AWARD_KINDS,
  BOOSTED_AWARDS,
  type AwardKind,
  type ClubMuseum,
  type ClubRecords,
  type GoalCandidate,
  type Legend,
  type MatchLineups,
  type Trophy,
} from "@kagz/shared";
import { and, desc, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  auctionLots,
  auctions,
  awardCandidates,
  bids,
  clubs,
  cupRounds,
  cupTies,
  fixtures,
  matchEvents,
  matches,
  players,
  seasons,
} from "../db/schema";
import { goalOfWeekResults } from "../db/schema-social";
import { notFound } from "../http/errors";
import { divisionMapOf, divisionTable } from "../league/divisions";
import { getSetting } from "../settings/service";
import { official } from "../league/competition";
import { tournamentTitlesOf } from "../league/tournament";
import { clubTeamOfWeekPicks } from "./team-of-week";

/**
 * Kulüp müzesi (GAME_DESIGN › Kulüp müzesi; sözleşme shared `museum.ts`). Tablo yok: her şey
 * bütün sezonların kayıtlarından hesaplanır.
 * - Maç ve gol sayıları maç kayıtlarından gelir (kadrolar adı ve mevkii saklar), bu yüzden kulüpten
 *   ayrılan, emekli olan ya da silinen oyuncu da efsane olarak kalır.
 * - Maç: ilk 11 ya da oyuna giren yedek. Gol: kendi kalesine gol sayılmaz.
 * - Lig şampiyonluğu yalnızca lig maçlarından; iki ligde her ligin birincisi (1. Lig şampiyonluğu
 *   da kupa sayılır, Halit kararı 2026-12-03). Kupa: finalin kazananı. Sezon ödülleri ödül anındaki
 *   kulübe yazılır; Kürdon'dor, Puskás ve genç oyuncu ödülü kazananlar efsanedir.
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

/** Kulüpteyken ödül kazanan oyuncu (Yılın Çöpü hariç). */
export interface AwardedPlayer {
  playerId: string;
  playerName: string;
  /** Kulüpte hiç maç kaydı yoksa kullanılır. */
  position: string;
  awards: AwardKind[];
}

/**
 * Efsaneler: en çok maç ve en çok gol listelerinin ilk `count`'u ile ödül kazananlar (birleşik),
 * maç sayısına göre azalan.
 */
export function pickLegends(
  tallies: Map<string, PlayerTally>,
  count: number,
  atClub: (playerId: string) => boolean,
  awarded: AwardedPlayer[] = [],
): Legend[] {
  const all = [...tallies.values()];
  const awards = new Map(awarded.map((a) => [a.playerId, a]));
  const byMatches = [...all].sort((a, b) => b.matches - a.matches || b.goals - a.goals);
  const byGoals = all
    .filter((p) => p.goals > 0)
    .sort((a, b) => b.goals - a.goals || b.matches - a.matches);
  const chosen = new Set([...byMatches.slice(0, count), ...byGoals.slice(0, count)]);
  const legends: Legend[] = [...chosen].map((p) => ({
    playerId: p.playerId,
    playerName: p.playerName,
    position: p.position,
    matches: p.matches,
    goals: p.goals,
    seasons: p.seasons.size,
    awards: awards.get(p.playerId)?.awards ?? [],
    atClub: atClub(p.playerId),
  }));
  for (const a of awarded) {
    if (legends.some((l) => l.playerId === a.playerId)) continue;
    const p = tallies.get(a.playerId);
    legends.push({
      playerId: a.playerId,
      playerName: p?.playerName ?? a.playerName,
      position: p?.position ?? a.position,
      matches: p?.matches ?? 0,
      goals: p?.goals ?? 0,
      seasons: p?.seasons.size ?? 0,
      awards: a.awards,
      atClub: atClub(a.playerId),
    });
  }
  return legends.sort((a, b) => b.matches - a.matches || b.goals - a.goals);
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
        // Hükmen maç oynanmadı: rekorlara ve oyuncu sayılarına girmez.
        eq(fixtures.forfeit, false),
        official(),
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

const TROPHY_BASE = {
  award: null,
  week: null,
  playerId: null,
  playerName: null,
  goal: null,
} as const;

/**
 * Biten sezonların lig şampiyonu: yalnızca lig maçlarından (kupa ve play-off sayılmaz; puan
 * tablosuyla aynı hesap). İki ligde her ligin birincisi, ligi `division`'da.
 */
async function championships(db: Db, clubId: string): Promise<Trophy[]> {
  const ended = await db
    .select({ season: seasons.season })
    .from(seasons)
    // İptal edilen sezonun şampiyonu yoktur.
    .where(and(isNotNull(seasons.endedAt), isNull(seasons.cancelledAt)));
  const out: Trophy[] = [];
  for (const { season } of ended) {
    const map = await divisionMapOf(db, season);
    const division = map?.get(clubId) ?? null;
    if (map && !division) continue;
    const [first] = await divisionTable(db, season, division);
    if (first?.clubId === clubId && first.played > 0) {
      out.push({ kind: "league", season, ...TROPHY_BASE, ...(division ? { division } : {}) });
    }
  }
  return out;
}

/** Kulübün kazandığı kupa finalleri. */
async function cupWins(db: Db, clubId: string): Promise<Trophy[]> {
  const rows = await db
    .select({ season: cupTies.season })
    .from(cupTies)
    .innerJoin(
      cupRounds,
      and(eq(cupRounds.season, cupTies.season), eq(cupRounds.position, cupTies.position)),
    )
    .where(and(eq(cupRounds.key, "final"), eq(cupTies.winnerClubId, clubId)));
  return rows.map(({ season }) => ({ kind: "cup", season, ...TROPHY_BASE }));
}

/** Açıklanmış sezon ödülleri; ödül anında bu kulüpte olan oyuncular (Yılın Çöpü dahil). */
async function seasonAwards(db: Db, clubId: string) {
  return db
    .select({
      season: awardCandidates.season,
      kind: awardCandidates.kind,
      playerId: awardCandidates.playerId,
      playerName: awardCandidates.playerName,
      goal: awardCandidates.goal,
      position: players.position,
    })
    .from(awardCandidates)
    .leftJoin(players, eq(players.id, awardCandidates.playerId))
    .where(and(eq(awardCandidates.clubId, clubId), eq(awardCandidates.winner, true)));
}
type AwardRow = Awaited<ReturnType<typeof seasonAwards>>[number];

/** Ödül kupaları: sezon, sonra ödül sırası (Kürdon'dor, Puskás, genç oyuncu, Yılın Çöpü). */
function awardTrophies(rows: AwardRow[]): Trophy[] {
  const order = (r: AwardRow) => AWARD_KINDS.indexOf(r.kind);
  return [...rows]
    .sort((a, b) => a.season - b.season || order(a) - order(b))
    .map((r) => ({
      kind: "award",
      season: r.season,
      award: r.kind,
      week: null,
      playerId: r.playerId,
      playerName: r.playerName,
      goal: r.goal ? { fixtureId: r.goal.fixtureId, t: r.goal.t } : null,
    }));
}

/** Ödül kazanan oyuncular (efsane): Yılın Çöpü sayılmaz. */
export function awardedPlayers(
  rows: Pick<AwardRow, "season" | "kind" | "playerId" | "playerName" | "position">[],
): AwardedPlayer[] {
  const out = new Map<string, AwardedPlayer>();
  const order = (k: AwardKind) => AWARD_KINDS.indexOf(k);
  const sorted = [...rows].sort((a, b) => a.season - b.season || order(a.kind) - order(b.kind));
  for (const r of sorted) {
    if (!BOOSTED_AWARDS.includes(r.kind)) continue;
    const p = out.get(r.playerId) ?? {
      playerId: r.playerId,
      playerName: r.playerName,
      position: r.position ?? "?",
      awards: [],
    };
    p.awards.push(r.kind);
    out.set(r.playerId, p);
  }
  return [...out.values()];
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
  const awards = await seasonAwards(db, clubId);
  const awarded = awardedPlayers(awards);
  const ids = [...new Set([...tallies.keys(), ...awarded.map((a) => a.playerId)])];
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
      ...(await cupWins(db, clubId)),
      ...awardTrophies(awards),
      ...(await goalsOfWeek(db, clubId)),
    ]),
    legends: pickLegends(tallies, legendCount, (id) => current.has(id), awarded),
    records: {
      biggestWin: biggestWin(list),
      mostGoalsInSeason: mostGoalsInSeason(tallies),
      mostExpensiveTransfer: await mostExpensiveTransfer(db, clubId),
    },
    tournamentTitles: (await tournamentTitlesOf(db, [clubId])).get(clubId)?.length ?? 0,
    teamOfWeekPicks: await clubTeamOfWeekPicks(db, clubId),
    rules: { legendCount },
  };
}
