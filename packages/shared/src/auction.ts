import { z } from "zod";
import { IdSchema, IsoDateTimeSchema } from "./common";
import { PlayerPublicSchema } from "./player";

/**
 * Transfer açık artırması (GAME_DESIGN > Transfer: açık artırma). Kurallar:
 * - Teklif kadar para bütçeden bloke edilir; teklif geçilince anında serbest kalır.
 * - Minimum artış mevcut teklifin %5'i (`auction.minIncrement`); ilk teklif en az taban fiyat.
 * - Son 10 dakikada teklif gelirse o oyuncunun süresi 10 dakika uzar.
 * - Kadro + önde olunan oyuncular 25'i geçemez; maaş da tavana karşı kontrol edilir.
 *
 * Halit kararları: para birimi €, tutarlar tam sayı euro. Maaş (sezonluk) ve sözleşme süresi
 * (1–3 sezon) sunucuda MY ve yaşa göre otomatik belirlenir, pazarlık yoktur. En yüksek teklifin
 * **tutarı** herkese görünür, **kimin verdiği** açık artırma bitene kadar gizlidir; isteyen
 * kulüp yalnızca kendisinin önde olup olmadığını (`leading`) görür.
 */

export const MoneySchema = z.number().int().min(0);

/** Minimum artış oranı (GAME_DESIGN: %5). Sunucu `settings`'ten okur; istemci yalnızca öneri için. */
export const AUCTION_MIN_INCREMENT = 0.05;

/** Mevcut en yüksek teklife göre verilebilecek en düşük teklif. */
export function minNextBid(basePrice: number, highestBid: number | null): number {
  if (highestBid === null) return basePrice;
  return Math.max(highestBid + 1, Math.ceil(highestBid * (1 + AUCTION_MIN_INCREMENT)));
}

export const AUCTION_KINDS = ["summer", "winter"] as const;
export const AuctionKindSchema = z.enum(AUCTION_KINDS);
export const AUCTION_KIND_LABELS: Record<z.infer<typeof AuctionKindSchema>, string> = {
  summer: "Yaz",
  winter: "Kış",
};

/**
 * Dalgalı havuz (Halit kararı, 2026-12-04; GAME_DESIGN › Transfer › Dalgalı havuz). Dönem
 * `auction.windowHours` (72) saat sürer, `auction.waveHours` (12) saatte bir yeni dalga açılır
 * (toplam 6). Ligin çıkardığı oyuncular dalgalara eşit bölünür; her dalganın açık artırması 12
 * saat sürer. Kulübün koyduğu oyuncu konduktan sonra açılan ilk dalgaya girer; son dalga
 * açıldıktan sonra oyuncu konmaz. Dalgası açılmamış oyuncu (koyan kulüp dışında) görünmez.
 */
export const AuctionWaveSchema = z
  .object({
    /** 1'den başlar. */
    number: z.number().int().min(1),
    opensAt: IsoDateTimeSchema,
    /** Dalganın planlanan bitişi (oyuncuların son dakika uzatmaları dahil değil). */
    endsAt: IsoDateTimeSchema,
  })
  .strict();
export type AuctionWave = z.infer<typeof AuctionWaveSchema>;

export const AuctionWavesSchema = z
  .object({
    total: z.number().int().min(1),
    /** En son açılan dalga; dönem açılmadıysa null. */
    current: AuctionWaveSchema.nullable(),
    /** Sıradaki dalganın açılışı; son dalga açıldıysa ya da dönem erken kapatıldıysa null. */
    nextOpensAt: IsoDateTimeSchema.nullable(),
  })
  .strict();
export type AuctionWaves = z.infer<typeof AuctionWavesSchema>;

export const AuctionSchema = z
  .object({
    id: IdSchema,
    season: z.number().int().min(1),
    kind: AuctionKindSchema,
    startsAt: IsoDateTimeSchema,
    /** Planlanan bitiş; uzayan oyuncuların kendi `endsAt`'i daha geç olabilir. */
    endsAt: IsoDateTimeSchema,
    status: z.enum(["scheduled", "open", "closed"]),
    /**
     * Ligi sıfırladıktan sonraki ara dönemin transfer dönemi (GAME_DESIGN › Ligi sıfırla ›
     * Sıfırlamadan sonra ara dönem): `endsAt`'te kapanmaz, admin 1. sezonu başlatınca kapanır.
     * Dalgalar ve oyuncuların bitişleri olağandır. Diğer dönemlerde yok.
     */
    untilSeasonStart: z.literal(true).optional(),
    /** Dalga durumu (sunucu göndermeye başlayana kadar gelmeyebilir). */
    waves: AuctionWavesSchema.optional(),
    /**
     * Admin dönemi erken kapattıysa zamanı: yeni dalga açılmaz, açık dalgaların oyuncuları
     * süresini doldurur, çıkmamış oyuncular çıkmaz. Yoksa alan gelmez.
     */
    closedEarlyAt: IsoDateTimeSchema.optional(),
  })
  .strict();
export type Auction = z.infer<typeof AuctionSchema>;

