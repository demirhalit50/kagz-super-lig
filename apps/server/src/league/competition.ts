import { eq } from "drizzle-orm";
import { fixtures } from "../db/schema";

/**
 * Yalnızca lig maçları (kupa maçları hariç). Lig hesapları buna bakar: puan tablosu, haftalık
 * gelişim, maç başına maaş ve bilet, PAF maçı, basın toplantısı, haftanın manşeti, şampiyonluk.
 * Maçla ilgili ortak işler (kilit, oynatma, sakatlık / ceza, kondisyon, derbi gerginliği, spiker
 * anlatımı) yarışmadan bağımsızdır.
 */
export const leagueOnly = () => eq(fixtures.competition, "league");
