import type { TeamStaff } from "@kagz/engine";
import {
  FORMATIONS,
  type CoachAttributes,
  type PerScenario,
  type TacticFamiliarity,
} from "@kagz/shared";
import { and, desc, eq, inArray, isNotNull, lt, ne, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { coaches, fixtures, matchInputs } from "../db/schema";
import {
  adaptationMatches,
  familiarity,
  injuryRiskFactor,
  neededWithinWindow,
  recoveryFactor,
  unfamiliarity,
  type CoachDevelopmentRules,
} from "../domain/coach-effects";
import { getSetting } from "../settings/service";
import { official } from "./competition";

/** Kulübün antrenörünün özellikleri; antrenörü yoksa null. */
export async function coachAttributesOf(db: Db, clubId: string): Promise<CoachAttributes | null> {
  const [row] = await db
    .select({ attributes: coaches.attributes })
    .from(coaches)
    .where(eq(coaches.clubId, clubId));
  return row?.attributes ?? null;
}

/** Antrenörü olan bütün kulüpler: kulüp → antrenörün özellikleri. */
export async function coachAttributesByClub(db: Db): Promise<Map<string, CoachAttributes>> {
  const rows = await db
    .select({ clubId: coaches.clubId, attributes: coaches.attributes })
    .from(coaches)
    .where(isNotNull(coaches.clubId));
  return new Map(rows.map((r) => [r.clubId!, r.attributes]));
}

/** T çarpanının sayıları (`settings` › `coach.*`). */
export async function coachDevelopmentRules(db: Db): Promise<CoachDevelopmentRules> {
  return {
    ...(await getSetting(db, "coach.developmentRange")),
    youthUnderAge: await getSetting(db, "coach.youthUnderAge"),
    noCoach: await getSetting(db, "coach.noCoachMultiplier"),
  };
}

/** Kulübün toparlanma çarpanı: antrenörünün kondisyoner özelliğinden (antrenörsüz 1). */
export async function clubRecoveryFactor(db: Db, clubId: string): Promise<number> {
  return recoveryFactor(
    await coachAttributesOf(db, clubId),
    await getSetting(db, "coach.recoverySpread"),
  );
}

/**
 * Kulübün `fixture` maçından önceki resmi maçlarında oynadığı formasyonlar, yeniden eskiye.
 * `fixture.id` yoksa (sıradaki maç yok) `scheduledAt` anından önceki maçlar.
 */
async function formationHistory(
  db: Db,
  clubId: string,
  fixture: { id?: string; scheduledAt: Date },
  limit: number,
): Promise<string[]> {
  const rows = await db
    .select({
      formation: sql<string | null>`case when ${fixtures.homeClubId} = ${clubId}
        then ${matchInputs.input}->'home'->'tactic'->>'formation'
        else ${matchInputs.input}->'away'->'tactic'->>'formation' end`,
    })
    .from(fixtures)
    .innerJoin(matchInputs, eq(matchInputs.fixtureId, fixtures.id))
    .where(
      and(
        or(eq(fixtures.homeClubId, clubId), eq(fixtures.awayClubId, clubId)),
        inArray(fixtures.status, ["played", "live"]),
        lt(fixtures.scheduledAt, fixture.scheduledAt),
        fixture.id ? ne(fixtures.id, fixture.id) : undefined,
        official(),
      ),
    )
    .orderBy(desc(fixtures.scheduledAt))
    .limit(limit);
  return rows.flatMap((r) => (r.formation ? [r.formation] : []));
}

const round4 = (value: number) => Math.round(value * 10_000) / 10_000;

/**
 * Antrenörün bu maça etkileri (motor girdisi `staff`): kondisyonerin sakatlık riski çarpanı ve
 * takımın oynayacağı formasyona alışma kaybı (antrenörün taktik bilgisi alışma süresini belirler).
 * Senaryo formasyonlarının (paket 2) kaybı aynı kuralla, senaryo başına hesaplanır: senaryo o
 * formasyona geçince takım ona ne kadar alışıksa o kadar verimli oynar.
 * Etkisiz değerler yazılmaz; hepsi etkisizse undefined döner (girdi antrenörsüz maçla aynı kalır).
 */
export async function teamStaff(
  db: Db,
  clubId: string,
  fixture: { id: string; scheduledAt: Date },
  formation: string,
  scenarioFormations: PerScenario<string> = {},
): Promise<TeamStaff | undefined> {
  const coach = await coachAttributesOf(db, clubId);
  const injuryRisk = round4(injuryRiskFactor(coach, await getSetting(db, "coach.injurySpread")));
  const rules = await getSetting(db, "coach.tacticFamiliarity");
  const history = await formationHistory(db, clubId, fixture, rules.window);
  const needed = adaptationMatches(coach, rules);
  const loss = round4(unfamiliarity(formation, history, needed, rules));
  const scenarioUnfamiliarity: PerScenario<number> = {};
  for (const [scenario, f] of Object.entries(scenarioFormations) as [
    keyof PerScenario<string>,
    string | undefined,
  ][]) {
    if (!f || f === formation) continue;
    const value = round4(unfamiliarity(f, history, needed, rules));
    if (value > 0) scenarioUnfamiliarity[scenario] = value;
  }
  const staff: TeamStaff = {
    ...(injuryRisk !== 1 ? { injuryRisk } : {}),
    ...(loss > 0 ? { unfamiliarity: loss } : {}),
    ...(Object.keys(scenarioUnfamiliarity).length > 0 ? { scenarioUnfamiliarity } : {}),
  };
  return Object.keys(staff).length > 0 ? staff : undefined;
}

/**
 * Taktik ekranındaki benimseme oranları (`getTactic.familiarity`): takım her formasyonu sıradaki
 * maçta ne kadar benimsemiş. Maçın kilidindeki `teamStaff` hesabıyla aynı geçmiş ve kural.
 * `fixture`: kulübün sıradaki maçı; yoksa `now` anına kadar oynanan maçlara bakılır.
 */
export async function tacticFamiliarity(
  db: Db,
  clubId: string,
  fixture: { id: string; scheduledAt: Date } | null,
  now: Date,
): Promise<TacticFamiliarity> {
  const coach = await coachAttributesOf(db, clubId);
  const rules = await getSetting(db, "coach.tacticFamiliarity");
  const history = await formationHistory(db, clubId, fixture ?? { scheduledAt: now }, rules.window);
  const needed = adaptationMatches(coach, rules);
  return {
    matchesNeeded: neededWithinWindow(needed, rules),
    window: Math.max(1, Math.round(rules.window)),
    formations: FORMATIONS.map((formation) => {
      const f = familiarity(formation, history, needed, rules);
      return { formation, ...f, loss: round4(f.loss) };
    }),
  };
}
