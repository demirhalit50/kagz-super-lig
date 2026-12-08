import { and, asc, eq, gte, inArray, isNotNull, lt, notInArray, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { Db } from "../db/client";
import {
  aiNews,
  auctionLots,
  auctions,
  awardCandidates,
  awardSeasons,
  awardVotes,
  bigMoments,
  budgetTransactions,
  clubs,
  clubSponsors,
  coaches,
  cupRounds,
  cupTies,
  developmentDays,
  developmentRuns,
  fixtures,
  news,
  playerHistory,
  players,
  pointDeductions,
  rivalryEntries,
  scouts,
  analysts,
  seasonDivisions,
  seasons,
} from "../db/schema";
import { goalOfWeekResults, goalOfWeekVotes } from "../db/schema-social";
import { settleBetting } from "../social/betting";
import { discardMatchFeed } from "../ai/feed";
import { unfinished } from "./fixture-status";
import { official } from "./competition";
import { shiftLoanSeasons } from "./player-loans";

/**
 * İptal edilen sezon numarasının yeniden kullanılması (GAME_DESIGN › Yeni sezonun numarası; Halit
 * kararı, 2026-12-04). Son sezonlar iptal edildiyse admin yeni sezonu iptal zincirinin içindeki bir
 * numarayla başlatabilir. Bu, son sezonu o numarayla yeniden başlatmak gibidir:
 *
 * - geri dönülen sezonların maçları (lig, kupa, play-off; maça bağlı kayıtlar yabancı anahtarla),
 *   kupa turları, lig dağılımı, derbi gerginliği, ödül ve haftanın golü kayıtları silinir;
 * - son sezonun gelişim, oyuncu geçmişi, büyük an, sponsor ve bütçe kayıtları yeni numaraya taşınır, aradaki
 *   sezonlarınki silinir (bütçe kayıtları ve para kalır);
 * - sözleşme bitişleri, emeklilik duyuruları ve "bu sezon yapıldı" işaretleri aradaki fark kadar
 *   geri kaydırılır;
 * - açık ya da bitmiş transfer dönemleri türüne göre tek döneme toplanır ve yeni numaraya geçer
 *   (açık dönem sürer); henüz açılmamış dönemler silinir, yeni takvimle yeniden kurulur.
 */

/**
 * Yeniden kullanılabilecek en küçük sezon numarası: en son sezondan geriye doğru, kaydı olan, iptal
 * edilmiş ve bitmemiş maçı kalmamış sezonların zincirinin başı. Son sezon iptal edilmediyse null.
 */
export async function reusableFrom(db: Db): Promise<number | null> {
  const rows = await db
    .select({ season: seasons.season, cancelledAt: seasons.cancelledAt })
    .from(seasons)
    .orderBy(asc(seasons.season));
  const [last] = await db
    .select({ season: sql<number | null>`max(${fixtures.season})` })
    .from(fixtures);
  const latest = last?.season ?? null;
  if (latest === null) return null;
  const open = new Set(
    (
      await db
        .selectDistinct({ season: fixtures.season })
        .from(fixtures)
        .where(and(unfinished(), official()))
    ).map((r) => r.season),
  );
  const cancelled = new Set(rows.filter((r) => r.cancelledAt !== null).map((r) => r.season));
  let from: number | null = null;
  for (let s = latest; s >= 1; s--) {
    if (!cancelled.has(s) || open.has(s)) break;
    from = s;
  }
  return from;
}

export interface SeasonReuse {
  /** Silinen (yeniden kullanılan) sezon numaraları, küçükten büyüğe. */
  reusedSeasons: number[];
  /** Yeni sezona geçen transfer dönemlerinin türleri ve durumları. */
  keptWindows: { kind: "summer" | "winter"; status: string }[];
}

/**
 * `target`..`latest` sezonlarını yeni sezon `target` için temizler (bkz. dosya başı). Çağıran,
 * aynı transaction'da sezon kilidini tutmalı ve `target`'ın `reusableFrom`dan küçük olmadığını
 * denetlemiş olmalı.
 */
export async function reuseSeasonNumber(
  tx: Db,
  target: number,
  latest: number,
  now: Date,
): Promise<SeasonReuse> {
  const delta = latest - target;
  const purged = gte(fixtures.season, target);
  const reusedSeasons = Array.from({ length: delta + 1 }, (_, i) => target + i);

  // Bitmiş maçların iddiaları önce sonuçlanır (sonuçlanan kalır); maçı silinen açık seçimler
  // silmeden sonra iade edilir (ligi yeniden başlattaki gibi).
  await settleBetting(tx, now);

  const oldIds = (await tx.select({ id: fixtures.id }).from(fixtures).where(purged)).map(
    (f) => f.id,
  );
  if (oldIds.length > 0) {
    await tx
      .delete(news)
      .where(
        and(inArray(news.fixtureId, oldIds), eq(news.source, "ai"), eq(news.kind, "matchReport")),
      );
    await tx.delete(aiNews).where(
      inArray(
        aiNews.key,
        oldIds.map((id) => `matchReport:${id}`),
      ),
    );
    await discardMatchFeed(tx, oldIds);
  }

  // --- Maçlar ve sezona bağlı kayıtlar ---
  await tx.delete(cupTies).where(gte(cupTies.season, target));
  await tx.delete(cupRounds).where(gte(cupRounds.season, target));
  await tx.delete(fixtures).where(purged);
  await tx.delete(seasonDivisions).where(gte(seasonDivisions.season, target));
  await tx.delete(rivalryEntries).where(gte(rivalryEntries.season, target));
  await tx.delete(awardVotes).where(gte(awardVotes.season, target));
  await tx.delete(awardCandidates).where(gte(awardCandidates.season, target));
  await tx.delete(awardSeasons).where(gte(awardSeasons.season, target));
  await tx.delete(goalOfWeekVotes).where(gte(goalOfWeekVotes.season, target));
  await tx.delete(goalOfWeekResults).where(gte(goalOfWeekResults.season, target));
  await tx.delete(pointDeductions).where(gte(pointDeductions.season, target));
  await tx.delete(seasons).where(gte(seasons.season, target));

  // --- Geçmiş: son sezonunki yeni numaraya taşınır, aradakiler silinir ---
  if (delta > 0) {
    const between = <T extends AnyPgColumn>(col: T): SQL => and(gte(col, target), lt(col, latest))!;
    await tx.delete(developmentRuns).where(between(developmentRuns.season));
    await tx
      .update(developmentRuns)
      .set({ season: target })
      .where(eq(developmentRuns.season, latest));
    await tx.delete(developmentDays).where(between(developmentDays.season));
    await tx
      .update(developmentDays)
      .set({ season: target })
      .where(eq(developmentDays.season, latest));
    await tx.delete(playerHistory).where(between(playerHistory.season));
    await tx.update(playerHistory).set({ season: target }).where(eq(playerHistory.season, latest));
    await tx.delete(bigMoments).where(between(bigMoments.season));
    await tx.update(bigMoments).set({ season: target }).where(eq(bigMoments.season, latest));
    // Sponsor: son sezonun teklifleri ve seçimi yeni numaraya geçer (peşin yeniden ödenmez).
    await tx.delete(clubSponsors).where(between(clubSponsors.season));
    await tx.update(clubSponsors).set({ season: target }).where(eq(clubSponsors.season, latest));
    // Para hareketleri silinmez; son sezonunkiler yeni numaraya geçer (lig ortak geliri yeniden
    // ödenmesin diye referansıyla).
    await tx
      .update(budgetTransactions)
      .set({
        season: target,
        reference: sql`case when ${budgetTransactions.reference} = ${`season:${latest}`} then ${`season:${target}`} else ${budgetTransactions.reference} end`,
      })
      .where(eq(budgetTransactions.season, latest));
  }

  const keptWindows = await mergeAuctions(tx, target);

  // --- İşaretler: aradaki fark kadar geri ---
  if (delta > 0) {
    const shift = (col: AnyPgColumn) => sql`${col} - ${delta}`;
    // Sürmekte olan sözleşmeler ve emeklilik duyuruları: kalan süre aynı kalır.
    for (const table of [players, coaches, scouts, analysts] as const) {
      await tx
        .update(table)
        .set({ contractUntilSeason: shift(table.contractUntilSeason) })
        .where(gte(table.contractUntilSeason, latest));
    }
    await tx
      .update(players)
      .set({ retiresAfterSeason: shift(players.retiresAfterSeason) })
      .where(gte(players.retiresAfterSeason, latest));
    // Süren kiralamalar yeni numaralı sezonun sonuna kadar sürer (GAME_DESIGN › Kiralık oyuncu).
    await shiftLoanSeasons(tx, target, latest);
    // "Bu sezon yapıldı" işaretleri: son sezonda yapılan yeni sezonda yapılmış sayılır, aradaki
    // sezonlarda yapılan önceki sezona düşer.
    const back = (col: AnyPgColumn) => sql`greatest(${col} - ${delta}, ${target - 1})`;
    await tx
      .update(players)
      .set({ youthIntakeSeason: back(players.youthIntakeSeason) })
      .where(gte(players.youthIntakeSeason, target));
    for (const col of ["crestChangedSeason", "mascotChangedSeason", "kitsChangedSeason"] as const) {
      await tx
        .update(clubs)
        .set({ [col]: back(clubs[col]) })
        .where(gte(clubs[col], target));
    }
    for (const col of ["youthSeededSeason", "youthIntakeSeason"] as const) {
      await tx
        .update(clubs)
        .set({ [col]: back(clubs[col]) })
        .where(gte(clubs[col], target));
    }
  }

  // Maçı silinen açık iddialar iade edilir.
  await settleBetting(tx, now);
  return { reusedSeasons, keptWindows };
}

/**
 * Geri dönülen sezonların transfer dönemleri: açılmamışlar silinir (yeni takvimle yeniden kurulur);
 * açık ya da bitmiş olanlar türüne göre tek döneme toplanır (açık olan, yoksa en son başlayan
 * kalır; ötekilerin satışları ona taşınır, kalan kayıtları silinir) ve yeni numaraya geçer.
 */
async function mergeAuctions(tx: Db, target: number): Promise<SeasonReuse["keptWindows"]> {
  await tx
    .delete(auctions)
    .where(and(gte(auctions.season, target), eq(auctions.status, "scheduled")));
  const rows = await tx
    .select({ id: auctions.id, kind: auctions.kind, status: auctions.status })
    .from(auctions)
    .where(gte(auctions.season, target))
    .orderBy(asc(auctions.startsAt));
  const kept: SeasonReuse["keptWindows"] = [];
  for (const kind of ["summer", "winter"] as const) {
    const same = rows.filter((r) => r.kind === kind);
    if (same.length === 0) continue;
    const survivor = same.find((r) => r.status === "open") ?? same[same.length - 1]!;
    const others = same.filter((r) => r.id !== survivor.id).map((r) => r.id);
    // Satışlar (müze rekoru, yılın çöpü) korunur; aynı oyuncu iki kez varsa yalnızca biri kalır.
    for (const other of others) {
      await tx
        .update(auctionLots)
        .set({ auctionId: survivor.id })
        .where(
          and(
            eq(auctionLots.auctionId, other),
            eq(auctionLots.status, "sold"),
            isNotNull(auctionLots.winnerClubId),
            notInArray(
              auctionLots.playerId,
              tx
                .select({ id: auctionLots.playerId })
                .from(auctionLots)
                .where(eq(auctionLots.auctionId, survivor.id)),
            ),
          ),
        );
      await tx.delete(auctions).where(eq(auctions.id, other));
    }
    await tx.update(auctions).set({ season: target }).where(eq(auctions.id, survivor.id));
    kept.push({ kind, status: survivor.status });
  }
  return kept;
}
