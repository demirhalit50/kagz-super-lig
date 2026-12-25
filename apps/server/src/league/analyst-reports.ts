import {
  OPPONENT_ANALYSIS_MATCHES,
  type AnalystMatchReport,
  type AnalystOpponentReport,
  type Flank,
  type Formation,
  type Side,
  type TeamInstructions,
} from "@kagz/shared";
import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  analysts,
  fixtures,
  matchEvents,
  matchInputs,
  matches,
  players,
  tactics,
} from "../db/schema";
import {
  averageInstructions,
  counterSuggestion,
  flankOf,
  mostCommonFlank,
  reportLevel,
  revealTactic,
  tacticReview,
} from "../domain/analyst-report";
import { getSetting } from "../settings/service";
import { official } from "./competition";
import { clubPlanReview } from "./plan-review";

/**
 * Analist raporları (Halit kararı, 2026-12-06; GAME_DESIGN › Analist; sözleşme shared
 * `analyst.ts`). Raporlar istendiğinde kulübün şu anki analistiyle maç kaydından üretilir
 * (saklanmaz); analisti olmayan kulübe `null`. Yalnızca kulübün sahibine (denetim rotada).
 */

/** Maçı bu kondisyonun altında bitirenler "yorulanlar"dır (sözleşme: %60). */
const TIRED_BELOW = 60;

const analystOf = async (db: Db, clubId: string) =>
  (await db.select().from(analysts).where(eq(analysts.clubId, clubId)))[0] ?? null;

const core = (i: TeamInstructions) => ({
  mentality: i.mentality,
  pressing: i.pressing,
  defensiveLine: i.defensiveLine,
  tempo: i.tempo,
  width: i.width,
  passingStyle: i.passingStyle,
});

/**
 * Maç sonu raporu; analist yoksa, maç kulübün değilse, bitmediyse ya da hükmen sonuçlandıysa null.
 * Derinlik Maç okumaya göre: 1 özet + en iyi / en kötü; 2 + gol kanatları, yorulanlar, sakatlık ve
 * kartlar; 3 + lehimize ve aleyhimize olanlar (maçta sayılan) ve öneri.
 */
