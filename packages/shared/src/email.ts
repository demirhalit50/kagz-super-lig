import { z } from "zod";

/**
 * E-posta tercihleri (Halit kararı, 2026-12-04; GAME_DESIGN › Teknik notlar › E-posta).
 *
 * Sunucu ligin Gmail hesabından şunları gönderir: şifre sıfırlama, davet (istenirse), hatırlatmalar
 * ve duyurular. Şifre sıfırlama ve davet dışındakileri her kullanıcı profilinden türüne göre
 * kapatabilir (`EMAIL_TOPICS`). Varsayılan: hepsi açık.
 *
 * Duyuru dışındaki türler (hatırlatmalar ve bildirimler) birleştirilir: bir kişiye saatte en çok bir
 * e-posta gider, o saatte biriken her şey aynı e-postada toplanır (Gmail'in günlük gönderim sınırı).
 * Duyurular ayrı e-postayla, hemen gider. Her e-posta menajerin mesaj kutusuna da düşer (bkz.
 * `inbox.ts`); tercih yalnızca e-postayı kapatır, mesaj kutusu her zaman dolar.
 *
 * - `tactic`: maçın taktik kilidinden önce kulüp o maç için taktik kaydetmediyse (son maçından beri
 *   kaydetmediyse; son kaydedilen taktik oynar). Kaç saat önce: `settings` › `email.tacticReminderHours`.
 * - `outbid`: transferde önde olduğun teklif geçilince (aynı oyuncu için bekleyen tek hatırlatma,
 *   son teklif tutarıyla).
 * - `transferWindow`: transfer dönemi açılınca ve her yeni dalgada (yalnızca kulübü olanlara).
 * - `announcement`: admin duyurusu (herkese).
 * - `squad`: takıma gelen ya da giden oyuncu (açık artırma, takas, lige satış, serbest bırakma) ve
 *   süre isteyen oyuncu (GAME_DESIGN › Süre isteyen oyuncu).
 * - `training`: günlük antrenman raporu (gelişen oyuncular).
 * - `trade`: takas teklifi geldi, kabul ya da reddedildi.
 * - `friendly`: dostluk maçı teklifi geldi, kabul ya da reddedildi.
 * - `report`: analistin maç sonu raporu hazır.
 *
 * E-posta sunucuda kapalıysa (SMTP ayarlı değil) hiçbir e-posta gitmez; tercihler yine kaydedilir.
 */
export const EMAIL_TOPICS = [
  "match",
  "tactic",
  "outbid",
  "transferWindow",
  "announcement",
  "squad",
  "training",
  "trade",
  "friendly",
  "report",
] as const;
export const EmailTopicSchema = z.enum(EMAIL_TOPICS);
export type EmailTopic = z.infer<typeof EmailTopicSchema>;

/**
 * Mesaj kutusuna da düşen e-posta türleri: "maç başlıyor" (`match`) yalnızca e-postayla gider,
 * çünkü telefona aynı haber ayrıca gider ve maç başlayınca mesaj bayatlar.
 */
export const INBOX_EMAIL_TOPICS = [
  "tactic",
  "outbid",
  "transferWindow",
  "announcement",
  "squad",
  "training",
  "trade",
  "friendly",
  "report",
] as const satisfies readonly EmailTopic[];

/** Profil ekranındaki başlık ve açıklama. */
export const EMAIL_TOPIC_LABELS: Record<EmailTopic, { title: string; description: string }> = {
  match: {
    title: "Maç başlıyor",
    description: "Maçına az kala, hemen gider (saatlik e-postayı beklemez)",
  },
  tactic: {
    title: "Taktik hatırlatması",
    description: "Maçtan önce o maç için taktik kaydetmediysen",
  },
  outbid: {
    title: "Teklifin geçildi",
    description: "Transferde önde olduğun teklifi biri geçince",
  },
  transferWindow: {
    title: "Transfer dönemi",
    description: "Transfer dönemi ya da yeni dalga açılınca",
  },
  announcement: { title: "Duyurular", description: "Lig yönetiminin duyuruları" },
  squad: {
    title: "Kadro hareketleri",
    description:
      "Takımına oyuncu gelince, takımından oyuncu gidince ya da bir oyuncun süre isteyince",
  },
  training: {
    title: "Antrenman raporu",
    description: "Her sabah, antrenmanda gelişen oyuncuların",
  },
  trade: {
    title: "Takas teklifleri",
    description: "Takas teklifi gelince, kabul ya da reddedilince",
  },
  friendly: {
    title: "Dostluk maçı teklifleri",
    description: "Dostluk maçı teklifi gelince, kabul ya da reddedilince",
  },
  report: { title: "Maç raporları", description: "Analistin maç sonu raporu hazır olunca" },
};

/**
 * Birleşen türler (duyuru ve maç başlıyor dışındaki her şey): saatte tek e-postada toplanır.
 * Duyuru ve "maç başlıyor" ayrı e-postayla hemen gider.
 */
export const EMAIL_REMINDER_TOPICS = [
  "tactic",
  "outbid",
  "transferWindow",
  "squad",
  "training",
  "trade",
  "friendly",
  "report",
] as const satisfies readonly EmailTopic[];

export const EmailPreferencesSchema = z
  .object({
    match: z.boolean(),
    tactic: z.boolean(),
    outbid: z.boolean(),
    transferWindow: z.boolean(),
    announcement: z.boolean(),
    squad: z.boolean(),
    training: z.boolean(),
    trade: z.boolean(),
    friendly: z.boolean(),
    report: z.boolean(),
  })
  .strict();
export type EmailPreferences = z.infer<typeof EmailPreferencesSchema>;

export const DEFAULT_EMAIL_PREFERENCES: EmailPreferences = {
  match: true,
  tactic: true,
  outbid: true,
  transferWindow: true,
  announcement: true,
  squad: true,
  training: true,
  trade: true,
  friendly: true,
  report: true,
};

/** Kullanıcının e-posta ayarları (`getEmailSettings`). */
export const EmailSettingsSchema = z
  .object({
    /** Sunucuda e-posta açık mı (SMTP ayarlı); kapalıysa hiçbir e-posta gitmez. */
    enabled: z.boolean(),
    /** E-postaların gittiği adres (kişinin kendi hesabı). */
    email: z.string().email(),
    preferences: EmailPreferencesSchema,
  })
  .strict();
export type EmailSettings = z.infer<typeof EmailSettingsSchema>;

/** Yalnızca gönderilen türler değişir. */
export const UpdateEmailPreferencesBodySchema = EmailPreferencesSchema.partial().strict();
export type UpdateEmailPreferencesBody = z.infer<typeof UpdateEmailPreferencesBodySchema>;
