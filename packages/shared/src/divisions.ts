import { z } from "zod";
import { IdSchema } from "./common";

/**
 * İki lig ve düşme-çıkma (GAME_DESIGN › Lig yapısı, Halit kararı 2026-12-01).
 *
 * Varsayılan tek lig. İkinci lig isteğe bağlıdır: admin yeni sezonu başlatırken kulüpleri
 * Süper Lig ve 1. Lig'e dağıtırsa o sezon iki lig oynanır. Lig büyüklüğü sabit değildir; her lig
 * kendisine atanan kulüplerle oynar. Sezon sonunda Süper Lig'in son `directSpots` takımı düşer,
 * 1. Lig'in ilk `directSpots` takımı çıkar; `playoff` açıksa Süper Lig'in sondan bir üstü ile
 * 1. Lig'in bir altı tek maçlık play-off oynar (tarafsız saha, gerekirse uzatma ve penaltı).
 */

export const DIVISIONS = ["super", "first"] as const;
export const DivisionSchema = z.enum(DIVISIONS);
export type Division = z.infer<typeof DivisionSchema>;

export const DIVISION_LABELS: Record<Division, string> = { super: "Süper Lig", first: "1. Lig" };

export const DivisionRulesSchema = z
  .object({
    /** Doğrudan düşen / çıkan takım sayısı (`league.relegationSpots`). */
    directSpots: z.number().int().min(0),
    /** Play-off maçı oynanır mı (`league.playoff`). */
    playoff: z.boolean(),
    /** 1. Lig'de maç, yayın ve sıralama gelirinin Süper Lig'e oranı (`league.firstDivisionIncomeFactor`). */
    firstIncomeFactor: z.number().min(0).max(1),
  })
  .strict();
export type DivisionRules = z.infer<typeof DivisionRulesSchema>;

export const LeaguePlayoffSchema = z
  .object({
    /** Play-off maçı; sezon bitmeden ya da henüz planlanmadıysa null. */
    fixtureId: IdSchema.nullable(),
    superClubId: IdSchema,
    firstClubId: IdSchema,
    /** Oynanınca kazanan (Süper Lig'de kalan ya da çıkan). */
    winnerClubId: IdSchema.nullable(),
  })
  .strict();
export type LeaguePlayoff = z.infer<typeof LeaguePlayoffSchema>;

/** Bir sezonun lig yapısı. `divisions` tek elemanlıysa tek lig oynanıyordur. */
export const LeagueStructureSchema = z
  .object({
    season: z.number().int().min(1),
    divisions: z
      .array(z.object({ division: DivisionSchema, clubIds: z.array(IdSchema) }).strict())
      .min(1)
      .max(2),
    rules: DivisionRulesSchema,
    /** Yalnızca iki lig varken ve lig maçları bitince. */
    playoff: LeaguePlayoffSchema.nullable(),
    /**
     * Ara dönem (GAME_DESIGN › Ligi iptal et): admin bu sezonu iptal etti, yeni sezon başlamadı.
     * Maç ve transfer dönemi yok; kulüp kimliği, arma ve maskot sınırsız değişir. Yalnızca güncel
     * sezonda ve ara dönemde `true`; alan yoksa lig olağan.
     */
    paused: z.literal(true).optional(),
  })
  .strict();
export type LeagueStructure = z.infer<typeof LeagueStructureSchema>;

/** Kulüp → lig. Yeni sezon isteğinde ve sezon planında kullanılır. */
export const DivisionMapSchema = z.record(IdSchema, DivisionSchema);
export type DivisionMap = z.infer<typeof DivisionMapSchema>;

/**
 * Admin yeni sezon formunun önerisi: önceki sezon iki ligse düşme-çıkma (ve play-off) sonucu,
 * tek ligse puan tablosunun üst yarısı Süper Lig'e. Lige yeni giren kulüpler 1. Lig'e.
 */
export const SeasonPlanSchema = z
  .object({
    season: z.number().int().min(1),
    suggested: DivisionMapSchema,
    basis: z.enum(["moves", "standings"]),
    /**
     * Yeniden kullanılabilecek en küçük sezon numarası (GAME_DESIGN › Yeni sezonun numarası): son
     * sezonlar iptal edildiyse iptal zincirinin başı; yoksa null. Form `reusableFrom`..`season`
     * arasını sunar.
     */
    reusableFrom: z.number().int().min(1).nullable(),
    /** Ligdeki (aktif) kulüp sayısı ve toplam sınır (`league.maxClubs`): bot sayısının üst sınırı. */
    clubCount: z.number().int().min(0),
    maxClubs: z.number().int().min(1),
  })
  .strict();
