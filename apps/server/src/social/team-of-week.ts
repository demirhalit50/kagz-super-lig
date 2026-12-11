import {
  PositionSchema,
  TEAM_OF_WEEK_LINES,
  TEAM_OF_WEEK_SHAPE,
  teamOfWeekLine,
  DIVISION_LABELS,
  type Division,
  type MatchLineups,
  type MatchRatings,
  type Position,
  type TeamOfWeek,
  type TeamOfWeekLine,
  type TeamOfWeekOverview,
  type TeamOfWeekPick,
} from "@kagz/shared";
import { minutesPlayed } from "@kagz/engine";
import { and, asc, count, desc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client";
import { clubs, fixtures, matchEvents, matches, news, players } from "../db/schema";
import { teamOfWeekPicks } from "../db/schema-social";
import { SYSTEM_NEWS_AUTHOR } from "../league/big-moments";
import { currentSeason } from "../league/service";
import { getSetting } from "../settings/service";

/**
 * Haftanın 11'i (GAME_DESIGN › Haftanın 11'i ve ayın menajeri). Lig haftasının (sezon, lig, hafta)
 * bütün maçları oynanınca seçilir; maç günü işi her turda bakar. Ödülü yoktur: haber akışı,
 * oyuncu profili ve kulüp müzesinde sayaç.
 */

/** Bir oyuncunun haftadaki maçı (seçimin girdisi). */
export interface TeamOfWeekEntry {
  playerId: string;
  clubId: string;
  fixtureId: string;
  position: Position;
  minutes: number;
  rating: number;
  goals: number;
  assists: number;
  age: number;
}

/**
 * Saf seçim: en az `minMinutes` oynayanlardan her hatta puanı en yüksekler (4-4-2). Eşitlikte çok
 * gol + asist, sonra genç olan, sonra oyuncu kimliği (sıra her zaman aynı çıksın diye).
 */
export function pickTeamOfWeek(
  entries: readonly TeamOfWeekEntry[],
  minMinutes: number,
): (TeamOfWeekEntry & { line: TeamOfWeekLine })[] {
  const eligible = entries
    .filter((e) => e.minutes >= minMinutes)
    .sort(
      (a, b) =>
        b.rating - a.rating ||
        b.goals + b.assists - (a.goals + a.assists) ||
        a.age - b.age ||
        a.playerId.localeCompare(b.playerId),
    );
  const out: (TeamOfWeekEntry & { line: TeamOfWeekLine })[] = [];
  for (const line of TEAM_OF_WEEK_LINES) {
    const picked = eligible
      .filter((e) => teamOfWeekLine(e.position) === line)
      .slice(0, TEAM_OF_WEEK_SHAPE[line]);
    out.push(...picked.map((e) => ({ ...e, line })));
  }
  return out;
}

const weekKeyOf = (season: number, division: Division | null, round: number) =>
  `${season}:${division ?? "-"}:${round}`;

const asPosition = (p: string): Position => {
  const parsed = PositionSchema.safeParse(p);
  return parsed.success ? parsed.data : "CM";
};

/** Haftanın maçlarından oyuncu girdileri (hükmen maçlar ve puansız eski maçlar atlanır). */
async function weekEntries(db: Db, fixtureIds: string[]): Promise<TeamOfWeekEntry[]> {
  const rows = await db
    .select({
      fixtureId: matches.fixtureId,
      lineups: matches.lineups,
      ratings: matches.ratings,
      homeClubId: fixtures.homeClubId,
      awayClubId: fixtures.awayClubId,
    })
    .from(matches)
    .innerJoin(fixtures, eq(fixtures.id, matches.fixtureId))
    .where(and(inArray(matches.fixtureId, fixtureIds), eq(fixtures.forfeit, false)));
  if (rows.length === 0) return [];
  const events = await db
    .select({
      fixtureId: matchEvents.fixtureId,
      type: matchEvents.type,
      minute: matchEvents.minute,
      side: matchEvents.side,
      playerId: matchEvents.playerId,
      targetPlayerId: matchEvents.targetPlayerId,
    })
    .from(matchEvents)
    .where(
      and(
        inArray(
          matchEvents.fixtureId,
          rows.map((r) => r.fixtureId),
        ),
        inArray(matchEvents.type, ["substitution", "redCard", "goal", "fullTime"]),
      ),
    )
    .orderBy(asc(matchEvents.fixtureId), asc(matchEvents.seq));
  const ids = new Set<string>();
  for (const r of rows) {
    for (const side of ["home", "away"] as const) {
      for (const p of r.ratings?.[side] ?? []) ids.add(p.playerId);
    }
  }
  const ages = new Map(
    ids.size
      ? (
          await db
            .select({ id: players.id, age: players.age })
            .from(players)
            .where(inArray(players.id, [...ids]))
        ).map((p) => [p.id, p.age])
      : [],
  );
  const out: TeamOfWeekEntry[] = [];
  for (const r of rows) {
    if (!r.ratings) continue;
    const ev = events.filter((e) => e.fixtureId === r.fixtureId);
    const minutes = minutesPlayed(ev as Parameters<typeof minutesPlayed>[0], r.lineups);
    const positions = playedPositions(ev, r.lineups);
    for (const side of ["home", "away"] as const) {
      const clubId = side === "home" ? r.homeClubId : r.awayClubId;
      for (const { playerId, rating } of (r.ratings as MatchRatings)[side]) {
        const age = ages.get(playerId);
        if (age === undefined) continue;
        out.push({
          playerId,
          clubId,
          fixtureId: r.fixtureId,
          position: positions.get(playerId) ?? "CM",
          minutes: minutes[playerId] ?? 0,
          rating,
          goals: ev.filter((e) => e.type === "goal" && e.playerId === playerId).length,
          assists: ev.filter((e) => e.type === "goal" && e.targetPlayerId === playerId).length,
          age,
        });
      }
    }
  }
  return out;
}

/** Maçta oynanan yer: ilk 11 yuvası; yedek, yerine girdiği oyuncunun yeri. */
function playedPositions(
  events: readonly { type: string; playerId: string | null; targetPlayerId: string | null }[],
  lineups: MatchLineups,
): Map<string, Position> {
  const map = new Map<string, Position>();
  for (const side of ["home", "away"] as const) {
    for (const p of lineups[side]) map.set(p.playerId, asPosition(p.position));
  }
  for (const e of events) {
    if (e.type === "substitution" && e.playerId && e.targetPlayerId) {
      map.set(e.playerId, map.get(e.targetPlayerId) ?? "CM");
    }
  }
  return map;
}

/**
 * Bu sezonun biten ve henüz seçilmemiş lig haftaları için haftanın 11'ini seçer. Haber yalnızca
 * en son biten hafta için yazılır: özellik yayına girdiğinde geçmiş haftalar sessizce doldurulur.
 * Dönen: yazılan hafta anahtarları.
 */
export async function runDueTeamsOfWeek(db: Db, now: Date): Promise<string[]> {
  const season = await currentSeason(db);
  const all = await db
    .select({
      id: fixtures.id,
      round: fixtures.round,
      division: fixtures.division,
      status: fixtures.status,
      scheduledAt: fixtures.scheduledAt,
    })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), eq(fixtures.competition, "league")));
  const weeks = new Map<string, { round: number; division: Division | null; ids: string[] }>();
  const unfinished = new Set<string>();
  for (const f of all) {
    const key = weekKeyOf(season, f.division, f.round);
    const w = weeks.get(key) ?? { round: f.round, division: f.division, ids: [] };
    w.ids.push(f.id);
    weeks.set(key, w);
    if (f.status !== "played") unfinished.add(key);
  }
  const done = new Set(
    (
      await db
        .selectDistinct({ key: teamOfWeekPicks.weekKey })
        .from(teamOfWeekPicks)
        .where(eq(teamOfWeekPicks.season, season))
    ).map((r) => r.key),
  );
  const due = [...weeks.entries()]
    .filter(([key]) => !unfinished.has(key) && !done.has(key))
    .sort(([, a], [, b]) => a.round - b.round);
  if (due.length === 0) return [];
  const minMinutes = await getSetting(db, "teamOfWeek.minMinutes");
  const latestRound = Math.max(...due.map(([, w]) => w.round));
  const written: string[] = [];
  for (const [key, w] of due) {
    const picks = pickTeamOfWeek(await weekEntries(db, w.ids), minMinutes);
    if (picks.length === 0) continue;
    const names = await db
      .select({ id: players.id, firstName: players.firstName, lastName: players.lastName })
      .from(players)
      .where(
        inArray(
          players.id,
          picks.map((p) => p.playerId),
        ),
      );
    const clubRows = await db
      .select({ id: clubs.id, name: clubs.name })
      .from(clubs)
      .where(inArray(clubs.id, [...new Set(picks.map((p) => p.clubId))]));
    const playerName = (id: string) => {
      const n = names.find((x) => x.id === id);
      return n ? `${n.firstName} ${n.lastName}` : "?";
    };
    const clubName = (id: string) => clubRows.find((c) => c.id === id)?.name ?? "?";
    await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(teamOfWeekPicks)
        .values(
          picks.map((p, slot) => ({
            weekKey: key,
            season,
            round: w.round,
            division: w.division,
            slot,
            line: p.line,
            position: p.position,
            playerId: p.playerId,
            clubId: p.clubId,
            fixtureId: p.fixtureId,
            playerName: playerName(p.playerId),
            clubName: clubName(p.clubId),
            rating: p.rating,
            goals: p.goals,
            assists: p.assists,
            createdAt: now,
          })),
        )
        .onConflictDoNothing()
        .returning({ slot: teamOfWeekPicks.slot });
      if (inserted.length === 0 || w.round !== latestRound) return;
      const best = picks.reduce((a, b) => (b.rating > a.rating ? b : a));
      await tx.insert(news).values({
        kind: "headline",
        title: `${w.round}. haftanın 11'i${w.division ? ` (${DIVISION_LABELS[w.division]})` : ""}`,
        body: teamOfWeekNewsBody(w.round, picks, playerName, clubName, best.playerId),
        author: SYSTEM_NEWS_AUTHOR,
        source: "system",
        clubIds: [...new Set(picks.map((p) => p.clubId))],
        playerIds: picks.map((p) => p.playerId),
        createdAt: now,
      });
    });
    written.push(key);
  }
  return written;
}

