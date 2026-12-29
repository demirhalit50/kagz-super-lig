import { z } from "zod";
import { ADMIN_REASON_MAX, ADMIN_REASON_MIN } from "./admin";
import { IdSchema, IsoDateTimeSchema } from "./common";

/**
 * Oyun içi sesli odalar (GAME_DESIGN › Sesli lobiler, Halit kararı 2026-12-01). Ses kendi
 * sunucumuzda çalışan LiveKit'ten geçer; ses kaydı yoktur.
 * - **Lig odası** her zaman açıktır, bütün lig üyeleri konuşur.
 * - **Maç odası** her maç için: maçtan `voice.matchRoomOpenMinutes` (15) dk önce açılır, maç
 *   bittikten `voice.matchRoomCloseMinutes` (15) dk sonra kapanır. İki menajer konuşur, diğer
 *   üyeler dinler (LiveKit token'ında `canPublish: false`).
 * - Odaya mikrofon kapalı girilir; istemci aç-kapa düğmesiyle açar.
 * - Herkes başkasını yalnızca kendisi için sessize alabilir (istemcide). Admin birini odadan
 *   çıkarabilir: işlem kaydına `voice.kick` düşer, kişi `voice.kickMinutes` (60) dk o odaya
 *   giremez.
 * - Ekran paylaşımı (kullanıcı isteği 2026-12-20): konuşabilen herkes bilgisayardan ekranını
 *   paylaşır (yalnızca görüntü, ses yok; LiveKit token'ında `canPublishSources` mikrofon + ekran).
 *   Odada aynı anda tek paylaşım olur (istemci). Admin paylaşımı gerekçeyle durdurur: işlem
 *   kaydına `voice.stopShare` düşer, kişi o bağlantıda yeniden paylaşamaz.
 *
 * LiveKit API anahtarı ve gizli anahtarı yalnızca sunucuda kalır; istemci yalnızca kısa ömürlü
 * oda token'ı ve sunucunun verdiği adresi alır.
 */

export const VOICE_ROOM_KINDS = ["league", "match"] as const;
export const VoiceRoomKindSchema = z.enum(VOICE_ROOM_KINDS);
export type VoiceRoomKind = z.infer<typeof VoiceRoomKindSchema>;

export const LEAGUE_VOICE_ROOM_ID = "league";
/** Maç odasının kimliği. */
export const matchVoiceRoomId = (fixtureId: string) => `match-${fixtureId}`;

export const VoiceRoomSchema = z
  .object({
    id: IdSchema,
    kind: VoiceRoomKindSchema,
    /** Maç odasında maç ve takımlar; lig odasında null. */
    fixtureId: IdSchema.nullable(),
    homeClubId: IdSchema.nullable(),
    awayClubId: IdSchema.nullable(),
    /** Maç odasının açılış ve kapanış anı (lig odasında null). */
    opensAt: IsoDateTimeSchema.nullable(),
    closesAt: IsoDateTimeSchema.nullable(),
    open: z.boolean(),
    /** Bu kullanıcı bu odada konuşabilir mi (maç odasında yalnızca iki menajer). */
    canSpeak: z.boolean(),
    /** Şu an odadaki kişi sayısı. */
    participantCount: z.number().int().min(0),
  })
  .strict();
export type VoiceRoom = z.infer<typeof VoiceRoomSchema>;

/** Lig odası, açık maç odaları ve 24 saat içinde açılacak maç odaları. */
export const VoiceRoomsSchema = z.array(VoiceRoomSchema).max(100);

/** Yalnızca kulüp ve geçen dakika paylaşılır. İlk etkinliğe kadar süre bilinmez. */
export const ManagerActivitySchema = z.array(
  z
    .object({
      clubId: IdSchema,
      /** Hiç girmediyse ya da gizlediyse null. */
      minutesAgo: z.number().int().nonnegative().nullable(),
      /** Yalnızca kendi satırında dolu: son görülmeni gizledin. Başkasının gizlediği söylenmez. */
      hidden: z.boolean(),
    })
    .strict(),
);

/** Kendi son görülmesini gizler ya da yeniden gösterir. */
export const SetLastSeenHiddenBodySchema = z.object({ hidden: z.boolean() }).strict();

export const VoiceTokenSchema = z
  .object({
    roomId: IdSchema,
    /** LiveKit sunucu adresi (wss://…); sunucunun ayarından gelir, istemciye gömülmez. */
    url: z.string().min(1),
    /** Kısa ömürlü LiveKit erişim token'ı (JWT). */
    token: z.string().min(1),
    /** LiveKit katılımcı kimliği = kullanıcı id'si; adı = görünen ad. */
    identity: IdSchema,
    canSpeak: z.boolean(),
    expiresAt: IsoDateTimeSchema,
  })
  .strict();
export type VoiceToken = z.infer<typeof VoiceTokenSchema>;

export const AdminVoiceKickBodySchema = z
  .object({
    userId: IdSchema,
    reason: z.string().trim().min(ADMIN_REASON_MIN).max(ADMIN_REASON_MAX),
  })
  .strict();
export type AdminVoiceKickBody = z.infer<typeof AdminVoiceKickBodySchema>;

/** Admin ekran paylaşımını durdurur: kimin paylaşımı ve gerekçe (çıkarmayla aynı gövde). */
export const AdminVoiceStopShareBodySchema = AdminVoiceKickBodySchema;
export type AdminVoiceStopShareBody = z.infer<typeof AdminVoiceStopShareBodySchema>;

/** Token: 409 `room_closed`, 403 `voice_kicked`, 404 `not_found`. Çıkarma: 404 `not_found`. */
export const VOICE_ERROR_CODES = ["room_closed", "voice_kicked", "not_found"] as const;
