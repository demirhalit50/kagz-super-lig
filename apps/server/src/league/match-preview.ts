import type { LineupEntry, MatchInput, MatchPreview, PreviewLineup } from "@kagz/shared";
import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { fixtures, matchInputs, players, tactics } from "../db/schema";
import { matchSquad } from "../domain/discipline";
import { rowToInternal } from "../domain/players";
import { isUsableTactic, resolveMatchTacticSource } from "../domain/tactics";
import { autoFormationOf } from "./auto-formation";
import { entryConditionsAt } from "./entry-conditions";
import { notFound } from "../http/errors";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Maç önü gösterilen durumlar: başlamamış maçlar (kilitli olan dahil). */
const UPCOMING = new Set(["scheduled", "locked"]);

/**
 * Maç önü (GAME_DESIGN › Maç öncesi görünürlük; kullanıcı kararı, 2026-12-08): iki takımın
 * muhtemel dizilimi, ligdeki herkese açık. Hesap maç günü işinin `loadTeam`'iyle aynıdır: maç
 * saatinde sakat ve cezalı olmayan kadroya göre kayıtlı taktik onarılır, kayıt yoksa otomatik
 * dizilim kurulur. Maç kilitlendiyse dondurulmuş girdideki dizilim döner (kesin). Yalnızca
 * formasyon ve ilk 11; roller, talimatlar ve yedekler yanıta girmez.
 */
export async function matchPreview(db: Db, fixtureId: string): Promise<MatchPreview | null> {
  if (!UUID.test(fixtureId)) throw notFound("Maç");
  const [fixture] = await db.select().from(fixtures).where(eq(fixtures.id, fixtureId));
  if (!fixture) throw notFound("Maç");
  if (!UPCOMING.has(fixture.status)) return null;

  const frozen =
    fixture.status === "locked"
      ? (await db.select().from(matchInputs).where(eq(matchInputs.fixtureId, fixture.id)))[0]?.input
      : undefined;
  const side = async (clubId: string, team: MatchInput["home"] | undefined) =>
    team ? frozenLineup(db, clubId, team) : liveLineup(db, clubId, fixture.scheduledAt);
  return {
    fixtureId: fixture.id,
    home: await side(fixture.homeClubId, frozen?.home),
    away: await side(fixture.awayClubId, frozen?.away),
  };
}

async function savedTactic(db: Db, clubId: string): Promise<unknown> {
  const [row] = await db.select().from(tactics).where(eq(tactics.clubId, clubId));
  return row?.tactic;
}

/** Kilitli maç: dondurulmuş girdideki taktik ve oyuncular. */
async function frozenLineup(
  db: Db,
  clubId: string,
  team: MatchInput["home"],
): Promise<PreviewLineup | null> {
  const byId = new Map(team.players.map((p) => [p.id, p]));
  const starters: LineupEntry[] = [];
  for (const s of team.tactic.lineup) {
    const p = byId.get(s.playerId);
    if (!p) return null;
    starters.push({
      slot: s.slot,
      playerId: p.id,
      shirtNumber: p.shirtNumber,
      name: p.name,
      position: p.position,
    });
  }
  return {
    formation: team.tactic.formation,
    starters: starters.sort((a, b) => a.slot - b.slot),
    source: isUsableTactic(await savedTactic(db, clubId)) ? "saved" : "auto",
    final: true,
  };
}

/** Kilitlenmemiş maç: maç saatindeki kadroya göre oynayacak taktik. */
async function liveLineup(db: Db, clubId: string, kickoff: Date): Promise<PreviewLineup | null> {
  const rows = await db
    .select()
    .from(players)
    .where(eq(players.clubId, clubId))
    .orderBy(asc(players.shirtNumber), asc(players.id));
  const squad = matchSquad(rows, kickoff);
  if (squad.length < 11) return null;
  // Taktiği olmayan kulübün otomatik dizilimi maç saatindeki kondisyonla (maç günü işiyle aynı).
  const conditions = await entryConditionsAt(db, clubId, squad, kickoff);
  const { tactic, source } = resolveMatchTacticSource(
    await savedTactic(db, clubId),
    squad.map(rowToInternal),
    (id) => conditions.get(id),
    await autoFormationOf(db, clubId),
  );
  const byId = new Map(squad.map((p) => [p.id, p]));
  const starters: LineupEntry[] = [];
  for (const s of tactic.lineup) {
    const p = byId.get(s.playerId);
    if (!p) return null;
    starters.push({
      slot: s.slot,
      playerId: p.id,
      shirtNumber: p.shirtNumber,
      name: `${p.firstName} ${p.lastName}`,
      position: p.position,
    });
  }
  return {
    formation: tactic.formation,
    starters: starters.sort((a, b) => a.slot - b.slot),
    source,
    final: false,
  };
}
