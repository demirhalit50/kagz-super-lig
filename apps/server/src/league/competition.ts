import { eq, gt, ne } from "drizzle-orm";
import { fixtures } from "../db/schema";

/**
 * Yalnızca lig maçları (kupa maçları hariç). Lig hesapları buna bakar: puan tablosu, haftalık
 * gelişim, maç başına maaş ve bilet, PAF maçı, basın toplantısı, haftanın manşeti, şampiyonluk.
 * Maçla ilgili ortak işler (kilit, oynatma, sakatlık / ceza, kondisyon, derbi gerginliği, spiker
 * anlatımı) yarışmadan bağımsızdır.
 */
export const leagueOnly = () => eq(fixtures.competition, "league");

/**
 * Resmi maçlar (dostluk maçı hariç; GAME_DESIGN › Dostluk maçı). Dostluk maçı hiçbir hesaba girmez:
 * iddia, müze, haftanın golü, haber akışı, analist, alışma, sıradaki maç, sezon sonu denetimleri.
 */
export const official = () => ne(fixtures.competition, "friendly");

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