export async function analystMatchReport(
  db: Db,
  clubId: string,
  fixtureId: string,
): Promise<AnalystMatchReport | null> {
  const analyst = await analystOf(db, clubId);
  if (!analyst) return null;
  const [fixture] = await db.select().from(fixtures).where(eq(fixtures.id, fixtureId));
  if (!fixture || fixture.status !== "played" || fixture.forfeit) return null;
  const side: Side | null =
    fixture.homeClubId === clubId ? "home" : fixture.awayClubId === clubId ? "away" : null;
  if (!side) return null;
  const other: Side = side === "home" ? "away" : "home";
  const [match] = await db.select().from(matches).where(eq(matches.fixtureId, fixtureId));
  if (!match) return null;
  const events = await db
    .select()
    .from(matchEvents)
    .where(
      and(
        eq(matchEvents.fixtureId, fixtureId),
        inArray(matchEvents.type, ["goal", "yellowCard", "redCard", "injury"]),
      ),
    )
    .orderBy(asc(matchEvents.seq));

  const levels = await getSetting(db, "analyst.reportLevels");
  const level = reportLevel(analyst.attributes.matchReading, levels);
  const names = new Map(
    [
      ...match.lineups.home,
      ...match.lineups.away,
      ...(match.lineups.bench?.home ?? []),
      ...(match.lineups.bench?.away ?? []),
    ].map((p) => [p.playerId, p.name]),
  );
  const nameOf = (id: string) => names.get(id) ?? "Bir oyuncu";
  const own = side === "home" ? match.homeScore : match.awayScore;
  const opp = side === "home" ? match.awayScore : match.homeScore;
  const rated = [...(match.ratings?.[side] ?? [])].sort((a, b) => b.rating - a.rating);
  const rate = (r: { playerId: string; rating: number } | undefined) =>
    r ? { playerId: r.playerId, name: nameOf(r.playerId), rating: r.rating } : null;

  const xgFor = match.stats.xg[side];
  const xgAgainst = match.stats.xg[other];
  const result = own > opp ? "kazandık" : own < opp ? "kaybettik" : "berabere kaldık";
  const summary =
    `${own}-${opp} ${result}. ` +
    (xgFor > xgAgainst + 0.3
      ? own < opp
        ? "Pozisyonlarımız skora dönmedi."
        : "Pozisyon üretiminde üstündük."
      : xgAgainst > xgFor + 0.3
        ? "Rakip daha çok pozisyon buldu."
        : "Pozisyonlar dengeliydi.");

  // Gol olayında `side` golü kazanan takım; kendi kalesine golde bölge savunmacınınkidir, sayılmaz.
  const goals = events.filter((e) => e.type === "goal" && e.zone !== null && e.xg !== null);
  const goalsFor = goals.filter((e) => e.side === side).map((e) => flankOf(e.zone!, side));
  const goalsAgainst = goals.filter((e) => e.side === other).map((e) => flankOf(e.zone!, side));
  const tired = Object.entries(match.aftermath?.finalCondition[side] ?? {})
    .filter(([, c]) => c < TIRED_BELOW)
    .map(([playerId, condition]) => ({
      playerId,
      name: nameOf(playerId),
      condition: Math.round(condition),
    }));
  const incidents = events
    .filter((e) => e.side === side && e.type !== "goal" && e.playerId)
    .map((e) => {
      const who = nameOf(e.playerId!);
      if (e.type === "injury") return `${who} ${e.minute}. dakikada sakatlandı.`;
      if (e.type === "redCard") return `${who} ${e.minute}. dakikada kırmızı kart gördü.`;
      return `${who} ${e.minute}. dakikada sarı kart gördü.`;
    });

  let review: ReturnType<typeof tacticReview> | null = null;
  if (level >= 3) {
    const [input] = await db
      .select({ input: matchInputs.input })
      .from(matchInputs)
      .where(eq(matchInputs.fixtureId, fixtureId));
    if (input) {
      const plan = await clubPlanReview(db, clubId, fixtureId, { withRecent: false });
      const press = plan?.rows.find((r) => r.key === "pressing");
      review = tacticReview({
        rows: plan?.rows ?? [],
        pressedHard: press
          ? [press.setting, ...press.phases.map((p) => p.setting)].includes("Yoğun")
          : input.input[side].tactic.instructions.pressing >= 4,
        xgFor,
        xgAgainst,
        goalsFor: own,
        goalsAgainst: opp,
        tired: tired.length,
        concededFlank: mostCommonFlank(goalsAgainst),
        heavyLossGoals: (await getSetting(db, "analyst.planReview")).heavyLossGoals,
      });
    }
  }
  const deep = level >= 2;
  return {
    fixtureId,
    clubId,
    analystId: analyst.id,
    level,
    summary,
    best: rate(rated[0]),
    worst: rate(rated.length > 1 ? rated[rated.length - 1] : undefined),
    goalsFor: deep ? goalsFor : null,
    goalsAgainst: deep ? goalsAgainst : null,
    tired: deep ? tired : null,
    incidents: deep ? incidents : null,
    worked: review?.worked ?? null,
    didntWork: review?.didntWork ?? null,
    suggestion: review?.suggestion ?? null,
  };
}

/**
 * Rakip raporu (sıradaki maç); analist ya da sıradaki maç yoksa null. Son 3 maçın dondurulmuş
 * girdisinden en sık dizilim ve talimatlar, rakibin kadrosundan en tehlikeli oyuncu (kaleci hariç
 * en yüksek MY), o maçlarda en çok gol yediği kanat. Derinlik Rakip analizine göre; rakibin o an
 * kayıtlı taktiğinden Gözlem eşiklerine göre bilgi açılır.
 */
