import { randomBytes } from "node:crypto";
import { and, asc, eq, max, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { developmentRuns, fixtures, staffShortlists } from "../db/schema";
import { leagueOnly } from "./competition";
import { seasonState } from "./contracts";
import { unfinished } from "./fixture-status";

/**
 * Kulübe özel haftalık aday listesinin takvimi (GAME_DESIGN › Antrenör › Doğrudan anlaşma ve
 * antrenör scout'u: "Liste haftada bir, haftanın son maç günü işinden sonra yenilenir"). Antrenör
 * listesi bunu kullanır; genç yetenek avcısının listesi de aynı takvimle çalışacak.
 *
 * - **Sezon içinde** hafta, lig haftasıdır: haftanın bütün maçları bitip haftalık gelişim
 *   hesaplanınca (`development_runs`) liste eskir. Ertelenen maçı olan hafta, o maç oynanınca biter.
 * - **Sezon dışında** (oynanacak lig maçı yok: sezonlar arası, ligi sıfırladıktan sonraki ara
 *   dönem) maç günü olmadığı için liste üretildikten 7 gün sonra eskir.
 *
 * Liste kulüp onu açtığında (ya da imza denerken) eskimişse yeniden üretilir; ayrı bir iş yok.
 */

/** Aday listesi üretimi ve serbest antrenör seçimi aynı anda tek işlemde (bir aday tek listede). */
export const SHORTLIST_LOCK = 7_210_007;

/**
 * Aday listesi üretiminin rastgele tohumu (antrenör, analist ve avcı listeleri; botun kendiliğinden
 * tuttuğu antrenör ve analist dahil). Testlerde sabit ve sıralıdır (`src/test/setup.ts`): aday
 * seviyesini ölçen testler rastgele tohumla ara sıra, yeniden üretilemeyen biçimde kırılıyordu.
 */
export function shortlistSeed(): string {
  return randomBytes(16).toString("hex");
}

const OFF_SEASON_MS = 7 * 86_400_000;

export interface ShortlistWeek {
  /** Listenin ait olduğu hafta: sezon ve bütün maçları biten (gelişimi hesaplanan) son lig haftası. */
  generation: string;
  /** Sıradaki lig haftasının son maçının başlama saati; sezon dışında null. */
  weekEndsAt: Date | null;
}

/** İçinde bulunulan aday listesi haftası. */
export async function shortlistWeek(db: Db): Promise<ShortlistWeek> {
  const { season } = await seasonState(db);
  const [ran] = await db
    .select({ week: max(developmentRuns.week) })
    .from(developmentRuns)
    .where(eq(developmentRuns.season, season));
  // Günlük gelişimde hafta, bütün maçları biten son lig haftasıdır (haftalık gelişimde ikisi aynı).
  const rounds = await db
    .select({
      round: fixtures.round,
      open: sql<number>`count(*) filter (where ${unfinished()})::int`,
    })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), leagueOnly()))
    .groupBy(fixtures.round);
  const complete = rounds.filter((r) => r.open === 0).reduce((m, r) => Math.max(m, r.round), 0);
  const [next] = await db
    .select({ round: fixtures.round })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), leagueOnly(), unfinished()))
    .orderBy(asc(fixtures.round))
    .limit(1);
  let weekEndsAt: Date | null = null;
  if (next) {
    const [last] = await db
      .select({ at: sql<string>`max(${fixtures.scheduledAt})` })
      .from(fixtures)
      .where(and(eq(fixtures.season, season), leagueOnly(), eq(fixtures.round, next.round)));
    weekEndsAt = last?.at ? new Date(last.at) : null;
  }
  return { generation: `${season}:${Math.max(ran?.week ?? 0, complete)}`, weekEndsAt };
}

type ShortlistRow = typeof staffShortlists.$inferSelect;

/** Liste eskidi mi (hafta değişti ya da sezon dışında 7 gün geçti)? */
export function shortlistStale(row: ShortlistRow, week: ShortlistWeek, now: Date): boolean {
  if (row.generation !== week.generation) return true;
  return week.weekEndsAt === null && now.getTime() >= row.generatedAt.getTime() + OFF_SEASON_MS;
}

/** Listenin bir sonraki yenilenme zamanı (yanıttaki `refreshesAt`). */
export function shortlistRefreshesAt(row: ShortlistRow, week: ShortlistWeek): Date {
  return week.weekEndsAt ?? new Date(row.generatedAt.getTime() + OFF_SEASON_MS);
}
