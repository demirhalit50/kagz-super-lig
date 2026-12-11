import { simulateMatch } from "@kagz/engine";
import type { MatchFixingSimulation, MatchInput, User } from "@kagz/shared";
import { and, asc, eq } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { fixtures, matchInputs } from "../db/schema";
import { matchFixingScores, matchFixingSimulations } from "../db/schema-social";
import { HttpError, notFound } from "../http/errors";
import { getSetting } from "../settings/service";
import { bestTactic } from "./match-fixing-score";

/**
 * Karşı-olgu simülasyonu (GAME_DESIGN › Şike tespiti › Detaylı tarama). Motor deterministik
 * olduğu için maç, kilitlenen girdiyle hem oynatılan dizilimle hem en iyi dizilimle (şüphe
 * puanındaki "en iyi 11") `matchFixing.simulations` farklı tohumla oynatılır; iki dizilim aynı
 * tohumları kullanır (eşleştirilmiş karşılaştırma). Admin isteyince sıraya girer, maç günü işi
 * dakikada bir maçı hesaplar (`runDueMatchFixingSimulation`).
 */

type Row = typeof matchFixingSimulations.$inferSelect;
type Share = MatchFixingSimulation["clubs"][number]["played"];

const NO_SIMULATION: MatchFixingSimulation = {
  status: "none",
  runs: 0,
  clubs: [],
  finishedAt: null,
};

export function toSimulation(row: Row | undefined): MatchFixingSimulation {
  if (!row) return NO_SIMULATION;
  return {
    status: row.status,
    runs: row.runs,
    clubs: row.clubs,
    finishedAt: row.finishedAt?.toISOString() ?? null,
  };
}

export async function fixtureSimulation(db: Db, fixtureId: string): Promise<MatchFixingSimulation> {
  const [row] = await db
    .select()
    .from(matchFixingSimulations)
    .where(eq(matchFixingSimulations.fixtureId, fixtureId));
  return toSimulation(row);
}

/** Simülasyonu sıraya alır; zaten sıradaysa ya da bittiyse olduğu gibi döner. */
export async function requestMatchFixingSimulation(
  db: Db,
  fixtureId: string,
  actor: Pick<User, "id" | "email">,
  now: Date,
): Promise<MatchFixingSimulation> {
  const [existing] = await db
    .select()
    .from(matchFixingSimulations)
    .where(eq(matchFixingSimulations.fixtureId, fixtureId));
  if (existing) return toSimulation(existing);
  const [fixture] = await db.select().from(fixtures).where(eq(fixtures.id, fixtureId));
  if (!fixture) throw notFound("Maç");
  const [input] = await db
    .select({ id: matchInputs.fixtureId })
    .from(matchInputs)
    .where(eq(matchInputs.fixtureId, fixtureId));
  if (fixture.competition !== "league" || fixture.status !== "played" || !input) {
    throw new HttpError(409, "fixture_not_played", "Yalnızca oynanmış lig maçı simüle edilir");
  }
  const runs = await getSetting(db, "matchFixing.simulations");
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const [row] = await tx
      .insert(matchFixingSimulations)
      .values({ fixtureId, status: "pending", runs, requestedAt: now })
      .onConflictDoNothing()
      .returning();
    if (!row) return fixtureSimulation(tx, fixtureId);
    await writeAudit(tx, {
      actor,
      action: "matchFixing.simulate",
      target: fixtureId,
      after: { runs },
    });
    return toSimulation(row);
  });
}

const yieldLoop = () => new Promise<void>((resolve) => setImmediate(resolve));

/**
 * Bir kulüp için oynatılan ve en iyi dizilimle sonuç oranları (saf hesap; test edilebilir).
 * `onTick` her maçtan sonra çağrılır (olay döngüsünü bırakmak için).
 */
export async function counterfactual(
  input: MatchInput,
  side: "home" | "away",
  seed: string,
  runs: number,
  fitCondition: number,
  onTick: (i: number) => Promise<void> = async () => {},
): Promise<{ played: Share; best: Share }> {
  const team = input[side];
  const best = bestTactic(team, fitCondition);
  const bestInput: MatchInput = best ? { ...input, [side]: { ...team, tactic: best } } : input;
  const tally = (counts: { win: number; draw: number; loss: number }): Share => ({
    win: counts.win / runs,
    draw: counts.draw / runs,
    loss: counts.loss / runs,
  });
  const played = { win: 0, draw: 0, loss: 0 };
  const bestCounts = { win: 0, draw: 0, loss: 0 };
  for (let i = 0; i < runs; i++) {
    const s = `${seed}:mf:${i}`;
    for (const [inp, counts] of [
      [input, played],
      [bestInput, bestCounts],
    ] as const) {
      const { score } = simulateMatch(inp.home, inp.away, s, inp.config);
      const mine = side === "home" ? score.home : score.away;
      const theirs = side === "home" ? score.away : score.home;
      counts[mine > theirs ? "win" : mine === theirs ? "draw" : "loss"]++;
    }
    await onTick(i);
  }
  return { played: tally(played), best: tally(bestCounts) };
}

/**
 * Maç günü işi: sıradaki en eski simülasyonu hesaplar (çağrı başına bir maç). Menajerli
 * kulüpler (şüphe puanı olanlar) hesaplanır. Hesaplanan maç döner (yoksa null).
 */
export async function runDueMatchFixingSimulation(db: Db, now: Date): Promise<string | null> {
  const [job] = await db
    .select()
    .from(matchFixingSimulations)
    .where(eq(matchFixingSimulations.status, "pending"))
    .orderBy(asc(matchFixingSimulations.requestedAt))
    .limit(1);
  if (!job) return null;
  const [fixture] = await db.select().from(fixtures).where(eq(fixtures.id, job.fixtureId));
  const [row] = await db.select().from(matchInputs).where(eq(matchInputs.fixtureId, job.fixtureId));
  const scored = await db
    .select({ clubId: matchFixingScores.clubId })
    .from(matchFixingScores)
    .where(eq(matchFixingScores.fixtureId, job.fixtureId));
  const rules = await getSetting(db, "matchFixing.rules");
  const clubs: MatchFixingSimulation["clubs"] = [];
  if (fixture && row) {
    const ids = new Set(scored.map((s) => s.clubId));
    for (const side of ["home", "away"] as const) {
      const clubId = side === "home" ? fixture.homeClubId : fixture.awayClubId;
      if (!ids.has(clubId)) continue;
      const result = await counterfactual(
        row.input,
        side,
        fixture.seed,
        job.runs,
        rules.fitCondition,
        async (i) => {
          if (i % 10 === 9) await yieldLoop();
        },
      );
      clubs.push({ clubId, ...result });
    }
  }
  await db
    .update(matchFixingSimulations)
    .set({ status: "done", clubs, finishedAt: now })
    .where(
      and(
        eq(matchFixingSimulations.fixtureId, job.fixtureId),
        eq(matchFixingSimulations.status, "pending"),
      ),
    );
  return job.fixtureId;
}
