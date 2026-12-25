import {
  pickHardest,
  shotPowers,
  shotReadings,
  type HardestShot,
  type ShotKind,
} from "@kagz/shared";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { matchEvents, matches, matchInputs, players } from "../db/schema";
import type { Week } from "./goal-of-week";

/**
 * Haftanın en sert şutu (Burak isteği, 2026-12-24; GAME_DESIGN › Haftanın golü): haftanın lig
 * maçlarındaki isabetli en hızlı şut. Tablosu yoktur: oynanmış maçın kaydından hesaplanır ve bellekte
 * tutulur. Anahtar maçların bitiş anlarını taşır; maç yeniden oynatılırsa yeniden hesaplanır.
 */

const CACHE_WEEKS = 8;
const caches = new WeakMap<Db, Map<string, HardestShot | null>>();

const SHOT_EVENTS = ["shot", "goal", "save", "miss", "block", "ownGoal", "keeperError"];

export async function hardestShotOfWeek(db: Db, w: Week): Promise<HardestShot | null> {
  const played = w.fixtures.filter((f) => f.status === "played" && f.competition === "league");
  if (!played.length) return null;
  const ids = played.map((f) => f.id);
  const stamps = await db
    .select({ id: matches.fixtureId, playedAt: matches.playedAt, finishedAt: matches.finishedAt })
    .from(matches)
    .where(inArray(matches.fixtureId, ids))
    .orderBy(asc(matches.fixtureId));
  const key = [
    `${w.season}:${w.week}`,
    ids.length,
    ...stamps.map((s) => `${s.id}@${s.playedAt.getTime()}/${s.finishedAt?.getTime() ?? 0}`),
  ].join("|");
  let cache = caches.get(db);
  if (!cache) caches.set(db, (cache = new Map()));
  const known = cache.get(key);
  if (known !== undefined) return known;
  const result = await computeHardest(db, w, played);
  cache.set(key, result);
  if (cache.size > CACHE_WEEKS) cache.delete(cache.keys().next().value!);
  return result;
}

async function computeHardest(
  db: Db,
  w: Week,
  played: Week["fixtures"],
): Promise<HardestShot | null> {
  const list = [];
  for (const f of played) {
    const events = await db
      .select({
        seq: matchEvents.seq,
        t: matchEvents.t,
        minute: matchEvents.minute,
        added: matchEvents.added,
        type: matchEvents.type,
        side: matchEvents.side,
        playerId: matchEvents.playerId,
        shotKind: matchEvents.shotKind,
        ball: sql<[number, number] | null>`${matchEvents.snapshot} -> 'ball'`,
      })
      .from(matchEvents)
      .where(and(eq(matchEvents.fixtureId, f.id), inArray(matchEvents.type, SHOT_EVENTS)))
      .orderBy(asc(matchEvents.seq));
    const [locked] = await db
      .select({ input: matchInputs.input })
      .from(matchInputs)
      .where(eq(matchInputs.fixtureId, f.id));
    const powers = locked
      ? shotPowers([...locked.input.home.players, ...locked.input.away.players])
      : {};
    const readings = shotReadings(
      events.map((e) => ({
        ...e,
        type: e.type as "shot",
        side: e.side as "home" | "away" | null,
        shotKind: (e.shotKind ?? undefined) as ShotKind | undefined,
      })),
      powers,
    );
    for (const r of readings) {
      const e = events.find((x) => x.seq === r.outcomeSeq)!;
      list.push({ ...r, f, minute: e.minute, added: e.added });
    }
  }
  const best = pickHardest(list);
  if (!best) return null;
  const [player] = await db
    .select({ firstName: players.firstName, lastName: players.lastName })
    .from(players)
    .where(eq(players.id, best.playerId));
  const home = best.side === "home";
  return {
    season: w.season,
    week: w.week,
    fixtureId: best.f.id,
    t: best.t,
    minute: best.minute,
    ...(best.added ? { added: best.added } : {}),
    clubId: home ? best.f.homeClubId : best.f.awayClubId,
    opponentClubId: home ? best.f.awayClubId : best.f.homeClubId,
    playerId: best.playerId,
    playerName: player ? `${player.firstName} ${player.lastName}` : "?",
    outcome: best.outcome,
    kmh: best.kmh,
    meters: best.meters,
  };
}
