import { z } from "zod";
import { IsoDateTimeSchema } from "./common";
import { INBOX_EMAIL_TOPICS } from "./email";

/**
 * Mesaj kutusu (kullanıcı isteği, 2026-12-07; GAME_DESIGN › Teknik notlar › Mesaj kutusu).
 *
 * Her kullanıcının kendi mesaj kutusu vardır. Takıma gelen ve giden oyuncular, günlük antrenman
 * raporu, takas ve dostluk maçı teklifleri, transfer hatırlatmaları, analistin maç raporu ve
 * duyurular buraya düşer. Aynı mesaj e-postayla da gider; e-postayı türüne göre profilden kapatmak
 * mesaj kutusunu etkilemez. Mesajlar `settings` › `inbox.keepDays` gün sonra silinir.
 *
 * Türler e-postanınkilerle aynıdır (`INBOX_EMAIL_TOPICS`; yalnızca e-postayla giden "maç başlıyor"
 * hariç); `troll` ve `trolled` e-postayla gitmez.
 *
 * Kara market trolü (`topic: "trolled"`): kulübüne trol yapılınca menajerine haber verilir (yapanın
 * adı yazılmaz; ayna trolü döndürürse yapana yazılır).
 *
 * Troll bot (GAME_DESIGN › Yapay zeka spiker › Troll bot; Halit kararı, 2026-12-07): ligin troll
 * botu menajere kişiye özel dalga geçen mesajlar yazar (`topic: "troll"`). Menajer her birine bir
 * kez cevap yazabilir (`replyable`); cevap bir olasılıkla haber akışında "Troll köşesi" haberinde
 * alıntılanır.
 */
/**
 * Kırmızı bülten (`topic: "matchFixing"`; GAME_DESIGN › Şike tespiti): şüphe puanı eşiği geçen maç
 * ve şike iddiası yalnızca adminlere yazılır; iddia eden menajere kararı da bu türle gider.
 *
 * Sosyal akış yorumu (`topic: "feedComment"`; Burak isteği, 2026-12-24): kulübünle ilgili ya da yorum
 * yazdığın paylaşıma biri yorum yazınca. Aynı paylaşımın mesajları birleşir; e-postayla gitmez.
 */
export const INBOX_TOPICS = [
  ...INBOX_EMAIL_TOPICS,
  "troll",
  "trolled",
  "matchFixing",
  "feedComment",
] as const;
export const InboxTopicSchema = z.enum(INBOX_TOPICS);
export type InboxTopic = z.infer<typeof InboxTopicSchema>;

export const InboxMessageSchema = z
  .object({
    id: z.string().regex(/^\d+$/),
    topic: InboxTopicSchema,
    title: z.string(),
    body: z.string(),
    /** Sitede ilgili sayfa (ör. `/training`); yoksa null. */
    path: z.string().nullable(),
    createdAt: IsoDateTimeSchema,
    read: z.boolean(),
    /** Troll botun mesajı: cevap yazılabilir mi (henüz cevaplanmadı ve süresi geçmedi). */
    replyable: z.boolean().optional(),
    /** Menajerin bu mesaja yazdığı cevap; yoksa yok ya da null. */
    reply: z.string().nullable().optional(),
  })
  .strict();
export type InboxMessage = z.infer<typeof InboxMessageSchema>;

/** Son mesajlar (yeniden eskiye, en çok `INBOX_LIMIT`) ve okunmamış sayısı. */
export const InboxSchema = z
  .object({
    messages: z.array(InboxMessageSchema),
    unread: z.number().int().min(0),
  })
  .strict();
export type Inbox = z.infer<typeof InboxSchema>;

export const INBOX_LIMIT = 100;

/** Üst menüdeki zarf için yalnızca okunmamış sayısı. */
export const InboxUnreadSchema = z.object({ unread: z.number().int().min(0) }).strict();
export type InboxUnread = z.infer<typeof InboxUnreadSchema>;

/** Okundu işaretle: `ids` verilmezse hepsi. */
export const MarkInboxReadBodySchema = z
  .object({ ids: z.array(z.string().regex(/^\d+$/)).max(INBOX_LIMIT).optional() })
  .strict();
export type MarkInboxReadBody = z.infer<typeof MarkInboxReadBodySchema>;

/**
 * Mesaj sil (kullanıcı isteği, 2026-12-08): `ids` seçilen mesajlar ya da `read: true` okunmuş
 * mesajların hepsi (ikisinden yalnızca biri). Kişi yalnızca kendi mesajını siler; silinen mesaj
 * geri gelmez. Silinmeyenler de `inbox.keepDays` gün sonra kendiliğinden silinir.
 */
export const DeleteInboxBodySchema = z
  .object({
    ids: z.array(z.string().regex(/^\d+$/)).min(1).max(INBOX_LIMIT).optional(),
    read: z.literal(true).optional(),
  })
  .strict()
  .refine((b) => (b.ids === undefined) !== (b.read === undefined), {
    message: "Ya ids ya da read: true",
  });
export type DeleteInboxBody = z.infer<typeof DeleteInboxBodySchema>;

/** Troll bota yazılan cevabın en uzun hali (karakter). */
export const TROLL_REPLY_MAX = 500;

/** Troll botun mesajına cevap (`POST /me/inbox/:id/reply`). */
export const InboxReplyBodySchema = z
  .object({ text: z.string().trim().min(1).max(TROLL_REPLY_MAX) })
  .strict();
export type InboxReplyBody = z.infer<typeof InboxReplyBodySchema>;

export const InboxMessageParamsSchema = z.object({ id: z.string().regex(/^\d+$/) }).strict();

/** Mesaj kutusundaki tür etiketleri (kısa). */
export const INBOX_TOPIC_LABELS: Record<InboxTopic, string> = {
  tactic: "Taktik",
  outbid: "Transfer",
  transferWindow: "Transfer",
  announcement: "Duyuru",
  squad: "Kadro",
  training: "Antrenman",
  trade: "Takas",
  friendly: "Dostluk",
  report: "Rapor",
  troll: "Troll",
  trolled: "Trol",
  matchFixing: "Kırmızı bülten",
  feedComment: "Sosyal",
};
