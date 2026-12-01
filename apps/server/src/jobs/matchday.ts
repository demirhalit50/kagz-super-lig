import { simulateMatch, type EngineConfig, type EngineTeam } from "@kagz/engine";
import type { MatchInput } from "@kagz/shared";
import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { clubs, fixtures, matchEvents, matchInputs, matches, players, tactics } from "../db/schema";
import { verifySeed } from "../domain/commit-reveal";
import { hashMatchInput } from "../domain/match-input";
import { rowToInternal, toEnginePlayer } from "../domain/players";
import { resolveMatchTactic } from "../domain/tactics";
import { getSetting } from "../settings/service";

export interface MatchdayOptions {
  /** Bu ana göre kilit ve maç saati gelmiş maçlar işlenir. */
  now?: Date;
  /** Geliştirme için: tarihe bakmadan bu hafta ve öncesini kilitle ve oynat. */
  upToRound?: number;
}

export interface MatchdaySummary {
  /** Bu çalışmada kilitlenen (girdisi dondurulan) maçlar. */
  locked: string[];
  played: { fixtureId: string; score: string }[];
  /** Başka bir işçi aynı anda işlediği için atlananlar. */
  skipped: number;
  /** Hata veren maçlar: diğer maçları durdurmaz, sonraki çalışmada yeniden denenir. */
  failed: { fixtureId: string; step: "lock" | "play"; error: string }[];
}

const EVENT_BATCH = 500;

type FixtureRow = typeof fixtures.$inferSelect;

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
  if (squad.length < 11) throw new Error(`Kulübün 11 oyuncusu yok: ${club.name}`);
  const [saved] = await db.select().from(tactics).where(eq(tactics.clubId, clubId));
  return {
    meta: { id: club.id, name: club.name },
    players: squad.map(toEnginePlayer),
    tactic: resolveMatchTactic(saved?.tactic, squad),
  };
}

/** Motor ayarları (`settings` › `engine.*`): kilit anındaki değerler girdiyle birlikte dondurulur. */
async function engineConfig(db: Db): Promise<Partial<EngineConfig>> {
  return {
    homeAdvantage: await getSetting(db, "engine.homeAdvantage"),
    xgMultiplier: await getSetting(db, "engine.xgMultiplier"),
    tacticStrength: await getSetting(db, "engine.tacticStrength"),
    // Oyuncu değişikliği gerçek maçlarda açık.
    substitutions: true,
  };
}

/**
 * Maçı kilitler (transaction içinde çağrılır): iki takımın o anki kadrosu ve taktiği ile motor
 * ayarları dondurulur, özeti fikstürde yayımlanır, durum `locked` olur. Maç tam bu girdiyle
 * oynanır; kilitten sonraki hiçbir değişiklik (taktik, kadro, ayar) maçı etkilemez.
 */
async function lockFixture(tx: Db, fixture: FixtureRow): Promise<MatchInput> {
  // jsonb'ye yazılıp okunacak: özet de aynı (JSON'dan geçmiş) değer üzerinden hesaplanır.
  const input = JSON.parse(
    JSON.stringify({
      config: await engineConfig(tx),
      home: await loadTeam(tx, fixture.homeClubId),
      away: await loadTeam(tx, fixture.awayClubId),
    }),
  ) as MatchInput;
  await tx.insert(matchInputs).values({ fixtureId: fixture.id, input });
  await tx
    .update(fixtures)
    .set({ status: "locked", inputHash: hashMatchInput(fixture.seed, input) })
    .where(eq(fixtures.id, fixture.id));
  return input;
}

