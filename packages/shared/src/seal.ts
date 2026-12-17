import { z } from "zod";
import { IsoDateTimeSchema } from "./common";

/**
 * Zincirleme kayıt: günün mührü (GAME_DESIGN › Admin paneli ve güven › Zincirleme kayıt; Halit
 * kararı, 2026-12-07). Her gece bir önceki günün (lig saat dilimiyle) maç sonuçları, transferleri,
 * takasları ve bütçe hareketleri tek bir özete (mühür) bağlanır; her mühür bir öncekinin özetini
 * içerir. Mühür haber akışında "Günün mührü" olarak yayımlanır. Sonradan bir kayıt değişirse o günün
 * yeniden hesaplanan özeti yayımlanandan farklı çıkar.
 *
 * Hesap (sunucu `league/seal.ts`):
 * - Her kaydın özeti (`leaf.hash`) = sha256(kaydın anahtarları sıralı JSON'u). Kayıt biçimleri:
 *   - `match`: `{ fixtureId, homeClubId, awayClubId, homeScore, awayScore, seedHash, inputHash }`
 *   - `auction`: `{ lotId, playerId, sellerClubId, buyerClubId, price }`
 *   - `trade`: `{ tradeId, proposerClubId, receiverClubId, respondedAt }`
 *   - `budget`: `{ id, clubId, amount, kind, description, at }`
 * - Mühür (`hash`) = sha256(önceki mühür (ilkinde `genesis`) + "\n" + gün + "\n" + kayıt özetleri
 *   sırayla, satır satır).
 *
 * Yalnızca özetler yayımlanır: kulübün bütçe hareketleri gizli kalır, sahibi kendi hareketlerinin
 * özetini hesaplayıp listede bulabilir.
 */
export const SEAL_LEAF_KINDS = ["match", "auction", "trade", "budget"] as const;
export const SealLeafKindSchema = z.enum(SEAL_LEAF_KINDS);
export type SealLeafKind = z.infer<typeof SealLeafKindSchema>;

const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
export const SealDaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const DailySealSchema = z
  .object({
    day: SealDaySchema,
    /** Önceki günün mührü; zincirin ilk mührü için null. */
    prevHash: Sha256Schema.nullable(),
    hash: Sha256Schema,
    counts: z.partialRecord(SealLeafKindSchema, z.number().int().min(0)),
    sealedAt: IsoDateTimeSchema,
  })
  .strict();
export type DailySeal = z.infer<typeof DailySealSchema>;

export const SealLeafSchema = z
  .object({
    kind: SealLeafKindSchema,
    /** Kaydın kimliği (maç, açık artırma lotu, takas ya da bütçe hareketi). */
    ref: z.string().min(1),
    hash: Sha256Schema,
  })
  .strict();
export type SealLeaf = z.infer<typeof SealLeafSchema>;

export const DailySealDetailSchema = DailySealSchema.extend({ leaves: z.array(SealLeafSchema) });
export type DailySealDetail = z.infer<typeof DailySealDetailSchema>;

/** Listede en çok bu kadar gün (yeniden eskiye). */
export const SEAL_LIST_LIMIT = 60;