export function teamOfWeekNewsBody(
  round: number,
  picks: readonly (TeamOfWeekEntry & { line: TeamOfWeekLine })[],
  playerName: (id: string) => string,
  clubName: (id: string) => string,
  bestId: string,
): string {
  const line = (l: TeamOfWeekLine) =>
    picks
      .filter((p) => p.line === l)
      .map((p) => playerName(p.playerId))
      .join(", ");
  const best = picks.find((p) => p.playerId === bestId)!;
  return (
    `${round}. haftanın 11'i (4-4-2) belli oldu. Kaleci: ${line("GK")}. Savunma: ${line("DEF")}. ` +
    `Orta saha: ${line("MID")}. Forvet: ${line("FWD")}. Haftanın en yüksek puanı ` +
    `${best.rating.toFixed(1)} ile ${clubName(best.clubId)} forması giyen ${playerName(bestId)}.`
  );
}

type PickRow = typeof teamOfWeekPicks.$inferSelect;

function toWeeks(rows: PickRow[]): TeamOfWeek[] {
  const byKey = new Map<string, PickRow[]>();
  for (const r of rows) byKey.set(r.weekKey, [...(byKey.get(r.weekKey) ?? []), r]);
  return [...byKey.values()].map((group) => {
    const first = group[0]!;
    return {
      season: first.season,
      round: first.round,
      division: first.division,
      createdAt: first.createdAt.toISOString(),
      picks: group
        .sort((a, b) => a.slot - b.slot)
        .map((r): TeamOfWeekPick => ({
          playerId: r.playerId,
          playerName: r.playerName,
          clubId: r.clubId,
          clubName: r.clubName,
          line: r.line,
          position: r.position,
          rating: r.rating,
          goals: r.goals,
          assists: r.assists,
          fixtureId: r.fixtureId,
        })),
    };
  });
}

/** Bu sezonun haftanın 11'leri, yeniden eskiye (iki ligde aynı hafta önce 1. lig). */
export async function teamOfWeekOverview(db: Db): Promise<TeamOfWeekOverview> {
  const season = await currentSeason(db);
  const rows = await db
    .select()
    .from(teamOfWeekPicks)
    .where(eq(teamOfWeekPicks.season, season))
    .orderBy(desc(teamOfWeekPicks.round), asc(teamOfWeekPicks.division), asc(teamOfWeekPicks.slot));
  return { weeks: toWeeks(rows) };
}

/** Oyuncunun haftanın 11'ine kaç kez seçildiği (bütün sezonlar). */
export async function playerTeamOfWeekCount(db: Db, playerId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(teamOfWeekPicks)
    .where(eq(teamOfWeekPicks.playerId, playerId));
  return row?.n ?? 0;
}

/** Kulübün oyuncularının haftanın 11'ine seçilme sayısı (müze sayacı). */
export async function clubTeamOfWeekPicks(db: Db, clubId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(teamOfWeekPicks)
    .where(eq(teamOfWeekPicks.clubId, clubId));
  return row?.n ?? 0;
}
