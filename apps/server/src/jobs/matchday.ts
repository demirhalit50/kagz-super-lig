import { simulateMatch, type EngineConfig, type EngineTeam } from "@kagz/engine";
import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { clubs, fixtures, matchEvents, matches, players, tactics } from "../db/schema";
import { verifySeed } from "../domain/commit-reveal";
import { rowToInternal, toEnginePlayer } from "../domain/players";
import { resolveMatchTactic } from "../domain/tactics";
import { getSetting } from "../settings/service";

export interface MatchdayOptions {
  /** Bu andan önce planlanmış, oynanmamış maçlar oynatılır. */
  now?: Date;
  /** Geliştirme için: tarihe bakmadan bu hafta ve öncesini oynat. */
  upToRound?: number;
}

export interface MatchdaySummary {
  played: { fixtureId: string; score: string }[];
  skipped: number;
}

const EVENT_BATCH = 500;

async function loadTeam(db: Db, clubId: string): Promise<EngineTeam> {
  const [club] = await db.select().from(clubs).where(eq(clubs.id, clubId));
  if (!club) throw new Error(`Kulüp yok: ${clubId}`);
  const squad = (
    await db
      .select()
      .from(players)
      .where(and(eq(players.clubId, clubId), eq(players.squad, "first")))
      .orderBy(asc(players.shirtNumber))
  ).map(rowToInternal);
  const [saved] = await db.select().from(tactics).where(eq(tactics.clubId, clubId));
  return {
    meta: { id: club.id, name: club.name },
    players: squad.map(toEnginePlayer),
    tactic: resolveMatchTactic(saved?.tactic, squad),
  };
}

/**
 * Maç günü işi: zamanı gelmiş maçları motorla oynatır ve sonuçları kaydeder.
 * Her maç kendi transaction'ında; `FOR UPDATE SKIP LOCKED` ile aynı maç iki kez oynanmaz.
 */
export async function runMatchday(db: Db, options: MatchdayOptions = {}): Promise<MatchdaySummary> {
  const now = options.now ?? new Date();
  const config: Partial<EngineConfig> = {
    homeAdvantage: await getSetting(db, "engine.homeAdvantage"),
    xgMultiplier: await getSetting(db, "engine.xgMultiplier"),
    tacticStrength: await getSetting(db, "engine.tacticStrength"),
    // Oyuncu değişikliği gerçek maçlarda açık (motor varsayılanı web yedek adlarını gösterene kadar kapalı).
    substitutions: true,
  };

  const due = await db
    .select({ id: fixtures.id })
    .from(fixtures)
    .where(
      and(
        inArray(fixtures.status, ["scheduled", "locked"]),
        options.upToRound !== undefined
          ? lte(fixtures.round, options.upToRound)
          : lte(fixtures.scheduledAt, now),
      ),
    )
    .orderBy(asc(fixtures.scheduledAt), asc(fixtures.round));

  const summary: MatchdaySummary = { played: [], skipped: 0 };

  for (const { id } of due) {
    const played = await db.transaction(async (tx) => {
      const locked = await tx.execute<{ id: string }>(
        sql`select id from fixtures where id = ${id} and status in ('scheduled','locked') for update skip locked`,
      );
      if (locked.length === 0) return null;
      const [fixture] = await tx.select().from(fixtures).where(eq(fixtures.id, id));
      if (!fixture) return null;
      if (!verifySeed(fixture.seed, fixture.seedHash)) {
        throw new Error(`Seed hash uyuşmuyor: ${id}`);
      }

      const home = await loadTeam(tx as unknown as Db, fixture.homeClubId);
      const away = await loadTeam(tx as unknown as Db, fixture.awayClubId);
      const result = simulateMatch(home, away, fixture.seed, config);

      await tx.insert(matches).values({
        fixtureId: id,
        homeScore: result.score.home,
        awayScore: result.score.away,
        stats: result.stats,
        lineups: result.lineups,
        engineInput: { home, away, config, seed: fixture.seed },
        positions: result.frames,
        condition: result.condition,
        engineVersion: result.meta.engineVersion,
        ratings: result.ratings,
        playerOfTheMatchId: result.playerOfTheMatchId,
      });
      for (let i = 0; i < result.events.length; i += EVENT_BATCH) {
        await tx.insert(matchEvents).values(
          result.events.slice(i, i + EVENT_BATCH).map((e) => ({
            fixtureId: id,
            seq: e.seq,
            t: e.t,
            minute: e.minute,
            type: e.type,
            side: e.side,
            playerId: e.playerId,
            targetPlayerId: e.targetPlayerId,
            zone: e.zone,
            xg: e.xg,
            difficulty: e.difficulty ?? null,
            snapshot: e.snapshot,
          })),
        );
      }
      // Reveal: durum "played" olunca API seed'i gösterir.
      await tx.update(fixtures).set({ status: "played" }).where(eq(fixtures.id, id));
      return `${result.score.home}-${result.score.away}`;
    });
    if (played) summary.played.push({ fixtureId: id, score: played });
    else summary.skipped++;
  }
  return summary;
}
