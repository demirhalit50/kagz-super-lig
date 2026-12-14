import {
  LiveRoundSchema,
  liveRoundState,
  liveStandingRows,
  type LiveRound,
  type LiveRoundMatch,
  type MatchEvent,
  type Score,
} from "@kagz/shared";
import { and, asc, eq, inArray, isNull, max, or } from "drizzle-orm";
import type { Db } from "../db/client";
import { fixtures, matchEvents, matches } from "../db/schema";
import { HttpError, notFound } from "../http/errors";
import { divisionTable } from "../league/divisions";

type ClockEvent = Pick<MatchEvent, "type" | "t" | "side" | "added">;

/**
 * Canlı maç ekranında diğer maçlar ve canlı puan durumu (GAME_DESIGN › Maç izleme kuralları ›
 * Diğer maçlar ve canlı puan durumu; sözleşme shared `live-round.ts`).
 *
 * Maçlar: izlenen maçla aynı sezon ve yarışmanın (lig maçında aynı ligin) canlı maçları ve izlenen
 * maçla aynı anda başlayıp kesinleşmiş olanlar. Her canlı maçın skoru **kendi ortak saatiyle**
 * hesaplanır (odadaki `state` ile aynı: başlama anı, hız değişiklikleri, gol duraklamaları);
 * saatin ilerisindeki goller hiçbir zaman sayılmaz. Veri odalardan değil veritabanından okunur
 * (hız ve canlı taktik önce oraya yazılır): izlenmeyen maçın konumları belleğe yüklenmez.
 *
 * Canlı tablo yalnızca lig maçında: başlamış canlı maçlar o anki skoruyla oynanmış sayılır.
 */
export async function getLiveRound(db: Db, fixtureId: string, now: Date): Promise<LiveRound> {
  const [watched] = await db.select().from(fixtures).where(eq(fixtures.id, fixtureId));
  if (!watched) throw notFound("Maç");
  if (watched.status !== "live") throw new HttpError(409, "match_not_live", "Maç canlı değil");

  const rows = await db
    .select({
      fixture: fixtures,
      homeScore: matches.homeScore,
      awayScore: matches.awayScore,
      liveStartedAt: matches.liveStartedAt,
      liveSpeedChanges: matches.liveSpeedChanges,
    })
    .from(fixtures)
    .innerJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(
      and(
        eq(fixtures.season, watched.season),
        eq(fixtures.competition, watched.competition),
        watched.division === null
          ? isNull(fixtures.division)
          : eq(fixtures.division, watched.division),
        or(
          eq(fixtures.status, "live"),
          and(eq(fixtures.status, "played"), eq(fixtures.scheduledAt, watched.scheduledAt)),
        ),
      ),
    )
    .orderBy(asc(fixtures.round), asc(fixtures.createdAt), asc(fixtures.id))
    .limit(64);

  const liveIds = rows.filter((r) => r.fixture.status === "live").map((r) => r.fixture.id);
  const [eventRows, endRows] = liveIds.length
    ? await Promise.all([
        db
          .select({
            fixtureId: matchEvents.fixtureId,
            t: matchEvents.t,
            type: matchEvents.type,
            side: matchEvents.side,
            added: matchEvents.added,
          })
          .from(matchEvents)
          .where(
            and(
              inArray(matchEvents.fixtureId, liveIds),
              inArray(matchEvents.type, ["goal", "addedTime", "halfTime"]),
            ),
          )
          .orderBy(asc(matchEvents.fixtureId), asc(matchEvents.seq)),
        db
          .select({ fixtureId: matchEvents.fixtureId, end: max(matchEvents.t) })
          .from(matchEvents)
          .where(inArray(matchEvents.fixtureId, liveIds))
          .groupBy(matchEvents.fixtureId),
      ])
    : [[], []];
  const events = new Map<string, ClockEvent[]>();
  for (const e of eventRows) {
    const list = events.get(e.fixtureId) ?? [];
    list.push({
      t: e.t,
      type: e.type as MatchEvent["type"],
      side: e.side as MatchEvent["side"],
      ...(e.added !== null ? { added: e.added } : {}),
    });
    events.set(e.fixtureId, list);
  }
  const ends = new Map(endRows.map((r) => [r.fixtureId, r.end ?? 0]));

  const nowMs = now.getTime();
  const list: (LiveRoundMatch & { status: "live" | "played" })[] = [];
  for (const r of rows) {
    const f = r.fixture;
    const base = { fixtureId: f.id, homeClubId: f.homeClubId, awayClubId: f.awayClubId };
    if (f.status === "played") {
      list.push({
        ...base,
        status: "played",
        phase: "finished",
        score: { home: r.homeScore, away: r.awayScore },
      });
      continue;
    }
    list.push({
      ...base,
      status: "live",
      ...liveRoundState({
        startedAtMs: (r.liveStartedAt ?? f.scheduledAt).getTime(),
        nowMs,
        speedChanges: r.liveSpeedChanges,
        endMatchSeconds: ends.get(f.id) ?? 0,
        events: events.get(f.id) ?? [],
      }),
    });
  }
  // İzlenen maç başta.
  list.sort((a, b) => Number(b.fixtureId === fixtureId) - Number(a.fixtureId === fixtureId));

  let standings: LiveRound["standings"];
  if (watched.competition === "league") {
    // Önce: bu maçların hiçbiri oynanmamış; şimdi: başlamış canlı maçlar o anki skoruyla.
    const before = new Map<string, Score | null>();
    const current = new Map<string, Score | null>();
    for (const m of list) {
      before.set(m.fixtureId, null);
      if (m.status === "live") current.set(m.fixtureId, m.phase === "waiting" ? null : m.score);
    }
    const [beforeRows, currentRows] = await Promise.all([
      divisionTable(db, watched.season, watched.division, Number.MAX_SAFE_INTEGER, before),
      divisionTable(db, watched.season, watched.division, Number.MAX_SAFE_INTEGER, current),
    ]);
    const playing = new Set(
      list.filter((m) => m.phase === "live").flatMap((m) => [m.homeClubId, m.awayClubId]),
    );
    standings = {
      ...(watched.division ? { division: watched.division } : {}),
      rows: liveStandingRows(beforeRows, currentRows, playing),
    };
  }

  return LiveRoundSchema.parse({
    fixtureId,
    competition: watched.competition,
    matches: list.map(({ status: _status, ...m }) => m),
    ...(standings ? { standings } : {}),
  });
}
