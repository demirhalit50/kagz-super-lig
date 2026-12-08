import { z } from "zod";
import { IdSchema } from "./common";
import { FixtureStatusSchema, ScoreSchema } from "./match";

/**
 * Lig kupası (GAME_DESIGN › Lig kupası). Ligle paralel, tek maçlık eleme.
 *
 * Kural (Halit kararı, 2026-12-01; sayılar sunucuda `settings` › `cup.*`):
 * - Takım sayısından bağımsızdır (`cupBracket`). Ligdeki tüm takımlar 1. turda oynar; takım
 *   sayısı tekse ligde en altta olan bay geçer. 1. turdan çıkanlar bir sonraki 2'nin kuvvetine
 *   (2, 4, 8, 16, 32) en iyi kaybedenlerle ("şanslı kaybeden") tamamlanır. Örnek: 12 takımda
 *   6 galip + 2 şanslı kaybeden çeyrek finale; 20 takımda 10 + 6 son 16'ya.
 * - Şanslı kaybeden sırası: penaltılarla elenen önce, sonra az farkla kaybeden, sonra çok gol
 *   atan, sonra ligde daha altta olan.
 * - Kura her tur için doğrulanabilir seed'le çekilir. Ligde daha altta olan takım iç sahada
 *   oynar; final tarafsız sahada (ev sahibi avantajı yok).
 * - Ayrı gün: turlar sezona eşit aralıkla yayılır (`cupSchedule`), ligin o haftasından sonraki
 *   Perşembe 21:00. 22 haftalık sezonda 4 tur: 4., 9., 13., 18. haftadan sonra.
 * - Beraberlikte 2×15 dakika uzatma, yine eşitse penaltı atışları.
 * - Kupa ateşi: ligde en az 4 sıra aşağıdaki takıma o maçta tüm özelliklere +0,5.
 * - Ödül: tur geçene 0,5 mn, finalde kaybedene 1 mn, şampiyona 2 mn.
 */

export const CUP_ROUNDS = [
  "firstRound",
  "roundOf32",
  "roundOf16",
  "quarterFinal",
  "semiFinal",
  "final",
] as const;
export const CupRoundKeySchema = z.enum(CUP_ROUNDS);
export type CupRoundKey = z.infer<typeof CupRoundKeySchema>;
export const CUP_ROUND_LABELS: Record<CupRoundKey, string> = {
  firstRound: "1. tur",
  roundOf32: "Son 32",
  roundOf16: "Son 16",
  quarterFinal: "Çeyrek final",
  semiFinal: "Yarı final",
  final: "Final",
};

export const CUP_DECIDED_BY = ["regular", "extraTime", "penalties"] as const;
export const CupDecidedBySchema = z.enum(CUP_DECIDED_BY);
export type CupDecidedBy = z.infer<typeof CupDecidedBySchema>;

export const CupTieSchema = z
  .object({
    id: IdSchema,
    round: CupRoundKeySchema,
    /** Maç ekranı için (`/matches/:fixtureId`). */
    fixtureId: IdSchema,
    homeClubId: IdSchema,
    awayClubId: IdSchema,
    /** Tarafsız saha (final): ev sahibi avantajı yok. */
    neutral: z.boolean(),
    scheduledAt: z.string(),
    status: FixtureStatusSchema,
    /** Uzatma oynandıysa uzatma sonrası skor. */
    score: ScoreSchema.nullable(),
    decidedBy: CupDecidedBySchema.nullable(),
    penalties: ScoreSchema.nullable(),
    winnerClubId: IdSchema.nullable(),
    /**
     * Kupa ateşi alan takım (ligde en az `underdogGap` sıra aşağıda olan); yoksa null. Maç
     * kilitlenirken o anki lig sırasına göre kesinleşir; kilitlenmemiş maçta (`scheduled`) şu anki
     * sıraya göre alacak olan takımdır ve sıra değiştikçe değişebilir. İki takımdan biri ligde
     * henüz maç oynamadıysa null.
     */
    underdogClubId: IdSchema.nullable(),
  })
  .strict();
export type CupTie = z.infer<typeof CupTieSchema>;

