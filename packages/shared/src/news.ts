import { z } from "zod";
import { IdSchema, IsoDateTimeSchema } from "./common";

/**
 * Lig haber akışı (GAME_DESIGN › Yapay zeka spiker, Büyük anlar). Yapay zeka spiker maç günü
 * sonunda toplu olarak maç raporları, manşetler, transfer dedikoduları ve röportajlar yazar;
 * sistem de büyük anlar ("Kariyerinde dönüm noktası") ve duyurular için haber düşer.
 *
 * - Akış lig üyelerine açıktır; en yeniden eskiye, imleçli sayfalama.
 * - Haber metinleri **gizli değer içermez** (PO, GK, yaşlanma profili; büyük anlarda artış miktarı
 *   da yazılmaz). Sunucu dil modeline bu değerleri hiç göndermemelidir.
 * - `source: "ai"` yapay zekanın yazdığı metindir; ekranda ayrıca belirtilir.
 *
 * Halit kararı (öneri, 2026-12-01): haberler kulüp ve oyunculara bağlanır (`clubIds`,
 * `playerIds`); akış "Kulübüm" ve türe göre süzülebilir.
 */

export const NEWS_KINDS = [
  "matchReport",
  "headline",
  "transferRumor",
  "interview",
  "milestone",
  "announcement",
  "trollReply",
  "seal",
  "matchFixing",
] as const;
export const NewsKindSchema = z.enum(NEWS_KINDS);
export type NewsKind = z.infer<typeof NewsKindSchema>;

export const NEWS_KIND_LABELS: Record<NewsKind, string> = {
  matchReport: "Maç raporu",
  headline: "Manşet",
  transferRumor: "Dedikodu",
  interview: "Röportaj",
  milestone: "Dönüm noktası",
  announcement: "Duyuru",
  trollReply: "Troll köşesi",
  seal: "Günün mührü",
  matchFixing: "Şike",
};

export const NewsItemSchema = z
  .object({
    id: IdSchema,
    kind: NewsKindSchema,
    title: z.string().min(1).max(200),
    body: z.string().max(4000),
    publishedAt: IsoDateTimeSchema,
    /** Yazarın görünen adı (ör. "Spiker Rıza" ya da "Lig yönetimi"). */
    author: z.string().min(1),
    source: z.enum(["ai", "system"]),
    fixtureId: IdSchema.nullable(),
    clubIds: z.array(IdSchema),
    playerIds: z.array(IdSchema),
    /**
     * Yalan haber (kara market trolü), açıklandıktan sonra: "YALAN HABER, X yaptırdı".
     * Açıklanana kadar alan hiç gönderilmez; haber gerçek gibi durur. Anonimse `authorName` null.
     */
    fake: z.object({ authorName: z.string().nullable() }).strict().optional(),
  })
  .strict();
export type NewsItem = z.infer<typeof NewsItemSchema>;

export const NEWS_PAGE_SIZE = 20;

export const NewsQuerySchema = z
  .object({
    /** Önceki sayfanın `nextCursor`'ı (bu haberden eskiler). */
    cursor: IdSchema.optional(),
    clubId: IdSchema.optional(),
    kind: NewsKindSchema.optional(),
    /** Bir maçın haberleri (ör. maç sayfasında spikerin maç raporu). İsteğe bağlı, geriye uyumlu. */
    fixtureId: IdSchema.optional(),
  })
  .strict();
export type NewsQuery = z.infer<typeof NewsQuerySchema>;

export const NewsPageSchema = z
  .object({
    items: z.array(NewsItemSchema),
    nextCursor: IdSchema.nullable(),
  })
  .strict();
export type NewsPage = z.infer<typeof NewsPageSchema>;
