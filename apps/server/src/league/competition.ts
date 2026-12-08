import type { Competition } from "@kagz/shared";
import { eq, gt, notInArray } from "drizzle-orm";
import { fixtures } from "../db/schema";

/**
 * Yalnızca lig maçları (kupa maçları hariç). Lig hesapları buna bakar: puan tablosu, haftalık
 * gelişim, maç başına maaş ve bilet, PAF maçı, basın toplantısı, haftanın manşeti, şampiyonluk.
 * Maçla ilgili ortak işler (kilit, oynatma, sakatlık / ceza, kondisyon, derbi gerginliği, spiker
 * anlatımı) yarışmadan bağımsızdır.
 */
export const leagueOnly = () => eq(fixtures.competition, "league");

/**
 * Gösteri maçları: dostluk maçı (GAME_DESIGN › Dostluk maçı) ve Salı Turnuvası maçı (GAME_DESIGN ›
 * Salı Turnuvası). Oynanır ve izlenir ama oyunculara, kulübe ve lige hiçbir etkisi olmaz.
 */
export const EXHIBITION_COMPETITIONS = [
  "friendly",
  "tournament",
] as const satisfies readonly Competition[];

export const isExhibition = (competition: Competition): boolean =>
  (EXHIBITION_COMPETITIONS as readonly Competition[]).includes(competition);

/**
 * Resmi maçlar (gösteri maçları hariç). Dostluk ve Salı Turnuvası maçı hiçbir hesaba girmez:
 * iddia, müze, haftanın golü, haber akışı, analist, alışma, sıradaki maç, sezon sonu denetimleri.
 */
export const official = () => notInArray(fixtures.competition, [...EXHIBITION_COMPETITIONS]);

/**
 * Sezon öncesi (henüz hiç sezon başlamamışken, ör. lig sıfırlandıktan sonra) kabul edilen dostluk
 * maçlarının sezon numarası. GAME_DESIGN › Dostluk maçı: "her zaman (sezon içinde ve dışında)".
 */
export const PRE_SEASON = 0;

/**
 * Gerçek sezonların maçları (sezon öncesi dostluklar hariç). "Son sezon" okuyan her sorgu
 * (`max(fixtures.season)`) buna bakar; yoksa 0. sezon başlamış gibi görünür.
 */
export const realSeason = () => gt(fixtures.season, PRE_SEASON);