export type SeasonPlan = z.infer<typeof SeasonPlanSchema>;

export type DivisionZone = "promotion" | "playoff" | "relegation";
export const DIVISION_ZONE_LABELS: Record<DivisionZone, string> = {
  promotion: "Süper Lig'e çıkar",
  playoff: "Play-off",
  relegation: "1. Lig'e düşer",
};

/** Lig büyüklüklerine göre uygulanabilir düşme/play-off sayıları (küçük liglerde kısılır). */
export function effectiveDivisionRules(
  rules: Pick<DivisionRules, "directSpots" | "playoff">,
  superSize: number,
  firstSize: number,
): { direct: number; playoff: boolean } {
  const smaller = Math.min(superSize, firstSize);
  const direct = Math.max(0, Math.min(rules.directSpots, Math.floor(smaller / 2)));
  const playoff = rules.playoff && smaller - direct >= 2;
  return { direct, playoff };
}

/** Puan tablosundaki sıranın bölgesi (yalnızca iki lig varken anlamlı). */
export function divisionZone(
  division: Division,
  position: number,
  sizes: { super: number; first: number },
  rules: Pick<DivisionRules, "directSpots" | "playoff">,
): DivisionZone | null {
  const { direct, playoff } = effectiveDivisionRules(rules, sizes.super, sizes.first);
  if (division === "super") {
    if (position > sizes.super - direct) return "relegation";
    if (playoff && position === sizes.super - direct) return "playoff";
    return null;
  }
  if (position <= direct) return "promotion";
  if (playoff && position === direct + 1) return "playoff";
  return null;
}

/** Sezon sonu hareketleri: sıralı (1. → son) kulüp listelerinden. */
export function divisionMoves(
  superOrder: readonly string[],
  firstOrder: readonly string[],
  rules: Pick<DivisionRules, "directSpots" | "playoff">,
): {
  relegated: string[];
  promoted: string[];
  playoff: { superClubId: string; firstClubId: string } | null;
} {
  const { direct, playoff } = effectiveDivisionRules(rules, superOrder.length, firstOrder.length);
  const relegated = direct > 0 ? superOrder.slice(-direct) : [];
  const promoted = firstOrder.slice(0, direct);
  const superP = superOrder[superOrder.length - direct - 1];
  const firstP = firstOrder[direct];
  return {
    relegated,
    promoted,
    playoff: playoff && superP && firstP ? { superClubId: superP, firstClubId: firstP } : null,
  };
}

/**
 * Gelecek sezonun ligleri. Play-off oynanmadıysa (`playoffWinnerId` null) Süper Lig takımı
 * yerinde kalır.
 */
export function nextSeasonDivisions(
  superOrder: readonly string[],
  firstOrder: readonly string[],
  rules: Pick<DivisionRules, "directSpots" | "playoff">,
  playoffWinnerId: string | null,
): DivisionMap {
  const m = divisionMoves(superOrder, firstOrder, rules);
  const out: DivisionMap = {};
  for (const id of superOrder) out[id] = "super";
  for (const id of firstOrder) out[id] = "first";
  for (const id of m.relegated) out[id] = "first";
  for (const id of m.promoted) out[id] = "super";
  if (m.playoff && playoffWinnerId === m.playoff.firstClubId) {
    out[m.playoff.firstClubId] = "super";
    out[m.playoff.superClubId] = "first";
  }
  return out;
}

/**
 * Yeni sezon dağılımı geçerli mi: her kulüp bir ligde, her ligde en az 2 kulüp, bilinmeyen
 * kulüp yok. Geçerliyse null.
 */
export function divisionMapProblem(map: DivisionMap, clubIds: readonly string[]): string | null {
  const ids = new Set(clubIds);
  for (const id of Object.keys(map)) if (!ids.has(id)) return "Bilinmeyen kulüp var.";
  for (const id of clubIds) if (!map[id]) return "Her kulübün bir ligi olmalı.";
  for (const d of DIVISIONS) {
    if (clubIds.filter((id) => map[id] === d).length < 2) {
      return `${DIVISION_LABELS[d]}'de en az 2 kulüp olmalı.`;
    }
  }
  return null;
}
