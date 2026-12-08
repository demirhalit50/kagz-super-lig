import { z } from "zod";
import { MoneySchema } from "./auction";
import { IdSchema, IsoDateTimeSchema } from "./common";
import { PlayerPublicSchema } from "./player";

/**
 * Takas ve doğrudan satış (Halit kararı, 2026-12-04; GAME_DESIGN › Takas ve doğrudan satış).
 *
 * Menajer başka bir menajerin kulübüne teklif gönderir: verdiği oyuncular, istediği oyuncular ve
 * isteğe bağlı para (iki yönden birinde). En az bir oyuncu el değiştirir. Doğrudan satış ("oyuncunu
 * şu paraya al") ve paralı takas aynı tekliftir.
 *
 * - **Ne zaman:** Yalnızca transfer dönemi açıkken gönderilir ve kabul edilir (admin dönemi erken
 *   kapattıysa kapalı sayılır). Dönem kapanınca açık teklifler düşer (`expired`).
 * - **Kimler:** Yalnızca menajerli iki kulüp; bot kulüple takas yok. Oyuncular A takımdan A takıma
 *   geçer (PAF oyuncusu takasa konmaz).
 * - **Adalet:** Her tarafın değeri verdiği oyuncuların taban fiyatı toplamı ile verdiği paradır
 *   (teklif anındaki taban fiyat). Küçük değer büyüğün en az `1 − trade.maxValueGap` katı olmalı
 *   (varsayılan %70); değilse teklif gönderilemez (`tradeValueGapOk`).
 * - **Kabul:** Yalnızca karşı taraf kabul eder ya da reddeder; gönderen kabul edilene kadar geri
 *   çeker. Kabul edilince takas hemen gerçekleşir: oyuncular sözleşmesiyle (maaşı ve kalan süresiyle)
 *   geçer, para kesintisiz karşı tarafa geçer (finansta `transferSale` / `transferPurchase`),
 *   oyuncuların diğer açık teklifleri düşer (`cancelled`), takas haber akışına düşer.
 * - **Kabul anında denetlenir:** iki A takımı da `league.squadMin`–`league.squadMax` arasında kalır
 *   (havuza konan oyuncular gitmiş, açık artırmada önde olunan oyuncular gelmiş sayılır); iki
 *   kulübün maaş toplamı (önde olunan tekliflerin maaşlarıyla) tavanı geçmez; parayı ödeyenin
 *   kullanılabilir bütçesi (bloke düşülmüş) yeter. Gönderen kendi tarafı için aynı denetimden
 *   teklif anında da geçer.
 * - **Havuz:** Havuza konmuş oyuncu takasa konamaz; açık bir teklifteki oyuncu sonradan havuza
 *   konduysa teklif kabul edilemez.
 * - **Görünürlük:** Teklifi yalnızca iki kulübün menajeri görür. Teklifteki oyuncuların maaşı ve
 *   kalan sözleşmesi iki tarafa da görünür (oyuncu sözleşmesiyle geçer); takas tahtasında karşı
 *   kulübün maaşları görünmez (`salary: null`).
 * - **Süre ve sınır (Hamıbıra kararı, 2026-12-05):** teklif 24 saat geçerli (`trade.ttlHours`),
 *   en çok 5 açık giden teklif (`trade.maxOpen`), taraf başına en çok 7 oyuncu.
 *
 * **Kiralama (`kind: "loan"`; GAME_DESIGN › Kiralık oyuncu; kullanıcı isteği, 2026-12-07):** aynı
 * teklif akışıyla (gönder, kabul, ret, geri çek; süre ve açık teklif sınırı aynı) bir kulüp ötekinin
 * oyuncusunu sezon sonuna kadar kiralar.
 * - Oyuncular tek yönde gider: ya gönderen kiraya verir (`offeredPlayerIds`) ya da kiralamak ister
 *   (`requestedPlayerIds`). İsteğe bağlı kiralama bedelini (`money`) kiralayan öder; kesinti yok.
 *   Adalet sınırı uygulanmaz (bedel isteğe bağlıdır).
 * - Kim: `loanPlayer.maxAge` (23) yaş ve altı A takım ya da PAF oyuncusu; sözleşmesi bu sezon
 *   bitmiyor, kendisi kiralık değil, havuza konmamış. Kiralayanın A takımına gider.
 * - Kiralayan maaşı öder (sözleşmesiz PAF oyuncusunda formül maaşı; `TradePlayer.salary` bunu
 *   gösterir); oyuncu kiralayanın kadro sınırına ve maaş tavanına sayılır. Sahibi A takım oyuncusu
 *   veriyorsa kadrosu `league.squadMin` altına düşemez.
 * - Bir kulüp aynı anda en çok `loanPlayer.maxIn` (2) oyuncu kiralar, `loanPlayer.maxOut` (2)
 *   oyuncu kiraya verir.
 * - Kabul edilince oyuncu `PlayerPublic.loan` ile işaretlenir; sezon sonunda (yaşlanma ve sözleşme
 *   işlemlerinden önce) kulübüne, geldiği kadroya (A takım / PAF) ve kendi sözleşmesine döner.
 *   Kiralık oyuncu satılamaz, takasa ve havuza konamaz, serbest bırakılamaz, PAF'a gönderilemez,
 *   yeniden kiralanamaz (`player_on_loan`).
 */

