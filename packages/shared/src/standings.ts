import { z } from "zod";
import { IdSchema } from "./common";
import { DivisionSchema } from "./divisions";
import type { Fixture } from "./match";

/**
 * Puan tablosu. Kurallar (GAME_DESIGN > Lig yapısı): galibiyet 3, beraberlik 1 puan.
 * Puan eşitliğinde sırasıyla averaj, atılan gol, ikili maçlar, sezonun kura sırası.
 * Hesap burada tek yerde durur; sunucu ve web mock'u aynı fonksiyonu kullanır.
 */

export const POINTS_WIN = 3;
export const POINTS_DRAW = 1;

export const FormResultSchema = z.enum(["W", "D", "L"]);
export type FormResult = z.infer<typeof FormResultSchema>;

export const StandingRowSchema = z
  .object({
    position: z.number().int().min(1),
    clubId: IdSchema,
    played: z.number().int().min(0),
    won: z.number().int().min(0),
    drawn: z.number().int().min(0),
    lost: z.number().int().min(0),
    goalsFor: z.number().int().min(0),
    goalsAgainst: z.number().int().min(0),
    goalDifference: z.number().int(),
    points: z.number().int().min(0),
    /** Son 5 maç, en eskiden en yeniye. */
    form: z.array(FormResultSchema).max(5),
  })
  .strict();
export type StandingRow = z.infer<typeof StandingRowSchema>;

export const StandingsSchema = z
  .object({
    season: z.number().int().min(1),
    rows: z.array(StandingRowSchema),
    /** İki lig varken tablonun ligi. */
    division: DivisionSchema.optional(),
  })
  .strict();
export type Standings = z.infer<typeof StandingsSchema>;

type Played = Pick<Fixture, "homeClubId" | "awayClubId" | "round" | "scheduledAt"> & {
  score: { home: number; away: number };
};

interface Tally {
  clubId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  points: number;
  results: { at: string; round: number; r: FormResult }[];
}

function tally(clubIds: readonly string[], games: readonly Played[]): Map<string, Tally> {
  const t = new Map<string, Tally>(
    clubIds.map((clubId) => [
      clubId,
      {
        clubId,
        played: 0,
        won: 0,
        drawn: 0,
        lost: 0,
        goalsFor: 0,
        goalsAgainst: 0,
        points: 0,
        results: [],
      },
    ]),
  );
  for (const g of games) {
    const sides = [
      [g.homeClubId, g.score.home, g.score.away],
      [g.awayClubId, g.score.away, g.score.home],
    ] as const;
    for (const [clubId, gf, ga] of sides) {
      const row = t.get(clubId);
      if (!row) continue;
      row.played++;
      row.goalsFor += gf;
      row.goalsAgainst += ga;
      const r: FormResult = gf > ga ? "W" : gf === ga ? "D" : "L";
      if (r === "W") {
        row.won++;
        row.points += POINTS_WIN;
      } else if (r === "D") {
        row.drawn++;
        row.points += POINTS_DRAW;
      } else {
        row.lost++;
      }
      row.results.push({ at: g.scheduledAt, round: g.round, r });
    }
  }
  return t;
}

const primary = (a: Tally, b: Tally) =>
  b.points - a.points ||
  b.goalsFor - b.goalsAgainst - (a.goalsFor - a.goalsAgainst) ||
  b.goalsFor - a.goalsFor;

/**
 * Puan, averaj ve atılan golde eşit kalan takımları ikili maçlarla ayırır: aralarındaki maçlardan
 * bir mini tablo kurulur (puan, averaj, atılan gol). Mini tablo yalnızca bir kısmını ayırırsa,
 * hâlâ eşit kalanlara yalnızca kendi aralarındaki maçlarla yeniden bakılır. Hiç ayrışmayan grup
 * `rank` sırasıyla (sezonun kura sırası) dizilir.
 */
function breakTie(
  group: readonly Tally[],
  games: readonly Played[],
  rank: ReadonlyMap<string, number>,
): Tally[] {
  if (group.length < 2) return [...group];
  const ids = new Set(group.map((g) => g.clubId));
  const h2h = tally(
    [...ids],
    games.filter((g) => ids.has(g.homeClubId) && ids.has(g.awayClubId)),
  );
  const mini = (t: Tally) => h2h.get(t.clubId)!;
  const sorted = [...group].sort((a, b) => primary(mini(a), mini(b)));
  const out: Tally[] = [];
  for (let i = 0; i < sorted.length;) {
    let j = i + 1;
    while (j < sorted.length && primary(mini(sorted[i]!), mini(sorted[j]!)) === 0) j++;
    const still = sorted.slice(i, j);
    if (still.length === group.length) {
      // İkili maçlar hiçbirini ayırmadı: kura sırası.
      out.push(...still.sort((a, b) => rank.get(a.clubId)! - rank.get(b.clubId)!));
    } else {
      out.push(...breakTie(still, games, rank));
    }
    i = j;
  }
  return out;
}

/**
 * Oynanmış maçlardan puan tablosu. Sıra: puan, averaj, atılan gol; hâlâ eşit kalanlar ikili
 * maçlarla ayrılır (`breakTie`). İkili maçlar da eşitse `clubIds` sırası belirler: sunucu burada
 * sezonun kura sırasını verir (GAME_DESIGN › Lig ve sezon yapısı), böylece son ölçüt kimsenin
 * değiştiremeyeceği, herkesin doğrulayabileceği bir sıradır.
 */
export function computeStandings(
  clubIds: readonly string[],
  fixtures: readonly Pick<
    Fixture,
    "homeClubId" | "awayClubId" | "round" | "scheduledAt" | "status" | "score"
  >[],
): StandingRow[] {
  const games = fixtures.filter(
    (f): f is typeof f & Played => f.status === "played" && f.score !== null,
  );
  const all = tally(clubIds, games);
  const rank = new Map(clubIds.map((id, i) => [id, i]));
  const sorted = [...all.values()].sort((a, b) => primary(a, b));

  const out: Tally[] = [];
  for (let i = 0; i < sorted.length;) {
    let j = i + 1;
    while (j < sorted.length && primary(sorted[i]!, sorted[j]!) === 0) j++;
    out.push(...breakTie(sorted.slice(i, j), games, rank));
    i = j;
  }

  return out.map((r, i) => ({
    position: i + 1,
    clubId: r.clubId,
    played: r.played,
    won: r.won,
    drawn: r.drawn,
    lost: r.lost,
    goalsFor: r.goalsFor,
    goalsAgainst: r.goalsAgainst,
    goalDifference: r.goalsFor - r.goalsAgainst,
    points: r.points,
    form: [...r.results]
      .sort((a, b) => a.round - b.round || (a.at < b.at ? -1 : 1))
      .slice(-5)
      .map((x) => x.r),
  }));
}
