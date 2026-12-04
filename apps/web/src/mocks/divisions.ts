import {
  computeStandings,
  divisionMoves,
  nextSeasonDivisions,
  type Club,
  type Division,
  type DivisionMap,
  type DivisionRules,
  type Fixture,
  type LeagueStructure,
  type SeasonPlan,
  type Standings,
} from "@kagz/shared";
import { clubs, fixtures, fixturesWithScores, leagueClubIds } from "./data";

/**
 * Mock iki lig (gerçeği sunucuda, Faz 8 [B]). Varsayılan tek lig: `map` null. İki lig açıkken
 * aynı ligdeki kulüplerin maçları o ligin maçı sayılır (mock fikstürü tek lig için kurulu;
 * ligler arası maçlar ligsiz kalır). Testler ve geliştirme için `setMockDivisions`.
 */
let map: DivisionMap | null = null;

export function setMockDivisions(m: DivisionMap | null) {
  map = m;
}
/** İptal edilen sezon (GAME_DESIGN › Yeni sezonun numarası): numarası yeniden kullanılabilir. */
let cancelledSeason: number | null = null;
export const markSeasonCancelled = (s: number) => (cancelledSeason = s);
export const reusableSeason = () => (cancelledSeason === season() ? cancelledSeason : null);
export const resetDivisions = () => {
  setMockDivisions(null);
  cancelledSeason = null;
};

const season = () => fixtures[0]?.season ?? 1;

export const withDivision = (c: Club): Club => {
  const division = map?.[c.id];
  return division ? { ...c, division } : c;
};

export function tagFixture(f: Fixture): Fixture {
  if (!map || (f.competition && f.competition !== "league")) return f;
  const h = map[f.homeClubId];
  return h && h === map[f.awayClubId] ? { ...f, division: h } : f;
}

const divisionClubs = (d: Division) => leagueClubIds().filter((id) => map?.[id] === d);

export function divisionStandings(d?: Division): Standings {
  const all = fixturesWithScores().map(tagFixture);
  if (!map) return { season: season(), rows: computeStandings(leagueClubIds(), all) };
  const division = d ?? "super";
  return {
    season: season(),
    division,
    rows: computeStandings(
      divisionClubs(division),
      all.filter((f) => f.division === division),
    ),
  };
}

export function leagueStructure(rules: DivisionRules): LeagueStructure {
  if (!map) {
    return {
      season: season(),
      divisions: [{ division: "super", clubIds: leagueClubIds() }],
      rules,
      playoff: null,
    };
  }
  const sup = divisionStandings("super").rows.map((r) => r.clubId);
  const first = divisionStandings("first").rows.map((r) => r.clubId);
  const done = fixtures.every((f) => !tagFixture(f).division || f.status === "played");
  const m = divisionMoves(sup, first, rules);
  return {
    season: season(),
    divisions: [
      { division: "super", clubIds: sup },
      { division: "first", clubIds: first },
    ],
    rules,
    playoff: done && m.playoff ? { fixtureId: null, ...m.playoff, winnerClubId: null } : null,
  };
}

/** Gelecek sezonun kulüpleri: ligdekiler ve o sezon katılacak botlar. */
export const nextSeasonClubIds = () =>
  clubs.filter((c) => !c.joinsSeason || c.joinsSeason <= season() + 1).map((c) => c.id);

export function seasonPlan(rules: DivisionRules, maxClubs: number): SeasonPlan {
  const ids = nextSeasonClubIds();
  const suggested: DivisionMap = {};
  let basis: SeasonPlan["basis"];
  if (map) {
    const sup = divisionStandings("super").rows.map((r) => r.clubId);
    const first = divisionStandings("first").rows.map((r) => r.clubId);
    Object.assign(suggested, nextSeasonDivisions(sup, first, rules, null));
    basis = "moves";
  } else {
    const order = divisionStandings().rows.map((r) => r.clubId);
    const half = Math.ceil(order.length / 2);
    order.forEach((id, i) => (suggested[id] = i < half ? "super" : "first"));
    basis = "standings";
  }
  for (const id of ids) suggested[id] ??= "first"; // lige yeni girenler 1. Lig'e
  return {
    season: season() + 1,
    suggested,
    basis,
    reusableFrom: reusableSeason(),
    clubCount: ids.length,
    maxClubs,
  };
}
