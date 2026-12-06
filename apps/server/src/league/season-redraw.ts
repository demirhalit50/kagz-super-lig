import type { Division } from "@kagz/shared";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { budgetTransactions, cupRounds, cupTies, fixtures, seasons } from "../db/schema";
import { getSetting } from "../settings/service";
import { ensureContracts, rescheduleWinterWindow } from "./auction";
import { scheduleCup } from "./cup";
import { ensureOpeningBudgets, payLeagueShare } from "./finance";
import { ensureSquads } from "./season-end";
import { insertLeagueFixtures, planDraw } from "./service";
import { seedYouthSquads } from "./youth";
import { official } from "./competition";

/**
 * Kurulmuş bir sezonun fikstürünü baştan çeker (takım silme ve geri alma, ligi yeniden başlat).
 * Sezonun bütün maçları (lig, kupa, play-off) ve kupası silinir; maçlara bağlı kayıtlar (sonuç,
 * olaylar, dondurulan girdi, spiker anlatımı, PAF maçı, derbi gerginliği, basın soruları) yabancı
 * anahtarla birlikte gider. Kalan kulüplerle doğrulanabilir yeni kura yapılır (tohum kulüp
 * listesinden türer), kupanın takvimi ve ilk turu yeniden kurulur, henüz açılmamış kış transfer
 * dönemi yeni devre arasına kayar. Dönüş: yeni lig maçı sayısı.
 *
 * `startsOn` verilmezse sezonun kayıtlı başlangıç günü kullanılır.
 */
export async function redrawSeason(
  tx: Db,
  season: number,
  clubIds: readonly string[],
  divisions: Map<string, Division> | null,
  now: Date,
  startsOn?: string,
): Promise<number> {
  const [row] = await tx
    .select({ startsOn: seasons.startsOn, drawSalt: seasons.drawSalt })
    .from(seasons)
    .where(eq(seasons.season, season));
  const [first] = await tx
    .select({ at: sql<Date>`min(${fixtures.scheduledAt})` })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), official()));
  // Kura satırı olmayan eski sezonda başlangıç günü ilk maçın günüdür (aynı maç günlerini verir).
  const day =
    startsOn ??
    row?.startsOn ??
    dayIn(await getSetting(tx, "league.timezone"), first?.at ? new Date(first.at) : now);

  await tx.delete(cupTies).where(eq(cupTies.season, season));
  await tx.delete(cupRounds).where(eq(cupRounds.season, season));
  await tx.delete(fixtures).where(eq(fixtures.season, season));

  const plan = await planDraw(
    tx,
    season,
    clubIds,
    divisions ? (id) => divisions.get(id) ?? "first" : null,
    day,
    // 1. sezonun tuzu korunur: aynı kulüplerle aynı eşleşme sırası.
    row?.drawSalt ?? null,
  );
  await tx
    .insert(seasons)
    .values({ season, startsOn: day, drawSeed: plan.seed })
    .onConflictDoUpdate({ target: seasons.season, set: { drawSeed: plan.seed, startsOn: day } });
  await insertLeagueFixtures(tx, season, plan.pairings, plan.dates);
  await scheduleCup(tx, season, clubIds, plan.dates, now);
  await rescheduleWinterWindow(tx, season, plan.dates);
  return plan.pairings.length;
}

/**
 * Sezona sonradan giren kulüplere sezon başında herkese yapılanlar: kadro güvenlik ağı, PAF
 * kadrosu, sözleşmeler, açılış bakiyesi ve (bu sezon henüz almadılarsa) lig ortak geliri. Hepsi
 * yalnızca eksik olanı tamamlar; zaten sezonda olan kulübe dokunmaz.
 */
export async function setUpJoiningClubs(
  tx: Db,
  season: number,
  clubIds: readonly string[],
  divisions: Map<string, Division> | null,
  now: Date,
): Promise<void> {
  await ensureSquads(tx, season);
  await seedYouthSquads(tx, season);
  await ensureContracts(tx, season);
  await ensureOpeningBudgets(tx, season, now);
  if (clubIds.length === 0) return;
  const paid = new Set(
    (
      await tx
        .select({ clubId: budgetTransactions.clubId })
        .from(budgetTransactions)
        .where(
          and(
            inArray(budgetTransactions.clubId, [...clubIds]),
            eq(budgetTransactions.kind, "leagueShare"),
            eq(budgetTransactions.reference, `season:${season}`),
          ),
        )
    ).map((r) => r.clubId),
  );
  const unpaid = clubIds.filter((id) => !paid.has(id));
  if (unpaid.length === 0) return;
  // 1. Lig'de lig ortak geliri Süper Lig'in `league.firstDivisionIncomeFactor` oranı.
  const firstFactor = await getSetting(tx, "league.firstDivisionIncomeFactor");
  await payLeagueShare(tx, season, unpaid, now, (id) =>
    divisions?.get(id) === "first" ? firstFactor : 1,
  );
}

/** Lig saat dilimindeki tarih (YYYY-MM-DD). */
export function dayIn(timezone: string, at: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}
