import type { Auction } from "@kagz/shared";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { auctionLots, auctions, leagueInterim } from "../db/schema";
import { getSetting } from "../settings/service";
import { waveRules, wavesView, type WaveRules } from "./auction-waves";

/**
 * Sıfırlamadan sonraki ara dönem (Halit kararı, 2026-12-04; GAME_DESIGN › Ligi sıfırla ›
 * Sıfırlamadan sonra ara dönem). Admin 1. sezonu başlatana kadar:
 *
 * - kimlik, arma ve maskot sınırsız değişir (`seasonState` › `paused`, ligi iptal etmedeki gibi);
 * - 1. sezonun yaz transfer dönemi açıktır: olağan kurallarla (havuz, dalgalar, avcı havuzu)
 *   açılır ama planlanan bitişinde kapanmaz. Sezon başlatılınca planlanan bitişi geçmişse hemen
 *   kapanır, geçmemişse olağan dönem gibi bitişine kadar sürer (Halit kararı, 2026-12-12).
 */

type AuctionRow = typeof auctions.$inferSelect;

/** Lig sıfırlanmış ve 1. sezon henüz başlatılmamış mı? */
export async function inInterim(db: Db): Promise<boolean> {
  const [row] = await db.select({ id: leagueInterim.id }).from(leagueInterim).limit(1);
  return row !== undefined;
}

/**
 * Ara dönemi başlatır (sıfırlamanın transaction'ında, transfer dönemleri silindikten sonra). 1.
 * sezonun yaz dönemi şimdiden başlayacak şekilde takvime yazılır; maç günü işi en geç bir dakika
 * içinde açar (havuz, dalgalar). `auction.enabled` kapalıysa dönem kurulmaz, ara dönem yine başlar.
 * Dönen: dönem kuruldu mu.
 */
export async function beginInterim(tx: Db, now: Date): Promise<boolean> {
  await tx
    .insert(leagueInterim)
    .values({ id: 1, since: now })
    .onConflictDoUpdate({ target: leagueInterim.id, set: { since: now } });
  if (!(await getSetting(tx, "auction.enabled"))) return false;
  const { windowMs } = await waveRules(tx);
  await tx.insert(auctions).values({
    season: 1,
    kind: "summer",
    startsAt: now,
    endsAt: new Date(now.getTime() + windowMs),
  });
  return true;
}

/**
 * 1. sezon başlatılırken ara dönemi bitirir (`startSeason`'ın transaction'ında). Ara dönemin açık
 * transfer dönemi planlanan bitişine gelmediyse dokunulmaz: ara dönem bitince olağan dönem gibi
 * dalgalarıyla sürer ve bitişinde kapanır (Halit kararı, 2026-12-12: dönemi açıp hemen sezonu
 * başlatan admin havuzu boşa harcamasın). Planlanan bitişi geçmişse şimdi kapanır: sürmekte olan
 * oyuncu ve avcı açık artırmalarının bitişi şimdiye çekilir (maç günü işi en geç bir dakika içinde sonuçlandırır, en yüksek teklif kazanır);
 * dalgası henüz açılmamış oyuncular teklif almadan biter (ligin ürettiği oyuncu silinir, kulübün
 * koyduğu oyuncu kulübünde kalır; dönem kapanırken olağan kural). Dönem henüz açılmadıysa
 * (sıfırlamadan hemen sonra) silinir ve sezon takvimi yaz dönemini olağan kurar.
 *
 * Dönen: 1. sezonun yaz dönemi ara dönemden geldi mi (öyleyse sezon takvimi yeniden kurmaz).
 */
export async function endInterim(tx: Db, now: Date): Promise<boolean> {
  const ended = await tx.delete(leagueInterim).returning({ id: leagueInterim.id });
  if (ended.length === 0) return false;
  // Admin ara dönemde ek dönem açtıysa 1. sezonun birden çok yaz dönemi olabilir.
  const windows = await tx
    .select()
    .from(auctions)
    .where(and(eq(auctions.season, 1), eq(auctions.kind, "summer")));
  for (const window of windows) {
    if (window.status === "scheduled") await tx.delete(auctions).where(eq(auctions.id, window.id));
    if (window.status === "open" && window.endsAt <= now) await closeNow(tx, window, now);
  }
  return windows.some((w) => w.status !== "scheduled");
}

/** Ara dönemin açık dönemini şimdi bitirir: oyuncuların bitişi şimdiye çekilir. */
async function closeNow(tx: Db, window: AuctionRow, now: Date): Promise<void> {
  const at = now.toISOString();
  await tx
    .update(auctions)
    .set({ endsAt: sql`least(${auctions.endsAt}, ${at}::timestamptz)` })
    .where(eq(auctions.id, window.id));
  await tx
    .update(auctionLots)
    .set({
      opensAt: sql`least(${auctionLots.opensAt}, ${at}::timestamptz)`,
      endsAt: sql`least(${auctionLots.endsAt}, ${at}::timestamptz)`,
    })
    .where(and(eq(auctionLots.auctionId, window.id), eq(auctionLots.status, "open")));
}

/**
 * Yanıttaki transfer dönemi (shared `AuctionSchema`). Ara dönemin açık dönemi planlanan bitişinde
 * kapanmaz: `untilSeasonStart` ile işaretlenir (arayüz geri sayım yerine "1. sezon başlayınca
 * kapanır" yazar). Erken kapatılan dönem açık dalgaları bitince kapanır, işaretlenmez.
 */
export function toAuction(
  row: AuctionRow,
  ctx: { interim: boolean; rules: WaveRules; now: Date },
): Auction {
  const status = row.status === "cancelled" ? "closed" : row.status;
  const untilSeasonStart = ctx.interim && status !== "closed" && !row.closedEarlyAt;
  return {
    id: row.id,
    season: row.season,
    kind: row.kind,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    status,
    ...(untilSeasonStart ? { untilSeasonStart: true as const } : {}),
    waves: wavesView(row, ctx.rules, ctx.now),
    ...(row.closedEarlyAt ? { closedEarlyAt: row.closedEarlyAt.toISOString() } : {}),
  };
}

/** `toAuction`, ara dönem ve dalga kurallarını kendisi okur. */
export async function viewAuction(db: Db, row: AuctionRow, now: Date): Promise<Auction> {
  return toAuction(row, { interim: await inInterim(db), rules: await waveRules(db), now });
}
