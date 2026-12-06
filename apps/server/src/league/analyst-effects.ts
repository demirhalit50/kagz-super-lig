import { OPPONENT_ANALYSIS_MATCHES, type TeamInstructions } from "@kagz/shared";
import { and, desc, eq, lt, or } from "drizzle-orm";
import type { Db } from "../db/client";
import { analysts, fixtures, matchInputs } from "../db/schema";
import { averageInstructions, isCounterTactic } from "../domain/analyst-report";
import { getSetting } from "../settings/service";
import { official } from "./competition";

const round4 = (v: number) => Math.round(v * 10_000) / 10_000;

const core = (i: TeamInstructions) => ({
  mentality: i.mentality,
  pressing: i.pressing,
  defensiveLine: i.defensiveLine,
  tempo: i.tempo,
  width: i.width,
  passingStyle: i.passingStyle,
});

/**
 * Analistin karşı taktik etkisi (Halit kararı, 2026-12-06; GAME_DESIGN › Analist › Maça küçük
 * etki): kulübün analisti varsa ve maça giden taktik, rakibin bu maçtan önceki son 3 maçındaki
 * talimatlarına (analistin gördüğü stil) göre doğru bir karşı taktikse
 * `analyst.counterBonusMax × Rakip analizi / 20`; değilse 0. Kilit anında maç girdisine yazılır.
 */
export async function analystCounterBonus(
  db: Db,
  clubId: string,
  opponentClubId: string,
  instructions: TeamInstructions,
  before: Date,
): Promise<number> {
  const [analyst] = await db.select().from(analysts).where(eq(analysts.clubId, clubId));
  if (!analyst) return 0;
  const max = await getSetting(db, "analyst.counterBonusMax");
  if (max <= 0) return 0;
  const recent = await db
    .select({ fixture: fixtures, input: matchInputs.input })
    .from(fixtures)
    .innerJoin(matchInputs, eq(matchInputs.fixtureId, fixtures.id))
    .where(
      and(
        eq(fixtures.status, "played"),
        eq(fixtures.forfeit, false),
        lt(fixtures.scheduledAt, before),
        official(),
        or(eq(fixtures.homeClubId, opponentClubId), eq(fixtures.awayClubId, opponentClubId)),
      ),
    )
    .orderBy(desc(fixtures.scheduledAt), desc(fixtures.round))
    .limit(OPPONENT_ANALYSIS_MATCHES);
  const style = averageInstructions(
    recent.map((r) =>
      core(r.input[r.fixture.homeClubId === opponentClubId ? "home" : "away"].tactic.instructions),
    ),
  );
  if (!style || !isCounterTactic(core(instructions), style)) return 0;
  return round4((max * analyst.attributes.opponentScouting) / 20);
}
