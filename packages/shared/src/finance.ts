import { z } from "zod";
import { MoneySchema } from "./auction";
import { IdSchema, IsoDateTimeSchema } from "./common";
import { PositionSchema } from "./player";

/**
 * Kulüp bütçesi ve finansı (GAME_DESIGN > Ekonomi). Tutarlar tam sayı euro (Halit kararı: €).
 *
 * Görünürlük (Halit kararı): herkes her kulübün **bütçesini ve maaş / tavan** durumunu görür
 * (`ClubFinanceSummary`); gelir-gider ayrıntısı, oyuncu maaşları ve bütçe hareketleri yalnızca
 * kulübün sahibine açıktır (`ClubFinanceDetail`). Açık artırmadaki bloke tutar özette yoktur:
 * kimin ne kadarla önde olduğunu ele verirdi.
 */

export const INCOME_KINDS = ["leagueShare", "tickets", "performance", "transferSale"] as const;
export const EXPENSE_KINDS = [
  "playerWages",
  "coachWages",
  "facilityUpkeep",
  "investment",
  "transferPurchase",
  "releaseCompensation",
] as const;
export const FinanceKindSchema = z.enum([...INCOME_KINDS, ...EXPENSE_KINDS, "opening"]);
export type FinanceKind = z.infer<typeof FinanceKindSchema>;

export const FINANCE_KIND_LABELS: Record<FinanceKind, string> = {
  opening: "Açılış bakiyesi",
  leagueShare: "Lig ortak geliri",
  tickets: "Bilet geliri",
  performance: "Performans primi",
  transferSale: "Oyuncu satışı",
  playerWages: "Oyuncu maaşları",
  coachWages: "Hoca maaşları",
  facilityUpkeep: "Tesis bakımı",
  investment: "Yatırımlar",
  transferPurchase: "Transfer",
  releaseCompensation: "Serbest bırakma tazminatı",
};

/** Herkese açık özet. */
export const ClubFinanceSummarySchema = z
  .object({
    clubId: IdSchema,
    budget: MoneySchema,
    /** Kadronun sezonluk maaş toplamı. */
    wageTotal: MoneySchema,
    /** Maaş tavanı: lig ortak gelirinin bir katı (`settings`). */
    wageCap: MoneySchema,
  })
  .strict();
export type ClubFinanceSummary = z.infer<typeof ClubFinanceSummarySchema>;

/** Bütçe hareketi. `amount` işaretli: gelir +, gider −. */
export const FinanceTransactionSchema = z
  .object({
    id: IdSchema,
    at: IsoDateTimeSchema,
    kind: FinanceKindSchema,
    amount: z.number().int(),
    description: z.string(),
  })
  .strict();
export type FinanceTransaction = z.infer<typeof FinanceTransactionSchema>;

export const PlayerWageSchema = z
  .object({
    playerId: IdSchema,
    name: z.string(),
    position: PositionSchema,
    salary: MoneySchema,
    /** Bu sezon dahil kalan sözleşme sezonu. */
    contractSeasonsLeft: z.number().int().min(0).max(5),
  })
  .strict();
export type PlayerWage = z.infer<typeof PlayerWageSchema>;

/** Yalnızca kulübün sahibine: bu sezonun gelir-gideri, maaşlar ve hareketler. */
export const ClubFinanceDetailSchema = z
  .object({
    summary: ClubFinanceSummarySchema,
    season: z.number().int().min(1),
    /** Açık artırmada önde olunan tekliflerin toplamı. */
    blocked: MoneySchema,
    available: MoneySchema,
    /** Bu sezon kalem kalem gelir (pozitif tutarlar). */
    income: z.array(z.object({ kind: z.enum(INCOME_KINDS), amount: MoneySchema }).strict()),
    /** Bu sezon kalem kalem gider (pozitif tutarlar). */
    expenses: z.array(z.object({ kind: z.enum(EXPENSE_KINDS), amount: MoneySchema }).strict()),
    wages: z.array(PlayerWageSchema),
    /** Bütçe hareketleri, yeniden eskiye. */
    transactions: z.array(FinanceTransactionSchema),
  })
  .strict();
export type ClubFinanceDetail = z.infer<typeof ClubFinanceDetailSchema>;
