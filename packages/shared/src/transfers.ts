import { z } from "zod";
import { MoneySchema } from "./auction";
import { IdSchema, IsoDateTimeSchema } from "./common";
import { PositionSchema } from "./player";

/**
 * Son transferler (kullanıcı isteği, 2026-12-10; GAME_DESIGN › Son transferler ve oyuncu değer
 * sıralaması). Bir kulübe gerçekleşen her oyuncu geçişi bir satırdır: açık artırmada alınan
 * oyuncu, takas, doğrudan satış ve kiralama. Hepsi zaten açık bilgidir (açık artırma bitince
 * kimin kaça aldığı, gerçekleşen takasın kulüpleri, oyuncuları ve parası); ayrı kayıt tutulmaz,
 * satış ve takas kayıtlarından okunur. Lige direkt satış, serbest bırakma ve sözleşme bitişi
 * listede yoktur (oyuncu bir kulübe geçmez); o oyuncu sonra havuzdan alınırsa görünür.
 */

/**
 * - `auction`: açık artırmada alındı (havuzdan, serbest oyuncu ya da kulübün havuza koyduğu).
 * - `sale`: doğrudan satış: iki menajerin anlaşması, yalnızca bir taraf oyuncu verdi.
 * - `trade`: takas: iki taraf da oyuncu verdi.
 * - `loan`: kiralık (sezon sonuna kadar).
 */
export const TRANSFER_KINDS = ["auction", "sale", "trade", "loan"] as const;
export const TransferKindSchema = z.enum(TRANSFER_KINDS);
export type TransferKind = z.infer<typeof TransferKindSchema>;

export const TRANSFER_KIND_LABELS: Record<TransferKind, string> = {
  auction: "Açık artırma",
  sale: "Doğrudan satış",
  trade: "Takas",
  loan: "Kiralık",
};

/**
 * Oyuncunun geldiği yer: `club` bir kulüpten, `league` ligin transfer havuzu için ürettiği oyuncu,
 * `free` serbest oyuncu (sözleşmesi biten, bırakılan, lige satılan).
 */
export const TransferSourceSchema = z.enum(["club", "league", "free"]);
export type TransferSource = z.infer<typeof TransferSourceSchema>;

export const TransferSchema = z
  .object({
    /** Satırın kimliği (anlaşma + oyuncu). */
    id: z.string().min(1),
    /** Anlaşmanın kimliği: aynı takasın satırları aynı değeri taşır. */
    dealId: z.string().min(1),
    kind: TransferKindSchema,
    at: IsoDateTimeSchema,
    season: z.number().int().min(1),
    player: z
      .object({
        playerId: IdSchema,
        name: z.string(),
        position: PositionSchema,
        /** Oyuncunun bugünkü yaşı. */
        age: z.number().int().min(14).max(60),
      })
      .strict(),
    source: TransferSourceSchema,
    /** Geldiği kulüp; `source` `club` değilse (ya da kulüp artık yoksa) null. */
    fromClubId: IdSchema.nullable(),
    fromClubName: z.string().nullable(),
    toClubId: IdSchema,
    toClubName: z.string(),
    /**
     * Bu oyuncu için alan kulübün ödediği bedel (€): açık artırmada kazanan teklif; tek oyunculu
     * doğrudan satışta ve kiralamada anlaşmadaki para (para yoksa 0). Bedel tek oyuncuya
     * ayrılamıyorsa null (takas, çok oyunculu anlaşma, parayı oyuncuyu veren kulübün ödediği
     * anlaşma): o zaman anlaşmanın parası `dealMoney`'dedir.
     */
    fee: MoneySchema.nullable(),
    /** `fee` null iken anlaşmadaki para ve ödeyen kulüp; para yoksa null. */
    dealMoney: z.object({ amount: MoneySchema, payerClubId: IdSchema }).strict().nullable(),
    /** Oyuncunun o andaki değeri (taban fiyatı, €). */
    valueThen: MoneySchema,
  })
  .strict();
export type Transfer = z.infer<typeof TransferSchema>;

/** Sayfa büyüklüğü: varsayılan ve en çok. */
export const TRANSFERS_PAGE_DEFAULT = 30;
export const TRANSFERS_PAGE_MAX = 100;

export const TransfersQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(TRANSFERS_PAGE_MAX).optional(),
    /** Atlanacak satır sayısı (sayfalama). */
    offset: z.coerce.number().int().min(0).optional(),
    /** Yalnızca bu kulübün aldığı ya da verdiği oyuncular. */
    clubId: IdSchema.optional(),
  })
  .strict();
export type TransfersQuery = z.infer<typeof TransfersQuerySchema>;

export const TransfersPageSchema = z
  .object({
    /** En yeniden eskiye. */
    transfers: z.array(TransferSchema),
    /** Süzgece uyan toplam satır sayısı. */
    total: z.number().int().min(0),
  })
  .strict();
export type TransfersPage = z.infer<typeof TransfersPageSchema>;

/**
 * Anlaşmanın satırlarına bedeli dağıtır (bkz. `TransferSchema.fee`): anlaşmada tek oyuncu varsa ve
 * parayı oyuncuyu alan kulüp ödüyorsa (ya da para yoksa) bedel o oyuncunundur; değilse bedel
 * ayrılamaz, para anlaşmada kalır.
 */
export function dealFee(deal: {
  playerCount: number;
  money: number;
  /** Parayı ödeyen kulüp (para yoksa null). */
  payerClubId: string | null;
  /** Bu satırdaki oyuncuyu alan kulüp. */
  toClubId: string;
}): Pick<Transfer, "fee" | "dealMoney"> {
  const paid = deal.money > 0 && deal.payerClubId !== null;
  if (deal.playerCount === 1 && (!paid || deal.payerClubId === deal.toClubId)) {
    return { fee: paid ? deal.money : 0, dealMoney: null };
  }
  return {
    fee: null,
    dealMoney: paid ? { amount: deal.money, payerClubId: deal.payerClubId! } : null,
  };
}