/** Teklifin türü: `trade` takas ya da doğrudan satış, `loan` kiralama. */
export const TRADE_KINDS = ["trade", "loan"] as const;
export const TradeKindSchema = z.enum(TRADE_KINDS);
export type TradeKind = z.infer<typeof TradeKindSchema>;

export const TRADE_KIND_LABELS: Record<TradeKind, string> = {
  trade: "Takas",
  loan: "Kiralık",
};

/** Taraf başına en çok oyuncu: girdi sınırı (kadro 25 − 18 = 7 kişiden fazlası zaten geçemez). */
export const TRADE_MAX_PLAYERS_PER_SIDE = 7;

/** Adalet sınırının varsayılanı (sunucu `settings` › `trade.maxValueGap`'ten okur). */
export const TRADE_MAX_VALUE_GAP = 0.3;

/**
 * - `pending`: karşı tarafın cevabını bekliyor.
 * - `accepted`: kabul edildi, takas gerçekleşti.
 * - `rejected`: karşı taraf reddetti. `withdrawn`: gönderen geri çekti.
 * - `expired`: süresi doldu ya da transfer dönemi kapandı.
 * - `cancelled`: düştü: oyunculardan biri başka bir takasla ya da başka yolla kulübünden ayrıldı.
 */
export const TRADE_STATUSES = [
  "pending",
  "accepted",
  "rejected",
  "withdrawn",
  "expired",
  "cancelled",
] as const;
export const TradeStatusSchema = z.enum(TRADE_STATUSES);
export type TradeStatus = z.infer<typeof TradeStatusSchema>;

export const TRADE_STATUS_LABELS: Record<TradeStatus, string> = {
  pending: "Bekliyor",
  accepted: "Kabul edildi",
  rejected: "Reddedildi",
  withdrawn: "Geri çekildi",
  expired: "Süresi doldu",
  cancelled: "Düştü",
};

/** Tekliften kim para veriyor: gönderen (`proposer`) ya da karşı taraf (`receiver`). */
export const TradeSideSchema = z.enum(["proposer", "receiver"]);
export type TradeSide = z.infer<typeof TradeSideSchema>;

export const TradeMoneySchema = z
  .object({ amount: MoneySchema.min(1), payer: TradeSideSchema })
  .strict();
export type TradeMoney = z.infer<typeof TradeMoneySchema>;

/** Tekliftaki oyuncu: açık bilgiler, teklif anındaki taban fiyatı ve sözleşmesi. */
export const TradePlayerSchema = z
  .object({
    /** Potansiyel aralığı soranın hocasına göre. */
    player: PlayerPublicSchema,
    /** Teklif anındaki taban fiyat (değer hesabında kullanılan). */
    basePrice: MoneySchema,
    /**
     * Sezonluk maaş: oyuncu bu sözleşmeyle geçer. Kiralamada kiralayanın ödeyeceği maaş
     * (sözleşmesiz PAF oyuncusunda formül maaşı).
     */
    salary: MoneySchema,
    /** Bu sezon dahil kalan sözleşme sezonu. */
    contractSeasonsLeft: z.number().int().min(0).max(5),
  })
  .strict();
export type TradePlayer = z.infer<typeof TradePlayerSchema>;

