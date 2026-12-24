import {
  planReview,
  type MatchEventType,
  type PlanEvent,
  type PlanMatch,
  type PlanReview,
  type Side,
} from "@kagz/shared";
import { and, asc, desc, eq, lt, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { analysts, fixtures, matchEvents, matchInputs, matches } from "../db/schema";
import { reportLevel } from "../domain/analyst-report";
import { getSetting } from "../settings/service";
import { official } from "./competition";

/**
 * "Planın tuttu mu?" kartı (Burak isteği, 2026-12-24; GAME_DESIGN › Analist › Planın tuttu mu?).
 * İstendiğinde maç kaydından hesaplanır (saklanmaz); sayımlar shared `plan-review.ts`'dedir.
 * Rakibin taktiği okunmaz: rakip sayıları herkese açık maç olaylarından gelir.
 */

type Ball = readonly [number, number];
/** Sürücü jsonb parçasını metin ya da dizi olarak verebilir. */
const toBall = (v: unknown): Ball | null => {
  const ball: unknown = typeof v === "string" ? JSON.parse(v) : v;
  return Array.isArray(ball) && typeof ball[0] === "number" && typeof ball[1] === "number"
    ? [ball[0], ball[1]]
    : null;
};

/** Maçın olayları; konum anlarından yalnızca topun yeri okunur (kayıt büyüktür). */
async function planEvents(db: Db, fixtureId: string): Promise<PlanEvent[]> {
  const rows = await db
    .select({
      t: matchEvents.t,
      added: matchEvents.added,
      type: matchEvents.type,
      side: matchEvents.side,
      playerId: matchEvents.playerId,
      targetPlayerId: matchEvents.targetPlayerId,
      ball: sql<unknown>`${matchEvents.snapshot} -> 'ball'`,
    })
    .from(matchEvents)
    .where(eq(matchEvents.fixtureId, fixtureId))
    .orderBy(asc(matchEvents.seq));
  return rows.map(({ added, ...e }) => ({
    ...e,
    ...(added !== null ? { added } : {}),
    type: e.type as MatchEventType,
    side: e.side as Side | null,
    ball: toBall(e.ball),
  }));
}

/** Kulübün bu maçtan önceki son resmi maçları (ortalama için). */
async function recentMatches(
  db: Db,
  clubId: string,
  before: Date,
  limit: number,
): Promise<PlanMatch[]> {
  if (limit === 0) return [];
  const rows = await db
    .select({ id: fixtures.id, homeClubId: fixtures.homeClubId })
    .from(fixtures)
    .where(
      and(
        or(eq(fixtures.homeClubId, clubId), eq(fixtures.awayClubId, clubId)),
        eq(fixtures.status, "played"),
        eq(fixtures.forfeit, false),
        official(),
        lt(fixtures.scheduledAt, before),
      ),
    )
    .orderBy(desc(fixtures.scheduledAt), desc(fixtures.round))
    .limit(limit);
  return Promise.all(
    rows.map(async (f) => ({
      side: f.homeClubId === clubId ? "home" : "away",
      events: await planEvents(db, f.id),
    })),
  );
}

/**
 * Kart; maç kulübün değilse, bitmediyse, hükmen sonuçlandıysa ya da kayıt eksikse (eski maç) null.
 * Analisti olmayan kulüp en belirgin `basicRows` ayarı görür; analist bütün satırları, Maç okuması
 * yeterliyse son maçların ortalamasını da açar. `withRecent: false` ortalamayı hiç okumaz.
 */
export async function clubPlanReview(
  db: Db,
  clubId: string,
  fixtureId: string,
  options: { withRecent?: boolean } = {},
): Promise<PlanReview | null> {
  const [fixture] = await db.select().from(fixtures).where(eq(fixtures.id, fixtureId));
  if (!fixture || fixture.status !== "played" || fixture.forfeit) return null;
  const side: Side | null =
    fixture.homeClubId === clubId ? "home" : fixture.awayClubId === clubId ? "away" : null;
  if (!side) return null;
  const [record] = await db
    .select({
      home: matches.homeScore,
      away: matches.awayScore,
      orders: matches.liveOrders,
      input: matchInputs.input,
    })
    .from(matches)
    .innerJoin(matchInputs, eq(matchInputs.fixtureId, matches.fixtureId))
    .where(eq(matches.fixtureId, fixtureId));
  if (!record) return null;
  const [analyst] = await db
    .select({ attributes: analysts.attributes })
    .from(analysts)
    .where(eq(analysts.clubId, clubId));
  const level = analyst
    ? reportLevel(analyst.attributes.matchReading, await getSetting(db, "analyst.reportLevels"))
    : 0;
  const rules = await getSetting(db, "analyst.planReview");
  const review = planReview({
    side,
    tactic: record.input[side].tactic,
    orders: record.orders,
    events: await planEvents(db, fixtureId),
    goalsFor: side === "home" ? record.home : record.away,
    goalsAgainst: side === "home" ? record.away : record.home,
    level,
    recent:
      options.withRecent !== false && level >= rules.recentFromLevel
        ? await recentMatches(db, clubId, fixture.scheduledAt, rules.recentMatches)
        : [],
    rules,
  });
  return review && { fixtureId, clubId, ...review };
}
