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

export const INCOME_KINDS = [
  "leagueShare",
  "tickets",
  "performance",
  "sponsor",
  "transferSale",
] as const;
export const EXPENSE_KINDS = [
  "playerWages",
  "coachWages",
  "facilityUpkeep",
  "investment",
  "transferPurchase",
  "releaseCompensation",
] as const;
/**
 * `sponsor` (gelir): sponsorun peşin tutarı ve sezon sonu primi (bkz. sponsor.ts). `loan` çekilen
 * kredi, `loanRepayment` kredi ödemesi (bkz. loan.ts); ikisi gelir-gider dökümüne girmez, yalnızca
 * hareketlerde görünür (açılış bakiyesi gibi). `adminAdjustment`: adminin gerekçeyle bütçeye
 * eklediği ya da düştüğü tutar (`adminAdjustClubBudget`); o da yalnızca hareketlerde görünür.
 */
export const FinanceKindSchema = z.enum([
  ...INCOME_KINDS,
  ...EXPENSE_KINDS,
  "opening",
  "loan",
  "loanRepayment",
  "fine",
  "adminAdjustment",
]);
export type FinanceKind = z.infer<typeof FinanceKindSchema>;

export const FINANCE_KIND_LABELS: Record<FinanceKind, string> = {
  opening: "Açılış bakiyesi",
  leagueShare: "Lig ortak geliri",
  tickets: "Bilet geliri",
  performance: "Performans primi",
  sponsor: "Sponsor geliri",
  transferSale: "Oyuncu satışı",
  playerWages: "Oyuncu maaşları",
  coachWages: "Hoca maaşları",
  facilityUpkeep: "Tesis bakımı",
  investment: "Yatırımlar",
  transferPurchase: "Transfer",
  releaseCompensation: "Serbest bırakma tazminatı",
  loan: "Kredi",
  loanRepayment: "Kredi ödemesi",
  fine: "Şike cezası",
  adminAdjustment: "Admin düzeltmesi",
};

/** Eksi olabilen tutar (€). */
export const SignedMoneySchema = z.number().int();

/** Herkese açık özet. */
export const ClubFinanceSummarySchema = z
  .object({
    clubId: IdSchema,
    /**
     * Bütçe; eksi olabilir: maaş, bakım ve ceza bütçeden fazlaysa sıfırın altına iner (GAME_DESIGN ›
     * Ekonomi). Gelen para önce eksiyi kapatır. Harcanabilir tutar ayrıntıdaki `available`'dır.
     */
    budget: SignedMoneySchema,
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
    /**
     * Sözleşme yenileme teklifi: yalnızca sözleşmenin son sezonunda (sezonun son maçı bitene
     * kadar) dolu. `salary` oyuncunun güncel MY ve yaşına göre yeni sezonluk maaşı, `seasons` bu
     * sezondan sonra eklenecek sezon sayısı. Yenilenemiyorsa null ya da alan yok.
     */
    renewal: z
      .object({ salary: MoneySchema, seasons: z.number().int().min(1).max(3) })
      .strict()
      .nullable()
      .optional(),
    /** Serbest bırakılırsa ödenecek tazminat (kalan sözleşmenin yarısı). */
    releaseCost: MoneySchema.optional(),
    /** Oyuncu transfer havuzuna konmuş (satılırsa gider; `listPlayer`). */
    listed: z.boolean().optional(),
    /**
     * Lige direkt satış fiyatı (`sellPlayer`): taban fiyatın `economy.quickSaleRate`'i (%75).
     * Yalnızca A takım oyuncusunda ve havuza konmamışsa dolu.
     */
    quickSalePrice: MoneySchema.optional(),
    /**
     * Dolgu genç ve 21 yaşını geçmedi (GAME_DESIGN › PAF takım ve altyapı › Dolgu genç): lige
     * satılamaz (`quickSalePrice` gelmez) ve serbest bırakılınca havuza düşmez, ligden ayrılır.
     * Yoksa kilit yok.
     */
    youthFiller: z.literal(true).optional(),
    /** Avcının haftalık önerisinden alınan genç, 21 yaşını geçmedi: dolgu gençle aynı kilit. */
    youthWeekly: z.literal(true).optional(),
    /**
     * Kiralık oynuyor (maaşını bu kulüp öder): yenilenemez, bırakılamaz, satılamaz, havuza
     * konamaz. `renewal`, `releaseCost` ve `quickSalePrice` gelmez. Yoksa kiralık değil.
     */
    onLoan: z.literal(true).optional(),
  })
  .strict();