export const TradeSchema = z
  .object({
    id: IdSchema,
    /** Yoksa `trade` (geriye uyumlu). Kiralamada oyuncular tek tarafta, `money` kiralama bedeli. */
    kind: TradeKindSchema.optional(),
    proposerClubId: IdSchema,
    receiverClubId: IdSchema,
    /** Gönderenin verdiği oyuncular. */
    proposerPlayers: z.array(TradePlayerSchema).max(TRADE_MAX_PLAYERS_PER_SIDE),
    /** Gönderenin istediği (karşı tarafın vereceği) oyuncular. */
    receiverPlayers: z.array(TradePlayerSchema).max(TRADE_MAX_PLAYERS_PER_SIDE),
    money: TradeMoneySchema.nullable(),
    /** Teklif anındaki değerler: verilen oyuncuların taban fiyatı + verilen para. */
    values: z.object({ proposer: MoneySchema, receiver: MoneySchema }).strict(),
    status: TradeStatusSchema,
    createdAt: IsoDateTimeSchema,
    /** Bu andan sonra kabul edilemez (dönem daha önce kapanırsa o an). */
    expiresAt: IsoDateTimeSchema,
    /** Kabul, ret, geri çekme ya da düşme anı; bekleyen ve süresi dolanda null. */
    respondedAt: IsoDateTimeSchema.nullable(),
  })
  .strict();
export type Trade = z.infer<typeof TradeSchema>;

/** Takas penceresi: transfer dönemi açık mı, ne zaman kapanıyor. */
export const TradeWindowSchema = z
  .object({ open: z.boolean(), endsAt: IsoDateTimeSchema.nullable() })
  .strict();
export type TradeWindow = z.infer<typeof TradeWindowSchema>;

/** Kuralların sayıları (`settings`); ekran uyarıları için. */
export const TradeRulesSchema = z
  .object({
    maxValueGap: z.number().min(0).max(1),
    maxOpen: z.number().int().min(1),
    ttlHours: z.number().positive(),
    squadMin: z.number().int().min(0),
    squadMax: z.number().int().min(1),
    /** Kiralama sayıları (`settings` › `loanPlayer.*`); isteğe bağlı (geriye uyumlu). */
    loan: z
      .object({
        maxAge: z.number().int().min(14),
        maxIn: z.number().int().min(0),
        maxOut: z.number().int().min(0),
      })
      .strict()
      .optional(),
  })
  .strict();
export type TradeRules = z.infer<typeof TradeRulesSchema>;

/** Süren bir kiralama: oyuncu `borrowerClubId`'de oynar, `untilSeason` sonunda `ownerClubId`'ye döner. */
export const ActiveLoanSchema = z
  .object({
    player: PlayerPublicSchema,
    ownerClubId: IdSchema,
    borrowerClubId: IdSchema,
    untilSeason: z.number().int().min(1),
    startedAt: IsoDateTimeSchema,
  })
  .strict();
export type ActiveLoan = z.infer<typeof ActiveLoanSchema>;

/** Kulübün teklifleri (gelen ve giden, yeniden eskiye); yalnızca kulübün sahibine. */
export const ClubTradesSchema = z
  .object({
    trades: z.array(TradeSchema),
    window: TradeWindowSchema,
    rules: TradeRulesSchema,
    /**
     * Kulübün süren kiralamaları: kiraladıkları (`borrowerClubId` kulüp) ve kiraya verdikleri
     * (`ownerClubId` kulüp). İsteğe bağlı (geriye uyumlu).
     */
    loans: z.array(ActiveLoanSchema).optional(),
  })
  .strict();
export type ClubTrades = z.infer<typeof ClubTradesSchema>;

/** Takas tahtasındaki oyuncu (A takım). */
export const TradeBoardPlayerSchema = z
  .object({
    player: PlayerPublicSchema,
    basePrice: MoneySchema,
    /** Yalnızca kendi oyuncunda dolu; karşı kulübün maaşları görünmez (null). */
    salary: MoneySchema.nullable(),
    /** Havuza konmuş: takasa konamaz. */
    listed: z.boolean(),
    /**
     * Kiralanabilir mi (isteğe bağlı, geriye uyumlu): yaş sınırı içinde, sözleşmesi bu sezon
     * bitmiyor, kendisi kiralık değil, havuza konmamış. Kiralık oynayan oyuncu (`player.loan`)
     * takasa da konamaz.
     */
    loanable: z.boolean().optional(),
  })
  .strict();
export type TradeBoardPlayer = z.infer<typeof TradeBoardPlayerSchema>;

/**
 * Tahtada bir kulübün kiralama durumu (isteğe bağlı alanlar, geriye uyumlu): yalnızca kiralamada
 * teklife konabilen PAF oyuncuları ve süren kiralamaların sayısı.
 */
