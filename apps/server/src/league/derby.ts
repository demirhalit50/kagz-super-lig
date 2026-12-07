import {
  rivalryKey,
  type BrawlConfig,
  type DerbyRules,
  type Rivalries,
  type Score,
  type TensionReason,
} from "@kagz/shared";
import { and, desc, eq, inArray, max, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { fixtures, pressQuestions, rivalryEntries } from "../db/schema";
import { getSetting } from "../settings/service";
import { realSeason } from "./competition";

/**
 * Derbiler (GAME_DESIGN › Derbiler). İki kulüp karşılaştıkça gerginlik puanı birikir: kartlar,
 * kıl payı ya da farklı sonuç, son dakika golleri ve basın toplantısındaki sert / trol cevaplar.
 * Puan eşiğe ulaşınca eşleşme derbi olur; kilitte derbiyse kart olasılığı artar (maç girdisi),
 * stadyum dolar (bilet geliri), spiker daha çok anlatır. Her yeni sezonda puanlar yarıya iner.
 */

type Reason = Exclude<TensionReason, "carryOver">;
const RECENT = 10;

export async function derbyRules(db: Db): Promise<DerbyRules> {
  return {
    threshold: await getSetting(db, "derby.threshold"),
    attendanceBonus: await getSetting(db, "derby.attendanceBonus"),
    cardMultiplier: await getSetting(db, "derby.cardMultiplier"),
  };
}

async function tensionPoints(db: Db): Promise<Record<Reason, number>> {
  return {
    redCard: await getSetting(db, "derby.points.redCard"),
    yellowCard: await getSetting(db, "derby.points.yellowCard"),
    closeResult: await getSetting(db, "derby.points.closeResult"),
    lateGoal: await getSetting(db, "derby.points.lateGoal"),
    thrashing: await getSetting(db, "derby.points.thrashing"),
    pressRemark: await getSetting(db, "derby.points.pressRemark"),
    brawl: await getSetting(db, "derby.points.brawl"),
  };
}

const pair = (a: string, b: string) => (a < b ? { low: a, high: b } : { low: b, high: a });

/** Eşleşmenin bu sezonki gerginliği. */
export async function tensionOf(db: Db, a: string, b: string, season: number): Promise<number> {
  const { low, high } = pair(a, b);
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${rivalryEntries.points}), 0)::int` })
    .from(rivalryEntries)
    .where(
      and(
        eq(rivalryEntries.season, season),
        eq(rivalryEntries.clubLow, low),
        eq(rivalryEntries.clubHigh, high),
      ),
    );
  return Math.max(0, row?.total ?? 0);
}

/** Eşleşmenin bu sezonki kalemleri, en yeniden eskiye. */
export async function pairEntries(db: Db, a: string, b: string, season: number, limit = RECENT) {
  const { low, high } = pair(a, b);
  return db
    .select()
    .from(rivalryEntries)
    .where(
      and(
        eq(rivalryEntries.season, season),
        eq(rivalryEntries.clubLow, low),
        eq(rivalryEntries.clubHigh, high),
      ),
    )
    .orderBy(desc(rivalryEntries.createdAt), desc(rivalryEntries.id))
    .limit(limit);
}

/**
 * Kavga (GAME_DESIGN › Derbiler › Kavga): kilit anındaki gerginlikten maçın kavga ayarı. Gerginlik
 * `brawl.minTension`'ın altındaysa (ya da olasılık 0'sa) null: girdiye yazılmaz, maç kavgasız oynanır.
 */
export async function brawlConfig(tx: Db, tension: number): Promise<BrawlConfig | null> {
  if (tension < (await getSetting(tx, "brawl.minTension"))) return null;
  const chance = Math.min(
    await getSetting(tx, "brawl.maxChance"),
    tension * (await getSetting(tx, "brawl.chancePerTension")),
  );
  if (chance <= 0) return null;
  const minCards = await getSetting(tx, "brawl.minCards");
  return {
    chance,
    redChance: await getSetting(tx, "brawl.redChance"),
    minCards,
    maxCards: Math.max(minCards, await getSetting(tx, "brawl.maxCards")),
  };
}

/**
 * Kesinleşen maçın gerginlik kalemleri (maç kesinleşirken, aynı transaction'da). Maç yeniden
 * işlenirse önceki kalemleri silinip yeniden yazılır.
 */
export async function recordTension(
  tx: Db,
  fixture: { id: string; season: number; homeClubId: string; awayClubId: string },
  match: { score: Score; events: readonly { type: string; minute: number }[] },
  at: Date,
): Promise<void> {
  const points = await tensionPoints(tx);
  const lateFrom = await getSetting(tx, "derby.lateGoalMinute");
  const count = (pred: (e: { type: string; minute: number }) => boolean) =>
    match.events.filter(pred).length;
  const diff = Math.abs(match.score.home - match.score.away);
  const [remarks] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(pressQuestions)
    .where(
      and(
        eq(pressQuestions.fixtureId, fixture.id),
        inArray(pressQuestions.tone, ["harsh", "troll"]),
      ),
    );
  const items: [Reason, number][] = [
    ["redCard", count((e) => e.type === "redCard")],
    ["yellowCard", count((e) => e.type === "yellowCard")],
    ["closeResult", diff <= 1 ? 1 : 0],
    ["lateGoal", count((e) => e.type === "goal" && e.minute >= lateFrom)],
    ["thrashing", diff >= 4 ? 1 : 0],
    ["pressRemark", remarks?.n ?? 0],
    ["brawl", count((e) => e.type === "brawl")],
  ];
  const { low, high } = pair(fixture.homeClubId, fixture.awayClubId);
  await tx.delete(rivalryEntries).where(eq(rivalryEntries.fixtureId, fixture.id));
  const values = items
    .filter(([reason, n]) => n > 0 && points[reason] > 0)
    .map(([reason, n]) => ({
      season: fixture.season,
      clubLow: low,
      clubHigh: high,
      fixtureId: fixture.id,
      reason,
      points: n * points[reason],
      count: n,
      createdAt: at,
    }));
  if (values.length > 0) await tx.insert(rivalryEntries).values(values);
}

/** Yeni sezon başlarken: önceki sezonun gerginliklerinin yarısı devreder (aşağı yuvarlanır). */
export async function carryOverTension(tx: Db, season: number, at: Date): Promise<number> {
  const rate = await getSetting(tx, "derby.seasonCarryOver");
  const totals = await tx
    .select({
      low: rivalryEntries.clubLow,
      high: rivalryEntries.clubHigh,
      total: sql<number>`sum(${rivalryEntries.points})::int`,
    })
    .from(rivalryEntries)
    .where(eq(rivalryEntries.season, season - 1))
    .groupBy(rivalryEntries.clubLow, rivalryEntries.clubHigh);
  const values = totals
    .map((t) => ({ ...t, carried: Math.floor(t.total * rate) }))
    .filter((t) => t.carried > 0)
    .map((t) => ({
      season,
      clubLow: t.low,
      clubHigh: t.high,
      fixtureId: null,
      reason: "carryOver" as const,
      points: t.carried,
      count: 1,
      createdAt: at,
    }));
  if (values.length > 0) await tx.insert(rivalryEntries).values(values);
  return values.length;
}

/** Bu sezonun gerginliği 0'dan büyük eşleşmeleri (shared `Rivalries`), gerginliğe göre azalan. */
export async function rivalries(db: Db): Promise<Rivalries> {
  const rules = await derbyRules(db);
  // İçinde bulunulan sezon (fikstürdeki en büyük sezon); `service.ts`'e bağımlı olmasın diye burada.
  const [last] = await db
    .select({ season: max(fixtures.season) })
    .from(fixtures)
    .where(realSeason());
  const season = last?.season ?? 1;
  const rows = await db
    .select()
    .from(rivalryEntries)
    .where(eq(rivalryEntries.season, season))
    .orderBy(desc(rivalryEntries.createdAt), desc(rivalryEntries.id));
  const byPair = new Map<string, typeof rows>();
  for (const r of rows) {
    const key = rivalryKey(r.clubLow, r.clubHigh);
    byPair.set(key, [...(byPair.get(key) ?? []), r]);
  }
  const list = [...byPair.values()].map((entries) => {
    const tension = Math.max(
      0,
      entries.reduce((sum, e) => sum + e.points, 0),
    );
    return {
      clubIds: [entries[0]!.clubLow, entries[0]!.clubHigh] as [string, string],
      tension,
      derby: tension >= rules.threshold,
      recent: entries.slice(0, RECENT).map((e) => ({
        fixtureId: e.fixtureId,
        reason: e.reason,
        points: e.points,
        count: e.count,
      })),
    };
  });
  return {
    rules,
    rivalries: list
      .filter((r) => r.tension > 0)
      .sort((x, y) => y.tension - x.tension || (x.clubIds.join() < y.clubIds.join() ? -1 : 1)),
  };
}
