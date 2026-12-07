import { z } from "zod";
import { IsoDateTimeSchema } from "./common";
import { EmailTopicSchema } from "./email";

/**
 * Mesaj kutusu (kullanıcı isteği, 2026-12-07; GAME_DESIGN › Teknik notlar › Mesaj kutusu).
 *
 * Her kullanıcının kendi mesaj kutusu vardır. Takıma gelen ve giden oyuncular, günlük antrenman
 * raporu, takas ve dostluk maçı teklifleri, transfer hatırlatmaları, analistin maç raporu ve
 * duyurular buraya düşer. Aynı mesaj e-postayla da gider; e-postayı türüne göre profilden kapatmak
 * mesaj kutusunu etkilemez. Mesajlar `settings` › `inbox.keepDays` gün sonra silinir.
 *
 * Türler e-postanınkilerle aynıdır (`EMAIL_TOPICS`).
 */
export const InboxMessageSchema = z
  .object({
    id: z.string().regex(/^\d+$/),
    topic: EmailTopicSchema,
    title: z.string(),
    body: z.string(),
    /** Sitede ilgili sayfa (ör. `/training`); yoksa null. */
    path: z.string().nullable(),
    createdAt: IsoDateTimeSchema,
    read: z.boolean(),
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

/** Mesaj kutusundaki tür etiketleri (kısa). */
export const INBOX_TOPIC_LABELS: Record<z.infer<typeof EmailTopicSchema>, string> = {
  tactic: "Taktik",
  outbid: "Transfer",
  transferWindow: "Transfer",
  announcement: "Duyuru",
  squad: "Kadro",
  training: "Antrenman",
  trade: "Takas",
  friendly: "Dostluk",
  report: "Rapor",
};