const boardLoanShape = {
  /** PAF kadrosu (takasa konmaz; `loanable` olanlar kiralanabilir). */
  youthPlayers: z.array(TradeBoardPlayerSchema).optional(),
  /** Şu an kiraladığı oyuncu sayısı. */
  loanedIn: z.number().int().min(0).optional(),
  /** Şu an kiraya verdiği oyuncu sayısı. */
  loanedOut: z.number().int().min(0).optional(),
};

/**
 * Teklif hazırlama ekranı: iki A takımı, taban fiyatlar ve kural sayıları. Kendi tarafında
 * kullanılabilir bütçe, kadro ve maaş durumu (açık artırmada önde olunan oyuncular dahil); karşı
 * tarafta yalnızca herkese açık özet (bütçe, maaş toplamı, tavan) ve kadro sayısı.
 */
export const TradeBoardSchema = z
  .object({
    window: TradeWindowSchema,
    rules: TradeRulesSchema,
    own: z
      .object({
        clubId: IdSchema,
        players: z.array(TradeBoardPlayerSchema),
        available: MoneySchema,
        squadCount: z.number().int().min(0),
        /** Açık artırmada önde olunan oyuncular (kadroya ve maaşa sayılır). */
        leadingCount: z.number().int().min(0),
        wageTotal: MoneySchema,
        leadingWages: MoneySchema,
        wageCap: MoneySchema,
        /** Açık giden teklif sayısı. */
        openCount: z.number().int().min(0),
        ...boardLoanShape,
      })
      .strict(),
    partner: z
      .object({
        clubId: IdSchema,
        players: z.array(TradeBoardPlayerSchema),
        budget: MoneySchema,
        squadCount: z.number().int().min(0),
        wageTotal: MoneySchema,
        wageCap: MoneySchema,
        ...boardLoanShape,
      })
      .strict(),
  })
  .strict();
export type TradeBoard = z.infer<typeof TradeBoardSchema>;

const uniqueIds = (ids: readonly string[]) => new Set(ids).size === ids.length;

/**
 * Kiralamada kiralayan taraf: oyuncu isteniyorsa gönderen (`proposer`), veriliyorsa karşı taraf
 * (`receiver`). Bedeli de o öder.
 */
export function loanBorrowerSide(offer: {
  offeredPlayerIds: readonly string[];
  requestedPlayerIds: readonly string[];
}): TradeSide {
  return offer.requestedPlayerIds.length > 0 ? "proposer" : "receiver";
}

export const ProposeTradeBodySchema = z
  .object({
    receiverClubId: IdSchema,
    /** Yoksa `trade`. `loan`: kiralama (oyuncular tek yönde, A takım ya da PAF). */
    kind: TradeKindSchema.optional(),
    /** Verilecek kendi oyuncuların (A takım; kiralamada PAF da olur). */
    offeredPlayerIds: z.array(IdSchema).max(TRADE_MAX_PLAYERS_PER_SIDE),
    /** İstenen oyuncular (karşı kulübün A takımı; kiralamada PAF da olur). */
    requestedPlayerIds: z.array(IdSchema).max(TRADE_MAX_PLAYERS_PER_SIDE),
    /** Kiralamada kiralama bedeli: ödeyen kiralayan taraftır (`loanBorrowerSide`). */
    money: TradeMoneySchema.nullable().optional(),
  })
  .strict()
  .refine((b) => b.offeredPlayerIds.length + b.requestedPlayerIds.length > 0, {
    message: "En az bir oyuncu el değiştirmeli",
  })
  .refine((b) => uniqueIds([...b.offeredPlayerIds, ...b.requestedPlayerIds]), {
    message: "Bir oyuncu teklifte bir kez yer alır",
  })
  .refine(
    (b) =>
      b.kind !== "loan" || b.offeredPlayerIds.length === 0 || b.requestedPlayerIds.length === 0,
    { message: "Kiralamada oyuncular tek yönde gider" },
  )
  .refine((b) => b.kind !== "loan" || !b.money || b.money.payer === loanBorrowerSide(b), {
    message: "Kiralama bedelini kiralayan kulüp öder",
  });
export type ProposeTradeBody = z.infer<typeof ProposeTradeBodySchema>;

