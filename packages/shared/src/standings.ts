import { z } from "zod";
import { IdSchema } from "./common";
import { DivisionSchema } from "./divisions";
import type { Fixture } from "./match";

/**
 * Puan tablosu. Kurallar (GAME_DESIGN > Lig yapısı): galibiyet 3, beraberlik 1 puan.
 * Puan eşitliğinde ikili averaj (kullanıcı kararı, 2026-12-05): aralarındaki maçlar bittiyse
 * aralarındaki puan, averaj ve atılan gol; sonra genel averaj, genel atılan gol, sezonun kura
 * sırası. Hesap burada tek yerde durur; sunucu ve web mock'u aynı fonksiyonu kullanır.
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
    /** Puan; kredi cezası düşüldükten sonra (eksi olabilir). */
    points: z.number().int(),
    /**
     * Kredi borcu yüzünden silinen puan (pozitif; GAME_DESIGN › Kredi). Ceza yoksa alan yok.
     * `points` bu düşülmüş hâlidir.
     */
    deduction: z.number().int().min(1).optional(),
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

const goalDiff = (t: Tally) => t.goalsFor - t.goalsAgainst;
/** Mini tablo (kendi aralarındaki maçlar): puan, averaj, atılan gol. */
const miniOrder = (a: Tally, b: Tally) =>
  b.points - a.points || goalDiff(b) - goalDiff(a) || b.goalsFor - a.goalsFor;
/** Genel averaj, sonra genel atılan gol. */
const overallOrder = (a: Tally, b: Tally) => goalDiff(b) - goalDiff(a) || b.goalsFor - a.goalsFor;

/** Sıralı listeyi `same` ile eşit sayılan ardışık gruplara böler. */
function runs<T>(sorted: readonly T[], same: (a: T, b: T) => boolean): T[][] {
  const out: T[][] = [];
  for (const item of sorted) {
    const last = out.at(-1);
    if (last && same(last[0]!, item)) last.push(item);
    else out.push([item]);
  }
  return out;
}

type StandingsFixture = Pick<
  Fixture,
  "homeClubId" | "awayClubId" | "round" | "scheduledAt" | "status" | "score"
>;

/**
 * Eşit takımların aralarındaki maçlar bitti mi: her takım diğerleriyle hem içeride hem dışarıda
 * oynamış olmalı (çift devreli lig). Admin'in iptal ettiği (`cancelled`) eşleşme beklenmez.
 */
function headToHeadComplete(
  ids: ReadonlySet<string>,
  games: readonly Played[],
  fixtures: readonly StandingsFixture[],
): boolean {
  const done = new Set(
    [...games, ...fixtures.filter((f) => f.status === "cancelled")].map(
      (g) => `${g.homeClubId}>${g.awayClubId}`,
    ),
  );
  for (const home of ids) {
    for (const away of ids) {
      if (home !== away && !done.has(`${home}>${away}`)) return false;
    }
  }
  return true;
}

/**
 * Puanı eşit takımları sıralar (ikili averaj; GAME_DESIGN › Puan eşitliği). Aralarındaki bütün
 * maçlar bittiyse o maçlardan bir mini tablo kurulur (puan, averaj, atılan gol). Mini tablo
 * yalnızca bir kısmını ayırırsa, hâlâ eşit kalanlara yalnızca kendi aralarındaki maçlarla yeniden
 * bakılır. Maçlar bitmediyse ya da mini tablo hiçbirini ayırmadıysa genel averaj, genel atılan gol
 * ve son olarak `rank` (sezonun kura sırası).
 */
function breakTie(
  group: readonly Tally[],
  games: readonly Played[],
  fixtures: readonly StandingsFixture[],
  rank: ReadonlyMap<string, number>,
): Tally[] {
  if (group.length < 2) return [...group];
  const ids = new Set(group.map((g) => g.clubId));
  if (headToHeadComplete(ids, games, fixtures)) {
    const h2h = tally(
      [...ids],
      games.filter((g) => ids.has(g.homeClubId) && ids.has(g.awayClubId)),
    );
    const mini = (t: Tally) => h2h.get(t.clubId)!;
    const sorted = [...group].sort((a, b) => miniOrder(mini(a), mini(b)));
    const parts = runs(sorted, (a, b) => miniOrder(mini(a), mini(b)) === 0);
    if (parts.length > 1) return parts.flatMap((part) => breakTie(part, games, fixtures, rank));
  }
  return [...group].sort((a, b) => overallOrder(a, b) || rank.get(a.clubId)! - rank.get(b.clubId)!);
}

/**
 * Oynanmış maçlardan puan tablosu. Sıra puana göre; puanı eşit takımlar ikili averajla ayrılır
 * (`breakTie`). Son ölçüt `clubIds` sırasıdır: sunucu burada sezonun kura sırasını verir
 * (GAME_DESIGN › Lig ve sezon yapısı), böylece son ölçüt kimsenin değiştiremeyeceği, herkesin
 * doğrulayabileceği bir sıradır. İkili averajın uygulanıp uygulanmayacağı oynanmış maçlardan
 * anlaşılır (eşleşmenin iki maçı da oynandı mı); iptal edilen maçlar için `fixtures` içinde
 * `cancelled` durumundaki maç da verilmelidir.
 *
 * `deductions`: kulüp → silinen puan (kredi cezası; GAME_DESIGN › Kredi). Toplam puandan düşülür;
 * ikili averajın mini tablosu yalnızca maçlardan hesaplanır.
 */
export function computeStandings(
  clubIds: readonly string[],
  fixtures: readonly StandingsFixture[],
  deductions?: ReadonlyMap<string, number>,
): StandingRow[] {
  const games = fixtures.filter(
    (f): f is typeof f & Played => f.status === "played" && f.score !== null,
  );
  const all = tally(clubIds, games);
  for (const t of all.values()) t.points -= deductions?.get(t.clubId) ?? 0;
  const rank = new Map(clubIds.map((id, i) => [id, i]));
  const sorted = [...all.values()].sort((a, b) => b.points - a.points);
  const out = runs(sorted, (a, b) => a.points === b.points).flatMap((group) =>
    breakTie(group, games, fixtures, rank),
  );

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
    ...((deductions?.get(r.clubId) ?? 0) > 0 ? { deduction: deductions!.get(r.clubId)! } : {}),
    form: [...r.results]
      .sort((a, b) => a.round - b.round || (a.at < b.at ? -1 : 1))
      .slice(-5)
      .map((x) => x.r),
  }));
}
