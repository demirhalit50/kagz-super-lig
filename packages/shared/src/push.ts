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
 * Mesaj kutusuna düşen her mesaj telefona da gider (`PUSH_TOPIC_OF_INBOX`; kullanıcı isteği,
 * 2026-12-08). Maça kala, ses odası, Salı Turnuvası kayıt hatırlatması ve transfer dalgası bitiyor
 * (`transferWindow`; kulübü olan herkese, 2026-12-09) yalnızca telefona gider. Kişi başına saatte en
 * çok `push.maxPerHour`. Gece (lig saatiyle, sessiz saat) yalnızca maç bildirimi gider; gece düşen
 * mesajın bildirimi sessiz saat bitince gider (ses odası, turnuva ve dalga bildirimi bayatlayacağı
 * için gitmez).
 */
export const PUSH_TOPICS = [
  "match",
  "tactic",
  "outbid",
  "transferWindow",
  "squad",
  "trade",
  "friendly",
  "training",
  "report",
  "voice",
  "troll",
  "announcement",
  "tournament",
  "feedComment",
] as const;
export const PushTopicSchema = z.enum(PUSH_TOPICS);
export type PushTopic = z.infer<typeof PushTopicSchema>;

/**
 * Mesaj kutusu türünden bildirim türü: her tür telefona gider (kullanıcı isteği, 2026-12-08).
 * Yeni mesaj kutusu türü buraya eklenmeden derlenmez.
 */
export const PUSH_TOPIC_OF_INBOX: Record<InboxTopic, PushTopic> = {
  tactic: "tactic",
  outbid: "outbid",
  transferWindow: "transferWindow",
  announcement: "announcement",
  squad: "squad",
  training: "training",
  trade: "trade",
  friendly: "friendly",
  report: "report",
  troll: "troll",
  trolled: "troll",
  // Kırmızı bülten duyurularla aynı ayarla gider (yalnızca adminlere ve iddia edene yazılır).
  matchFixing: "announcement",
  feedComment: "feedComment",
};

/** Hesabım'daki başlık ve açıklama. */
export const PUSH_TOPIC_LABELS: Record<PushTopic, { title: string; description: string }> = {
  match: { title: "Maç başlıyor", description: "Maçına az kala (gece de gelir)" },
  tactic: {
    title: "Taktik hatırlatması",
    description: "Maçtan önce o maç için taktik kaydetmediysen",
  },
  outbid: {
    title: "Teklifin geçildi",
    description: "Açık artırmada önde olduğun teklifi biri geçince",
  },
  transferWindow: {
    title: "Transfer dönemi",
    description: "Transfer dönemi ya da yeni dalga açılınca, dalga bitmek üzereyken",
  },
  squad: {
    title: "Kadro hareketleri",
    description:
      "Açık artırmayı kazanınca, oyuncun satılınca ya da satılmayınca, takımına oyuncu gelip gidince",
  },
  trade: {
    title: "Takas teklifleri",
    description: "Takas teklifi gelince, kabul ya da reddedilince",
  },
  friendly: {
    title: "Dostluk maçı teklifleri",
    description: "Dostluk maçı teklifi gelince, kabul ya da reddedilince",
  },
  training: {
    title: "Antrenman raporu",
    description: "Her sabah, antrenmanda gelişen oyuncuların",
  },
  report: { title: "Maç raporları", description: "Analistin maç sonu raporu hazır olunca" },
  voice: {
    title: "Ses odası",
    description: "Boş bir ses odasına (lig ya da maç odası) biri girince",
  },
  troll: { title: "Trol", description: "Kulübüne trol yapılınca ya da troll bot yazınca" },
  announcement: { title: "Duyurular", description: "Lig yönetiminin duyuruları" },
  tournament: {
    title: "Salı Turnuvası",
    description: "Turnuva kaydı kapanmadan önce, henüz katılmadıysan",
  },
  feedComment: {
    title: "Sosyal yorumları",
    description: "Kulübünle ilgili ya da yorum yazdığın paylaşıma biri yazınca",
  },
};

export const PushPreferencesSchema = z
  .object({
    match: z.boolean(),
    tactic: z.boolean(),
    outbid: z.boolean(),
    transferWindow: z.boolean(),
    squad: z.boolean(),
    trade: z.boolean(),
    friendly: z.boolean(),
    training: z.boolean(),
    report: z.boolean(),
    voice: z.boolean(),
    troll: z.boolean(),
    announcement: z.boolean(),
    tournament: z.boolean(),
    feedComment: z.boolean(),
  })
  .strict();
export type PushPreferences = z.infer<typeof PushPreferencesSchema>;

/** Bütün türler açık gelir (yeni türler de; kullanıcı isteği, 2026-12-08). */
export const DEFAULT_PUSH_PREFERENCES: PushPreferences = {
  match: true,
  tactic: true,
  outbid: true,
  transferWindow: true,
  squad: true,
  trade: true,
  friendly: true,
  training: true,
  report: true,
  voice: true,
  troll: true,
  announcement: true,
  tournament: true,
  feedComment: true,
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
