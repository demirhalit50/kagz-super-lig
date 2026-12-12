import type { ManagerOfMonth } from "@kagz/shared";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { clubs, fixtures, matches, news, users } from "../db/schema";
import { managerOfMonth, walletTransactions } from "../db/schema-social";
import { SYSTEM_NEWS_AUTHOR } from "../league/big-moments";
import { currentSeason } from "../league/service";
import { getSetting } from "../settings/service";
import { ensureStart } from "./betting";

/**
 * Ayın menajeri (GAME_DESIGN › Haftanın 11'i ve ayın menajeri). Her 4 lig haftasında bir (1–4,
 * 5–8, …), o haftaların bütün lig maçları oynanınca seçilir; maç günü işi her turda bakar. Yalnızca
 * tam bloklar sayılır (sezonun son, 4'ten kısa bloğu seçilmez).
 */
export const MANAGER_OF_MONTH_ROUNDS = 4;

export interface BlockResult {
  homeClubId: string;
  awayClubId: string;
  homeScore: number;
  awayScore: number;
}

export interface ClubTally {
  clubId: string;
  points: number;
  goalDiff: number;
  goalsFor: number;
}

/**
 * Saf seçim: menajerli kulüpler arasında en çok puan, eşitlikte averaj, sonra atılan gol, sonra
 * kulüp kimliği (sıra her zaman aynı çıksın diye). Menajerli kulüp yoksa null.
 */
export function pickManagerOfMonth(
  results: readonly BlockResult[],
  managed: ReadonlySet<string>,
): ClubTally | null {
  const table = new Map<string, ClubTally>();
  const row = (clubId: string) => {
    let r = table.get(clubId);
    if (!r) table.set(clubId, (r = { clubId, points: 0, goalDiff: 0, goalsFor: 0 }));
    return r;
  };
  for (const m of results) {
    const home = row(m.homeClubId);
    const away = row(m.awayClubId);
    home.goalsFor += m.homeScore;
    away.goalsFor += m.awayScore;
    home.goalDiff += m.homeScore - m.awayScore;
    away.goalDiff += m.awayScore - m.homeScore;
    if (m.homeScore > m.awayScore) home.points += 3;
    else if (m.homeScore < m.awayScore) away.points += 3;
    else {
      home.points += 1;
      away.points += 1;
    }
  }
  const ranked = [...table.values()]
    .filter((r) => managed.has(r.clubId))
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.goalDiff - a.goalDiff ||
        b.goalsFor - a.goalsFor ||
        a.clubId.localeCompare(b.clubId),
    );
  return ranked[0] ?? null;
}

/** Bu sezonun biten ve henüz seçilmemiş blokları. Dönen: yazılan blok numaraları. */
export async function runDueManagerOfMonth(db: Db, now: Date): Promise<number[]> {
  const season = await currentSeason(db);
  const all = await db
    .select({
      id: fixtures.id,
      round: fixtures.round,
      status: fixtures.status,
      homeClubId: fixtures.homeClubId,
      awayClubId: fixtures.awayClubId,
    })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), eq(fixtures.competition, "league")));
  if (all.length === 0) return [];
  const maxRound = Math.max(...all.map((f) => f.round));
  const done = new Set(
    (
      await db
        .select({ block: managerOfMonth.block })
        .from(managerOfMonth)
        .where(eq(managerOfMonth.season, season))
    ).map((r) => r.block),
  );
  const written: number[] = [];
  for (let block = 1; block * MANAGER_OF_MONTH_ROUNDS <= maxRound; block++) {
    if (done.has(block)) continue;
    const fromRound = (block - 1) * MANAGER_OF_MONTH_ROUNDS + 1;
    const toRound = block * MANAGER_OF_MONTH_ROUNDS;
    const games = all.filter((f) => f.round >= fromRound && f.round <= toRound);
    if (games.length === 0 || games.some((f) => f.status !== "played")) continue;
    const scores = await db
      .select({
        fixtureId: matches.fixtureId,
        homeScore: matches.homeScore,
        awayScore: matches.awayScore,
      })
      .from(matches)
      .where(
        inArray(
          matches.fixtureId,
          games.map((g) => g.id),
        ),
      );
    const byId = new Map(scores.map((s) => [s.fixtureId, s]));
    const results = games.flatMap((g) => {
      const s = byId.get(g.id);
      return s ? [{ ...g, homeScore: s.homeScore, awayScore: s.awayScore }] : [];
    });
    const owners = await db
      .select({ id: clubs.id, name: clubs.name, ownerUserId: clubs.ownerUserId })
      .from(clubs)
      .where(isNotNull(clubs.ownerUserId));
    const winner = pickManagerOfMonth(results, new Set(owners.map((o) => o.id)));
    if (!winner) continue;
    const club = owners.find((o) => o.id === winner.clubId)!;
    const userId = club.ownerUserId!;
    const reward = await getSetting(db, "awards.managerOfMonthReward");
    const startBalance = await getSetting(db, "betting.startBalance");
    const [manager] = await db
      .select({ name: users.displayName })
      .from(users)
      .where(eq(users.id, userId));
    await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(managerOfMonth)
        .values({
          season,
          block,
          fromRound,
          toRound,
          userId,
          clubId: club.id,
          clubName: club.name,
          points: winner.points,
          goalDiff: winner.goalDiff,
          goalsFor: winner.goalsFor,
          reward,
          createdAt: now,
        })
        .onConflictDoNothing()
        .returning({ block: managerOfMonth.block });
      if (inserted.length === 0) return;
      if (reward > 0) {
        await ensureStart(tx, userId, startBalance, now);
        await tx
          .insert(walletTransactions)
          .values({
            userId,
            kind: "managerOfMonth",
            amount: reward,
            refId: club.id,
            dedupeKey: `managerOfMonth:${season}:${block}`,
            at: now,
          })
          .onConflictDoNothing();
      }
      const avg = winner.goalDiff > 0 ? `+${winner.goalDiff}` : String(winner.goalDiff);
      await tx.insert(news).values({
        kind: "headline",
        title: `Ayın menajeri: ${manager?.name ?? "?"}`,
        body:
          `${fromRound}–${toRound}. haftaların en iyisi ${club.name} menajeri ` +
          `${manager?.name ?? "?"}: ${MANAGER_OF_MONTH_ROUNDS} haftada ${winner.points} puan ` +
          `(averaj ${avg}, ${winner.goalsFor} gol).` +
          (reward > 0 ? ` Ödülü ${reward} jeton.` : ""),
        author: SYSTEM_NEWS_AUTHOR,
        source: "system",
        clubIds: [club.id],
        playerIds: [],
        createdAt: now,
      });
    });
    written.push(block);
  }
  return written;
}

/** Menajerin ayın menajeri seçildiği dönemler, yeniden eskiye (menajer sayfası). */
export async function managerOfMonthAwards(db: Db, userId: string): Promise<ManagerOfMonth[]> {
  const rows = await db
    .select()
    .from(managerOfMonth)
    .where(eq(managerOfMonth.userId, userId))
    .orderBy(desc(managerOfMonth.season), desc(managerOfMonth.block));
  return rows.map((r) => ({
    season: r.season,
    fromRound: r.fromRound,
    toRound: r.toRound,
    clubId: r.clubId,
    clubName: r.clubName,
    points: r.points,
    goalDiff: r.goalDiff,
    goalsFor: r.goalsFor,
    reward: r.reward,
  }));
}
