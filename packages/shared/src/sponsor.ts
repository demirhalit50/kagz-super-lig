import { z } from "zod";
import { MoneySchema } from "./auction";
import { IdSchema, IsoDateTimeSchema } from "./common";

/**
 * Sponsor (Halit kararı, 2026-12-04; GAME_DESIGN › Stadyum ve ekonomi › Sponsor).
 *
 * Her sezon başında (kulüp lige ilk katıldığında da) kulübe 3 teklif gelir: sabit, hedefli,
 * karışık. Menajer birini seçer; seçim sezon boyunca değişmez. Seçim süresi sezonun ilk lig maçı
 * başlayana kadardır (Halit kararı, 2026-12-04); seçmeyen kulübe ve bot kulüplere o anda sabit
 * teklif kendiliğinden verilir. Peşin tutar seçilince (kendiliğinden verilende o anda), prim
 * sezon sonunda hedef tutarsa bütçeye girer; ikisi de finansta `sponsor` kalemidir.
 *
 * Hedef, kulübün sezon başındaki ilk 11 gücü sırasından gelir ("ilk N", kulübün kendi liginde):
 * ör. gücü 9. olan kulübe "ilk 8". Tutarlar ve hedef kuralı `settings` › `economy.sponsor`
 * (Hamıbıra onayı, 2026-12-09; gelir farkını sunucudaki `sponsor-balance.test.ts` ölçer).
 *
 * Sponsorlar oyun içi uydurma markalardır. Marka adlarını sunucu `SPONSOR_BRANDS` içinden seçer;
 * aynı kulübün üç teklifinde marka tekrar etmez.
 */

export const SPONSOR_OFFER_KINDS = ["fixed", "target", "mixed"] as const;
export const SponsorOfferKindSchema = z.enum(SPONSOR_OFFER_KINDS);
export type SponsorOfferKind = z.infer<typeof SponsorOfferKindSchema>;

export const SPONSOR_OFFER_KIND_LABELS: Record<SponsorOfferKind, string> = {
  fixed: "Sabit",
  target: "Hedefli",
  mixed: "Karışık",
};

/**
 * Uydurma marka adları (Halit kararıyla Claude seçti, 2026-12-04; GAME_DESIGN'da liste yok).
 * Sunucu tekliflere buradan ad verir; liste değişebilir, eski sezonların adı kayıtta kalır.
 */
export const SPONSOR_BRANDS = [
  "Ağazade Gazoz",
  "Kuzey Lojistik",
  "Tribün Çekirdek",
  "Mahalle Fırını",
  "Paslı Kramp",
  "Uzatma Dakikası Sigorta",
  "Köşe Vuruşu Kırtasiye",
  "Ofsayt Optik",
  "Yedek Kulübesi Mobilya",
  "Penaltı Pide",
  "Doksan Dokuz Market",
  "Altın Ayak Ayakkabı",
  "Çim Biçen Bahçe",
  "Soyunma Odası Kolonya",
  "Devre Arası Çay Ocağı",
  "Hakem Düdüğü Elektronik",
  "Kale Direği İnşaat",
  "Topçu Dayı Kebap",
  "Forma Numarası Matbaa",
  "Bek Bindi Kargo",
  "Taç Atışı Turizm",
  "Libero Lastik",
  "Gol Kralı Döner",
  "Kırmızı Kart Enerji",
] as const;

/** Sponsor adı: listedeki uydurma markalardan biri (sunucu eski adları da gönderebilir). */
export const SponsorBrandSchema = z.string().min(1).max(40);

/** Hedef: sezon sonunda kulübün kendi liginde ilk `topN` içinde bitirmesi. */
export const SponsorTargetSchema = z.object({ topN: z.number().int().min(1) }).strict();
export type SponsorTarget = z.infer<typeof SponsorTargetSchema>;

export const SponsorOfferSchema = z
  .object({
    kind: SponsorOfferKindSchema,
    brand: SponsorBrandSchema,
    /** Seçilince ödenen tutar. */
    upfront: MoneySchema,
    /** Hedef tutarsa sezon sonunda ödenen prim; sabitte 0. */
    bonus: MoneySchema,
    /** Sabitte null. */
    target: SponsorTargetSchema.nullable(),
  })
  .strict();
export type SponsorOffer = z.infer<typeof SponsorOfferSchema>;

/** Kulübün sezon sonu sonucu (yalnızca hedefli ve karışık teklifte, sezon kapanınca). */
export const SponsorResultSchema = z
  .object({
    /** Kulübün liginde bitirdiği sıra. */
    position: z.number().int().min(1),
    met: z.boolean(),
    /** Ödenen prim (tutmadıysa 0). */
    paid: MoneySchema,
  })
  .strict();
export type SponsorResult = z.infer<typeof SponsorResultSchema>;

/**
 * Kulübün bu sezonki sponsor durumu; yalnızca kulübün sahibine (`getClubSponsor`).
 * - `offers`: bu sezonun 3 teklifi (`fixed`, `target`, `mixed` sırasıyla); sezon yoksa boş.
 * - `chosen`: seçilen teklif; seçilmediyse null. `auto: true` ise süre bitince kendiliğinden
 *   verilen sabit teklif.
 * - `deadline`: seçim için son an (sezonun ilk lig maçının saati); seçildiyse ya da sezon yoksa
 *   null.
 * - `strengthRank`: hedefin hesaplandığı sezon başı ilk 11 gücü sırası (kendi liginde).
 */
export const ClubSponsorStateSchema = z
  .object({
    season: z.number().int().min(1),
    offers: z.array(SponsorOfferSchema).max(SPONSOR_OFFER_KINDS.length),
    chosen: SponsorOfferSchema.extend({
      chosenAt: IsoDateTimeSchema,
      auto: z.boolean(),
    })
      .strict()
      .nullable(),
    deadline: IsoDateTimeSchema.nullable(),
    strengthRank: z.number().int().min(1).nullable(),
    result: SponsorResultSchema.nullable(),
  })
  .strict();
export type ClubSponsorState = z.infer<typeof ClubSponsorStateSchema>;

export const ChooseSponsorBodySchema = z.object({ kind: SponsorOfferKindSchema }).strict();
export type ChooseSponsorBody = z.infer<typeof ChooseSponsorBodySchema>;

/**
 * Seçim hataları (409): `sponsor_already_chosen` (bu sezon seçildi ya da kendiliğinden verildi),
 * `sponsor_closed` (süre bitti ya da bu sezon teklif yok). Kulübün sahibi değilse 403.
 * İşlem kaydı gerekmez (admin işlemi değil); bütçe hareketi `sponsor` kalemiyle yazılır.
 */
export const SPONSOR_ERROR_CODES = ["sponsor_already_chosen", "sponsor_closed"] as const;

/**
 * Kulübün herkese açık sponsoru: kulüp sayfasında ve maç ekranında görünür (`listSponsors`).
 * `Club` şemasına eklenmedi: sözleşme tipi TypeScript'in serileştirme sınırını aşıyordu.
 */
export const ClubSponsorSchema = z
  .object({ clubId: IdSchema, brand: SponsorBrandSchema, kind: SponsorOfferKindSchema })
  .strict();
export type ClubSponsor = z.infer<typeof ClubSponsorSchema>;

/** Bu sezon sponsoru olan kulüpler (seçmemiş kulüp listede yok). */
export const ClubSponsorsSchema = z.array(ClubSponsorSchema);