export const CupRoundSchema = z
  .object({
    round: CupRoundKeySchema,
    /** Bu tur, ligin bu haftasından sonraki Perşembe oynanır. */
    afterLeagueRound: z.number().int().min(1),
    scheduledAt: z.string(),
    /** Kura çekildi mi (önceki tur bitince çekilir). */
    drawn: z.boolean(),
    ties: z.array(CupTieSchema),
    /** Yalnızca 1. tur: bir üst tura çıkan en iyi kaybedenler. */
    luckyLoserClubIds: z.array(IdSchema),
    /** Yalnızca 1. tur ve tek sayıda takımda: maç oynamadan geçen (ligde en altta olan). */
    byeClubIds: z.array(IdSchema),
  })
  .strict();
export type CupRound = z.infer<typeof CupRoundSchema>;

export const CupRulesSchema = z
  .object({
    underdogGap: z.number().int().min(1),
    underdogBonus: z.number().min(0).max(5),
    extraTimeMinutes: z.number().int().min(0),
    prizes: z
      .object({
        roundWin: z.number().min(0),
        runnerUp: z.number().min(0),
        winner: z.number().min(0),
      })
      .strict(),
  })
  .strict();
export type CupRules = z.infer<typeof CupRulesSchema>;

export const CupSchema = z
  .object({
    season: z.number().int().min(1),
    /** Takım sayısına göre 1 ile 6 tur (`cupBracket`). */
    rounds: z.array(CupRoundSchema).min(1).max(CUP_ROUNDS.length),
    championClubId: IdSchema.nullable(),
    rules: CupRulesSchema,
  })
  .strict();
export type Cup = z.infer<typeof CupSchema>;

export const CupQuerySchema = z
  .object({ season: z.coerce.number().int().min(1).optional() })
  .strict();

/** Turdaki takım sayısına göre tur adı (2 → final, 4 → yarı final …). */
const ROUND_BY_SIZE: Record<number, CupRoundKey> = {
  2: "final",
  4: "semiFinal",
  8: "quarterFinal",
  16: "roundOf16",
  32: "roundOf32",
};

export type CupBracket = {
  teams: number;
  /** 1. turda maç oynamadan geçen takım sayısı (0 ya da 1). */
  byes: number;
  firstRoundTies: number;
  /** 1. turdan sonra en iyi kaybedenlerden çıkan takım sayısı. */
  luckyLosers: number;
  /** 1. turdan sonraki turun takım sayısı (2'nin kuvveti); 1. tur finalse 1. */
  nextRoundSize: number;
  /** Turların sırası; ilki her zaman `firstRound` (2–3 takımda tek tur: final gibi oynanır). */
  rounds: CupRoundKey[];
};

/**
 * Kupa tablosunun şekli, yalnızca takım sayısından (sunucu ve web aynı hesabı kullanır).
 * 1. turda herkes oynar; tekse biri bay geçer. Çıkan takımlar en yakın büyük 2'nin kuvvetine
 * şanslı kaybedenlerle tamamlanır. En fazla 64 takım.
 */
export function cupBracket(teams: number): CupBracket {
  if (!Number.isInteger(teams) || teams < 2 || teams > 64) {
    throw new RangeError(`Kupa için takım sayısı 2–64 olmalı: ${teams}`);
  }
  const byes = teams % 2;
  const firstRoundTies = Math.floor(teams / 2);
  const advancing = firstRoundTies + byes;
  let size = 1;
  while (size < advancing) size *= 2;
  const luckyLosers = Math.min(firstRoundTies, size - advancing);
  const rounds: CupRoundKey[] = ["firstRound"];
  for (let n = size; n >= 2; n /= 2) rounds.push(ROUND_BY_SIZE[n]!);
  return { teams, byes, firstRoundTies, luckyLosers, nextRoundSize: size, rounds };
}

/**
 * Kupa turlarının hangi lig haftasından sonra oynanacağı: sezona eşit aralıkla yayılır
 * (k. tur ≈ haftalar × k / (tur + 1)), aynı haftaya iki tur düşmez.
 */
export function cupSchedule(leagueRounds: number, cupRounds: number): number[] {
  const out: number[] = [];
  for (let k = 1; k <= cupRounds; k++) {
    const r = Math.max(1, Math.round((leagueRounds * k) / (cupRounds + 1)));
    out.push(Math.max(r, (out.at(-1) ?? 0) + 1));
  }
  return out;
}