export async function analystOpponentReport(
  db: Db,
  clubId: string,
): Promise<AnalystOpponentReport | null> {
  const analyst = await analystOf(db, clubId);
  if (!analyst) return null;
  const [next] = await db
    .select()
    .from(fixtures)
    .where(
      and(
        or(eq(fixtures.homeClubId, clubId), eq(fixtures.awayClubId, clubId)),
        inArray(fixtures.status, ["scheduled", "locked"]),
        official(),
      ),
    )
    .orderBy(asc(fixtures.scheduledAt), asc(fixtures.round))
    .limit(1);
  if (!next) return null;
  const opponentClubId = next.homeClubId === clubId ? next.awayClubId : next.homeClubId;

  const recent = await db
    .select({ fixture: fixtures, input: matchInputs.input })
    .from(fixtures)
    .innerJoin(matchInputs, eq(matchInputs.fixtureId, fixtures.id))
    .where(
      and(
        eq(fixtures.status, "played"),
        eq(fixtures.forfeit, false),
        official(),
        or(eq(fixtures.homeClubId, opponentClubId), eq(fixtures.awayClubId, opponentClubId)),
      ),
    )
    .orderBy(desc(fixtures.scheduledAt), desc(fixtures.round))
    .limit(OPPONENT_ANALYSIS_MATCHES);
  const sideIn = (f: typeof fixtures.$inferSelect): Side =>
    f.homeClubId === opponentClubId ? "home" : "away";
  const formations = recent.map((r) => r.input[sideIn(r.fixture)].tactic.formation);
  const formation = mostCommon(formations);
  const instructions = averageInstructions(
    recent.map((r) => core(r.input[sideIn(r.fixture)].tactic.instructions)),
  );

  const conceded: Flank[] = [];
  if (recent.length > 0) {
    const goals = await db
      .select()
      .from(matchEvents)
      .where(
        and(
          inArray(
            matchEvents.fixtureId,
            recent.map((r) => r.fixture.id),
          ),
          eq(matchEvents.type, "goal"),
        ),
      );
    for (const g of goals) {
      const r = recent.find((x) => x.fixture.id === g.fixtureId)!;
      const side = sideIn(r.fixture);
      if (g.side !== side && g.zone !== null && g.xg !== null) conceded.push(flankOf(g.zone, side));
    }
  }
  const weakFlank = mostCommonFlank(conceded);

  const [dangerous] = await db
    .select()
    .from(players)
    .where(and(eq(players.clubId, opponentClubId), eq(players.squad, "first")))
    .orderBy(desc(players.currentAbility), asc(players.id))
    .then((rows) => rows.filter((p) => p.position !== "GK"));

  const levels = await getSetting(db, "analyst.reportLevels");
  const level = reportLevel(analyst.attributes.opponentScouting, levels);
  const [saved] = await db
    .select({ tactic: tactics.tactic })
    .from(tactics)
    .where(eq(tactics.clubId, opponentClubId));
  const revealed = revealTactic(
    saved?.tactic ?? null,
    analyst.attributes.observation,
    await getSetting(db, "analyst.observation"),
  );
  return {
    fixtureId: next.id,
    opponentClubId,
    analystId: analyst.id,
    level,
    formation: formation ?? saved?.tactic.formation ?? null,
    dangerousPlayer: dangerous
      ? {
          playerId: dangerous.id,
          name: `${dangerous.firstName} ${dangerous.lastName}`,
          rating: Math.round(dangerous.currentAbility) / 10,
        }
      : null,
    weakFlank: level >= 2 ? weakFlank : null,
    counterSuggestion: level >= 3 ? counterSuggestion(instructions, weakFlank) : null,
    revealed,
  };
}

function mostCommon(list: readonly Formation[]): Formation | null {
  let best: Formation | null = null;
  let count = 0;
  for (const f of list) {
    const n = list.filter((x) => x === f).length;
    if (n > count) {
      best = f;
      count = n;
    }
  }
  return best;
}