export const LotSchema = z
  .object({
    id: IdSchema,
    player: PlayerPublicSchema,
    /** Sezonluk maaş (€), sunucu belirler. */
    salary: MoneySchema,
    contractSeasons: z.number().int().min(1).max(3),
    basePrice: MoneySchema,
    /** En yüksek teklifin tutarı; kimin verdiği gizli. Teklif yoksa null. */
    highestBid: MoneySchema.nullable(),
    bidCount: z.number().int().min(0),
    /** Verilebilecek en düşük teklif (`minNextBid`). */
    minNextBid: MoneySchema,
    /** Bu oyuncunun bitişi (son dakika uzatmaları dahil). */
    endsAt: IsoDateTimeSchema,
    status: z.enum(["open", "sold", "unsold"]),
    /** İsteyen kulüp şu an en yüksek teklifi verdiyse true. */
    leading: z.boolean(),
    /**
     * İsteyen kulübün bu oyuncuya verdiği en yüksek teklif; teklif vermediyse (ya da kulübü yoksa)
     * null. Geçilse de kalır: "Teklif verdiklerim" listesi ve "Teklifin geçildi" bundan çıkar.
     * Yalnızca soranın kendi teklifidir, başkasınınki görünmez.
     */
    myBid: MoneySchema.nullable().optional(),
    /** Satıldıysa kazanan kulüp; açıkken her zaman null. */
    winnerClubId: IdSchema.nullable(),
    /** Oyuncuyu havuza koyan kulüp (lig havuzuysa null). Kendi oyuncuna teklif verilemez. */
    sellerClubId: IdSchema.nullable(),
    /** Oyuncunun çıktığı (koyan kulüp için: çıkacağı) dalga. */
    wave: z.number().int().min(1).optional(),
  })
  .strict();
export type Lot = z.infer<typeof LotSchema>;

/** Açık artırmada kulübün para ve kadro durumu (yalnızca kulübün sahibine). */
export const AuctionFinanceSchema = z
  .object({
    clubId: IdSchema,
    budget: MoneySchema,
    /** Önde olunan tekliflerin toplamı. */
    blocked: MoneySchema,
    /** `budget - blocked`. */
    available: MoneySchema,
    squadCount: z.number().int().min(0),
    /** Önde olunan oyuncu sayısı. */
    leadingCount: z.number().int().min(0),
    squadMax: z.number().int().min(1),
    /** Mevcut kadronun sezonluk maaş toplamı. */
    wageTotal: MoneySchema,
    /** Önde olunan oyuncuların sezonluk maaş toplamı. */
    leadingWages: MoneySchema,
    wageCap: MoneySchema,
  })
  .strict();
export type AuctionFinance = z.infer<typeof AuctionFinanceSchema>;

export const AuctionStateSchema = z
  .object({
    /** Açık, planlanmış ya da en son biten açık artırma; hiç yoksa null. */
    auction: AuctionSchema.nullable(),
    lots: z.array(LotSchema),
    /** Kulübü olmayan kullanıcıda null. */
    finance: AuctionFinanceSchema.nullable(),
    /** Geri sayımı sunucu saatine bağlamak için. */
    serverTime: IsoDateTimeSchema,
  })
  .strict();
export type AuctionState = z.infer<typeof AuctionStateSchema>;

export const PlaceBidBodySchema = z.object({ amount: MoneySchema.min(1) }).strict();

export const PlaceBidResponseSchema = z
  .object({ lot: LotSchema, finance: AuctionFinanceSchema })
  .strict();

/** Teklif hataları (hepsi 409). `bid_too_low`da `details.minNextBid` güncel en düşük teklif. */
export const BID_ERROR_CODES = [
  "bid_too_low",
  "already_leading",
  "own_player",
  "insufficient_funds",
  "squad_full",
  "wage_cap_exceeded",
  "auction_closed",
  /** Kredi borcu yüzünden transfer yasağı (bkz. loan.ts). */
  "transfer_ban",
] as const;

/**
 * Oyuncu satma (GAME_DESIGN › Oyuncu satma ve bırakma; Hamıbıra kararı, 2026-12-02). Kulüp kendi A
 * takım oyuncusunu sıradaki ya da açık transfer dönemine koyar:
 * - Dönem açılmadan önce ve dönem açıkken, son dalga açılana kadar konabilir (konduktan sonra
 *   açılan ilk dalgaya girer). Taban fiyat, maaş ve sözleşme aynı formülle belirlenir; satıcı fiyat
 *   belirlemez.
 * - Oyuncu satılana kadar kulübünde kalır ve oynar. Satılırsa bedelin %85'i kulübe yatar
 *   (`transferSale`); teklif almazsa kulübünde kalır.
 * - Dönem açılana kadar listeden geri alınabilir (`unlistPlayer`); açıldıktan sonra alınamaz.
 * - A takım, havuza konanlar düşüldükten sonra en az `league.squadMin` (18) kişi kalmalıdır.
 *
 * Hatalar (409): `no_auction` (planlanmış ya da açık dönem yok), `listing_closed` (süre geçti),
 * `already_listed`, `squad_too_small`, `not_listed`, `listing_started` (dönem açıldı, geri alınamaz).
 * Kulübün sahibi değilse 403, oyuncu o kulübün değilse 404.
 */
export const LISTING_ERROR_CODES = [
  "no_auction",
  "listing_closed",
  "already_listed",
  "squad_too_small",
  "not_listed",
  "listing_started",
  /** Kiralık oynayan oyuncu havuza konamaz (GAME_DESIGN › Kiralık oyuncu). */
  "player_on_loan",
] as const;

/**
 * Havuza konan oyuncunun kaydı. Dönem henüz açılmadıysa `getAuction` yalnızca soran kulübün kendi
 * koyduğu oyuncuları döner (başkalarınınki dönem açılınca görünür).
 */
export const ListPlayerResponseSchema = z.object({ lot: LotSchema }).strict();
export type ListPlayerResponse = z.infer<typeof ListPlayerResponseSchema>;