/** Satırı bu transaction için kilitler; başka işçi tutuyorsa ya da durum değiştiyse null. */
async function claim(
  tx: Db,
  id: string,
  statuses: readonly ("scheduled" | "locked")[],
): Promise<FixtureRow | null> {
  const held = await tx.execute<{ id: string }>(
    sql`select id from fixtures where id = ${id} and status in ${sql.raw(
      `(${statuses.map((s) => `'${s}'`).join(",")})`,
    )} for update skip locked`,
  );
  if (held.length === 0) return null;
  const [fixture] = await tx.select().from(fixtures).where(eq(fixtures.id, id));
  return fixture ?? null;
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Maç günü işi (her dakika çalışır):
 * 1. **Kilit:** maç saatine `league.tacticLockMinutes` kalan maçların girdisi dondurulur
 *    (`lockFixture`), durum `locked` olur.
 * 2. **Oynatma:** saati gelen maçlar dondurulan girdiyle motorda oynatılır; sonuç ve olaylar
 *    kaydedilir, durum `played` olur (seed ve girdi artık açıklanabilir).
 *
 * Her maç kendi transaction'ında işlenir; `FOR UPDATE SKIP LOCKED` ile aynı maç iki kez işlenmez.
 * Bir maçtaki hata diğerlerini durdurmaz: maç `failed` listesine girer ve sonraki çalışmada
 * yeniden denenir. Sunucu kapalı kaldıysa geciken maçlar ilk çalışmada kilitlenip oynatılır.
 */
export async function runMatchday(db: Db, options: MatchdayOptions = {}): Promise<MatchdaySummary> {
  const now = options.now ?? new Date();
  const summary: MatchdaySummary = { locked: [], played: [], skipped: 0, failed: [] };
  const lockMinutes = await getSetting(db, "league.tacticLockMinutes");
  const due = (cutoff: Date) =>
    options.upToRound !== undefined
      ? lte(fixtures.round, options.upToRound)
      : lte(fixtures.scheduledAt, cutoff);

  // --- 1. Kilit ---
  const toLock = await db
    .select({ id: fixtures.id })
    .from(fixtures)
    .where(
      and(eq(fixtures.status, "scheduled"), due(new Date(now.getTime() + lockMinutes * 60_000))),
    )
    .orderBy(asc(fixtures.scheduledAt), asc(fixtures.round));
  for (const { id } of toLock) {
    try {
      const locked = await db.transaction(async (transaction) => {
        const tx = transaction as unknown as Db;
        const fixture = await claim(tx, id, ["scheduled"]);
        if (!fixture) return false;
        await lockFixture(tx, fixture);
        return true;
      });
      if (locked) summary.locked.push(id);
      else summary.skipped++;
    } catch (err) {
      summary.failed.push({ fixtureId: id, step: "lock", error: message(err) });
    }
  }

  // --- 2. Oynatma ---
  const toPlay = await db
    .select({ id: fixtures.id })
    .from(fixtures)
    .where(and(inArray(fixtures.status, ["scheduled", "locked"]), due(now)))
    .orderBy(asc(fixtures.scheduledAt), asc(fixtures.round));
  for (const { id } of toPlay) {
    // Kilidi az önce hata veren maç aynı çalışmada yeniden denenmez (tek hata kaydı).
    if (summary.failed.some((f) => f.fixtureId === id)) continue;
    try {
      const played = await db.transaction(async (transaction) => {
        const tx = transaction as unknown as Db;
        const fixture = await claim(tx, id, ["scheduled", "locked"]);
        if (!fixture) return null;
        if (!verifySeed(fixture.seed, fixture.seedHash)) {
          throw new Error(`Seed hash uyuşmuyor: ${id}`);
        }

        // Kilitlenmemişse (kilit adımı hata verdiyse) şimdi kilitlenir.
        let input: MatchInput;
        let inputHash = fixture.inputHash;
        if (fixture.status === "scheduled") {
          input = await lockFixture(tx, fixture);
          inputHash = hashMatchInput(fixture.seed, input);
        } else {
          const [row] = await tx.select().from(matchInputs).where(eq(matchInputs.fixtureId, id));
          if (!row) throw new Error(`Kilitli maçın girdisi yok: ${id}`);
          input = row.input;
        }
        // Taahhüt: oynatılan girdi, kilit anında özeti yayımlanan girdiyle aynı olmalı.
        if (hashMatchInput(fixture.seed, input) !== inputHash) {
          throw new Error(`Girdi özeti uyuşmuyor: ${id}`);
        }

        const result = simulateMatch(input.home, input.away, fixture.seed, input.config);

        await tx.insert(matches).values({
          fixtureId: id,
          homeScore: result.score.home,
          awayScore: result.score.away,
          stats: result.stats,
          lineups: result.lineups,
          engineInput: { ...input, seed: fixture.seed },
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
        // Reveal: durum "played" olunca API seed'i ve girdiyi gösterir.
        await tx.update(fixtures).set({ status: "played" }).where(eq(fixtures.id, id));
        return `${result.score.home}-${result.score.away}`;
      });
      if (played) summary.played.push({ fixtureId: id, score: played });
      else summary.skipped++;
    } catch (err) {
      summary.failed.push({ fixtureId: id, step: "play", error: message(err) });
    }
  }
  return summary;
}