export type PlayerWage = z.infer<typeof PlayerWageSchema>;

/**
 * Sözleşme yenileme (Hamıbıra kararı, 2026-12-02). Menajer, sözleşmesinin son sezonundaki
 * oyuncuyu sezonun son maçı bitene kadar tek tuşla yeniler: maaş güncel MY ve yaşa göre yeniden
 * hesaplanır ve hemen geçerli olur; süre yaşa göre 1–3 sezon uzar. Maaş tavanı aşılıyorsa
 * yenilenemez. Yenilenmeyen oyuncu sezon sonunda serbest kalır ve yaz havuzuna düşer (eski kulübü
 * para almaz); bot kulüpler kendiliğinden yeniler.
 *
 * Serbest bırakma (GAME_DESIGN › Oyuncu satma ve bırakma): kalan sözleşmenin yarısı
 * (`salary × contractSeasonsLeft × 0,5`) tazminat olarak ödenir (`releaseCompensation`); oyuncu
 * serbest kalır ve sıradaki transfer döneminin havuzuna düşer. A takım en az `league.squadMin`
 * kişi kalmalıdır.
 *
 * Lige direkt satış (Hamıbıra kararı, 2026-12-05; GAME_DESIGN › Oyuncu satma ve bırakma): A takım
 * oyuncusu her an taban fiyatın %75'ine (`economy.quickSaleRate`) lige satılır; para hemen bütçeye
 * girer (kesinti yok), oyuncu serbest kalır ve sıradaki transfer döneminin havuzuna düşer. Havuza
 * konmuş oyuncu satılamaz; A takım en az `league.squadMin` kişi kalmalıdır. Oyuncunun açık takas
 * teklifleri düşer.
 *
 * Hatalar (409): `not_renewable` (son sezonunda değil ya da sezon bitti), `wage_cap_exceeded`,
 * `insufficient_funds` (tazminata bütçe yetmiyor), `squad_too_small`, `player_listed` (havuza
 * konmuş oyuncu bırakılamaz ya da satılamaz), `not_first_team` (PAF oyuncusu lige satılmaz),
 * `youth_filler` (dolgu genç 21 yaşını geçmeden lige satılamaz; `quickSalePrice` da dönmez),
 * `youth_weekly` (avcının haftalık önerisinden alınan genç için aynı kural).
 * Kulübün sahibi değilse 403, oyuncu o kulübün değilse 404.
 */
export const SQUAD_CONTRACT_ERROR_CODES = [
  "not_renewable",
  "wage_cap_exceeded",
  "insufficient_funds",
  "squad_too_small",
  "player_listed",
  "not_first_team",
  /** Dolgu genç lige satılamaz (GAME_DESIGN › PAF takım ve altyapı › Dolgu genç). */
  "youth_filler",
  /** Haftalık öneriden alınan genç lige satılamaz (GAME_DESIGN › PAF takım ve altyapı › Haftalık geliş). */
  "youth_weekly",
  /** Kiralık oynayan oyuncu yenilenemez, bırakılamaz, satılamaz (GAME_DESIGN › Kiralık oyuncu). */
  "player_on_loan",
] as const;

export const RenewContractResponseSchema = z
  .object({ wage: PlayerWageSchema, summary: ClubFinanceSummarySchema })
  .strict();
export type RenewContractResponse = z.infer<typeof RenewContractResponseSchema>;

export const ReleasePlayerResponseSchema = z
  .object({ compensation: MoneySchema, summary: ClubFinanceSummarySchema })
  .strict();
export type ReleasePlayerResponse = z.infer<typeof ReleasePlayerResponseSchema>;

/** Lige direkt satış: kulübe giren para ve yeni finans özeti. */
export const SellPlayerResponseSchema = z
  .object({ price: MoneySchema, summary: ClubFinanceSummarySchema })
  .strict();
export type SellPlayerResponse = z.infer<typeof SellPlayerResponseSchema>;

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