/**
 * Hatalar (409):
 * - `window_closed`: transfer dönemi açık değil (gönderme ve kabul).
 * - `invalid_partner`: karşı kulüp bot, menajersiz, ligde değil ya da kendi kulübün.
 * - `player_unavailable`: oyunculardan biri ilgili kulübün A takımında değil (başka yolla ayrıldı).
 * - `player_listed`: oyunculardan biri havuza konmuş.
 * - `value_gap`: adalet sınırı aşılıyor (`details`: `{ proposer, receiver, minRatio }`).
 * - `too_many_open`: açık giden teklif sınırı dolu.
 * - `not_pending`: teklif artık beklemede değil (kabul, ret, geri çekme, süre, düşme).
 * - `squad_size`: bir kulübün A takımı sınırların dışına çıkıyor (`details`: `{ clubId }`).
 * - `wage_cap_exceeded`: bir kulübün maaş toplamı tavanı geçiyor (`details`: `{ clubId }`).
 * - `insufficient_funds`: parayı ödeyenin kullanılabilir bütçesi yetmiyor (`details`: `{ clubId }`).
 * - `player_on_loan`: oyunculardan biri kiralık oynuyor (takasa konamaz, yeniden kiralanamaz).
 * - `loan_too_old`: kiralanacak oyuncu `loanPlayer.maxAge` yaşından büyük.
 * - `loan_contract_ending`: kiralanacak oyuncunun sözleşmesi bu sezon bitiyor.
 * - `loan_limit`: kulüp kiralama sınırında (`details`: `{ clubId, side: "in" | "out" }`).
 *
 * Kulübün sahibi değilse 403; teklif kulübü ilgilendirmiyorsa 404; kabul ve ret yalnızca karşı
 * tarafın, geri çekme yalnızca gönderenin hakkıdır (diğer taraf 403).
 */
export const TRADE_ERROR_CODES = [
  "window_closed",
  "invalid_partner",
  "player_unavailable",
  "player_listed",
  "value_gap",
  "too_many_open",
  "not_pending",
  "squad_size",
  "wage_cap_exceeded",
  "insufficient_funds",
  /** Kredi borcu yüzünden transfer yasağı (bkz. loan.ts). */
  "transfer_ban",
  "player_on_loan",
  "loan_too_old",
  "loan_contract_ending",
  "loan_limit",
] as const;
export type TradeErrorCode = (typeof TRADE_ERROR_CODES)[number];

export const TRADE_ERROR_MESSAGES: Record<TradeErrorCode, string> = {
  window_closed: "Takas yalnızca transfer dönemi açıkken yapılır.",
  invalid_partner: "Bu kulüple takas yapılamaz.",
  player_unavailable: "Oyunculardan biri artık o kulübün A takımında değil.",
  player_listed: "Havuza konmuş oyuncu takasa konamaz.",
  value_gap: "Değerler arasındaki fark çok büyük.",
  too_many_open: "Açık teklif sınırına ulaştın.",
  not_pending: "Bu teklif artık beklemede değil.",
  squad_size: "Takastan sonra kadro sınırların dışına çıkıyor.",
  wage_cap_exceeded: "Takastan sonra maaş tavanı aşılıyor.",
  insufficient_funds: "Parayı ödeyecek kulübün bütçesi yetmiyor.",
  transfer_ban: "Kulüplerden biri kredi borcu yüzünden transfer yasaklı.",
  player_on_loan: "Kiralık oynayan oyuncu teklife konamaz.",
  loan_too_old: "Bu oyuncu kiralama için yaş sınırının üstünde.",
  loan_contract_ending: "Sözleşmesi bu sezon biten oyuncu kiralanamaz.",
  loan_limit: "Kulüplerden biri kiralama sınırına ulaştı.",
};

/** Bir tarafın değeri: verdiği oyuncuların taban fiyatı toplamı + verdiği para. */
export function tradeSideValue(
  side: TradeSide,
  basePrices: readonly number[],
  money: TradeMoney | null | undefined,
): number {
  const players = basePrices.reduce((s, p) => s + p, 0);
  return players + (money && money.payer === side ? money.amount : 0);
}

/**
 * Adalet sınırı: küçük değer büyüğün en az `1 − maxGap` katı. İki değer de 0 ise geçmez (en az bir
 * oyuncu el değiştirir, taban fiyatı 0'dan büyüktür).
 */
export function tradeValueGapOk(a: number, b: number, maxGap: number): boolean {
  const high = Math.max(a, b);
  const low = Math.min(a, b);
  if (high <= 0) return false;
  return low >= high * (1 - maxGap) - 1e-9;
}
