import { z } from "zod";

/**
 * E-posta tercihleri (Halit kararı, 2026-12-04; GAME_DESIGN › Teknik notlar › E-posta).
 *
 * Sunucu ligin Gmail hesabından şunları gönderir: şifre sıfırlama, davet (istenirse), hatırlatmalar
 * ve duyurular. Şifre sıfırlama ve davet dışındakileri her kullanıcı profilinden türüne göre
 * kapatabilir (`EMAIL_TOPICS`). Varsayılan: hepsi açık.
 *
 * Hatırlatmalar (`tactic`, `outbid`, `transferWindow`) birleştirilir: bir kişiye saatte en çok bir
 * hatırlatma e-postası gider, o saatte biriken hatırlatmalar aynı e-postada toplanır (Gmail'in günlük
 * gönderim sınırı). Duyurular ayrı e-postayla, hemen gider.
 *
 * - `tactic`: maçın taktik kilidinden önce kulüp o maç için taktik kaydetmediyse (son maçından beri
 *   kaydetmediyse; son kaydedilen taktik oynar). Kaç saat önce: `settings` › `email.tacticReminderHours`.
 * - `outbid`: transferde önde olduğun teklif geçilince (aynı oyuncu için bekleyen tek hatırlatma,
 *   son teklif tutarıyla).
 * - `transferWindow`: transfer dönemi açılınca ve her yeni dalgada (yalnızca kulübü olanlara).
 * - `announcement`: admin duyurusu (herkese).
 *
 * E-posta sunucuda kapalıysa (SMTP ayarlı değil) hiçbir e-posta gitmez; tercihler yine kaydedilir.
 */
export const EMAIL_TOPICS = ["tactic", "outbid", "transferWindow", "announcement"] as const;
export const EmailTopicSchema = z.enum(EMAIL_TOPICS);
export type EmailTopic = z.infer<typeof EmailTopicSchema>;

/** Profil ekranındaki başlık ve açıklama. */
export const EMAIL_TOPIC_LABELS: Record<EmailTopic, { title: string; description: string }> = {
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
};

/** Hatırlatma türleri: saatte tek e-postada birleşir. */
export const EMAIL_REMINDER_TOPICS = [
  "tactic",
  "outbid",
  "transferWindow",
] as const satisfies readonly EmailTopic[];

export const EmailPreferencesSchema = z
  .object({
    tactic: z.boolean(),
    outbid: z.boolean(),
    transferWindow: z.boolean(),
    announcement: z.boolean(),
  })
  .strict();
export type EmailPreferences = z.infer<typeof EmailPreferencesSchema>;

export const DEFAULT_EMAIL_PREFERENCES: EmailPreferences = {
  tactic: true,
  outbid: true,
  transferWindow: true,
  announcement: true,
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
