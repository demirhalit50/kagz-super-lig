import { z } from "zod";
import type { InboxTopic } from "./inbox";

/**
 * Telefon bildirimi (Web Push; kullanıcı isteği, 2026-12-07; GAME_DESIGN › Teknik notlar › Telefon
 * bildirimi).
 *
 * Uygulama (PWA) tarayıcının bildirim sistemiyle telefona ve masaüstüne bildirim gönderir. Anahtarlar
 * yalnızca sunucunun ortam değişkenlerindedir (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`); tanımlı
 * değilse bildirim kapalıdır (`enabled: false`). Genel anahtar (public key) gizli değildir:
 * tarayıcının cihazı kaydedebilmesi için istemciye gider.
 *
 * Kişi her cihazı Hesabım'dan ayrı açar ve kapatır; tür tercihleri kişiye aittir (bütün cihazlar).
 * Bildirimler mesaj kutusuna düşen mesajlardan çıkar (`PUSH_TOPIC_OF_INBOX`); maça kala bildirimi
 * yalnızca telefona gider. Kişi başına saatte en çok `push.rules.maxPerHour`; gece (lig saatiyle)
 * yalnızca maç bildirimi gider.
 */
export const PUSH_TOPICS = [
  "match",
  "outbid",
  "trade",
  "friendly",
  "troll",
  "announcement",
] as const;
export const PushTopicSchema = z.enum(PUSH_TOPICS);
export type PushTopic = z.infer<typeof PushTopicSchema>;

/** Mesaj kutusu türünden bildirim türü; listede olmayan tür telefona gitmez. */
export const PUSH_TOPIC_OF_INBOX: Partial<Record<InboxTopic, PushTopic>> = {
  outbid: "outbid",
  trade: "trade",
  friendly: "friendly",
  troll: "troll",
  trolled: "troll",
  announcement: "announcement",
};

/** Hesabım'daki başlık ve açıklama. */
export const PUSH_TOPIC_LABELS: Record<PushTopic, { title: string; description: string }> = {
  match: { title: "Maç başlıyor", description: "Maçına az kala (gece de gelir)" },
  outbid: {
    title: "Teklifin geçildi",
    description: "Açık artırmada önde olduğun teklifi biri geçince",
  },
  trade: {
    title: "Takas teklifleri",
    description: "Takas teklifi gelince, kabul ya da reddedilince",
  },
  friendly: {
    title: "Dostluk maçı teklifleri",
    description: "Dostluk maçı teklifi gelince, kabul ya da reddedilince",
  },
  troll: { title: "Trol", description: "Kulübüne trol yapılınca ya da troll bot yazınca" },
  announcement: { title: "Duyurular", description: "Lig yönetiminin duyuruları" },
};

export const PushPreferencesSchema = z
  .object({
    match: z.boolean(),
    outbid: z.boolean(),
    trade: z.boolean(),
    friendly: z.boolean(),
    troll: z.boolean(),
    announcement: z.boolean(),
  })
  .strict();
export type PushPreferences = z.infer<typeof PushPreferencesSchema>;

export const DEFAULT_PUSH_PREFERENCES: PushPreferences = {
  match: true,
  outbid: true,
  trade: true,
  friendly: true,
  troll: true,
  announcement: true,
};

/** Kişinin bildirim ayarları (`getPushSettings`). */
export const PushSettingsSchema = z
  .object({
    /** Sunucuda bildirim açık mı (anahtarlar tanımlı); kapalıysa cihaz kaydedilemez. */
    enabled: z.boolean(),
    /** Tarayıcının cihazı kaydetmesi için sunucunun genel anahtarı; kapalıysa null. */
    publicKey: z.string().nullable(),
    /** Kişinin kayıtlı cihaz sayısı. */
    devices: z.number().int().min(0),
    preferences: PushPreferencesSchema,
  })
  .strict();
export type PushSettings = z.infer<typeof PushSettingsSchema>;

/** Yalnızca gönderilen türler değişir. */
export const UpdatePushPreferencesBodySchema = PushPreferencesSchema.partial().strict();
export type UpdatePushPreferencesBody = z.infer<typeof UpdatePushPreferencesBodySchema>;

const PUSH_ENDPOINT_MAX = 1000;
const PushEndpointSchema = z
  .string()
  .max(PUSH_ENDPOINT_MAX)
  .url()
  .refine((u) => u.startsWith("https://"), "Geçersiz cihaz adresi");

/** Tarayıcının verdiği cihaz kaydı (`PushSubscription.toJSON()`'ın gerekli alanları). */
export const PushDeviceBodySchema = z
  .object({
    endpoint: PushEndpointSchema,
    keys: z
      .object({
        p256dh: z.string().min(1).max(200),
        auth: z.string().min(1).max(100),
      })
      .strip(),
  })
  .strip();
export type PushDeviceBody = z.infer<typeof PushDeviceBodySchema>;

/** Bu cihazın kaydını sil. */
export const RemovePushDeviceBodySchema = z.object({ endpoint: PushEndpointSchema }).strict();
export type RemovePushDeviceBody = z.infer<typeof RemovePushDeviceBodySchema>;

/** Bildirimin içi (service worker okur): başlık, metin, dokununca açılacak sayfa. */
export const PushPayloadSchema = z
  .object({
    title: z.string(),
    body: z.string(),
    path: z.string(),
    tag: z.string(),
  })
  .strict();
export type PushPayload = z.infer<typeof PushPayloadSchema>;
