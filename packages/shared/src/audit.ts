import { z } from "zod";
import { IdSchema, IsoDateTimeSchema } from "./common";
import { SECRET_PLAYER_FIELDS } from "./player";

/**
 * Herkese açık işlem kaydı (GAME_DESIGN > Admin paneli ve güven). `audit_log` tablosunun
 * lig üyelerine gösterilen hâli: e-posta yok, kişi yalnızca görünen adıyla görünür.
 */

/**
 * Kayıttaki önceki/sonraki değerlerde asla bulunmaması gereken anahtarlar: oyuncunun gizli
 * değerleri, e-posta, davet kodu, şifre. Şema bunları içeren yanıtı reddeder; sunucu yanıtı
 * şemadan geçirdiği için sızıntı istemciye ulaşmadan hata olur.
 */
export const AUDIT_FORBIDDEN_KEYS = [
  ...SECRET_PLAYER_FIELDS,
  "email",
  "token",
  "password",
  "passwordHash",
  "tokenHash",
] as const;

const forbidden = new Set<string>(AUDIT_FORBIDDEN_KEYS);

/** Değerin herhangi bir derinliğinde yasak anahtar var mı? */
export function findForbiddenAuditKey(value: unknown): string | null {
  if (Array.isArray(value)) {
    for (const v of value) {
      const k = findForbiddenAuditKey(v);
      if (k) return k;
    }
  } else if (value !== null && typeof value === "object") {
    for (const [key, v] of Object.entries(value)) {
      if (forbidden.has(key)) return key;
      const k = findForbiddenAuditKey(v);
      if (k) return k;
    }
  }
  return null;
}

const AuditValueSchema = z
  .unknown()
  .superRefine((v, ctx) => {
    const key = findForbiddenAuditKey(v);
    if (key) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `gizli alan: ${key}` });
  })
  .nullable();

export const AuditEntrySchema = z
  .object({
    id: z.number().int().min(1),
    createdAt: IsoDateTimeSchema,
    /** İşlemi yapan. Sistem işlerinde (ör. seed, zamanlanmış maç günü) null. */
    actor: z.object({ userId: IdSchema, displayName: z.string() }).strict().nullable(),
    /** Makine adı, ör. `settings.update`. Web bilinenleri Türkçe gösterir. */
    action: z.string().min(1).max(100),
    target: z.string().nullable(),
    before: AuditValueSchema,
    after: AuditValueSchema,
  })
  .strict();
export type AuditEntry = z.infer<typeof AuditEntrySchema>;

export const AUDIT_PAGE_SIZE = 50;

export const AuditLogQuerySchema = z
  .object({
    /** Bu id'den eski kayıtlar (önceki sayfanın `nextCursor`'ı). */
    cursor: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .strict();

export const AuditLogPageSchema = z
  .object({
    /** En yeniden eskiye. */
    entries: z.array(AuditEntrySchema),
    /** Daha eski kayıt varsa sonraki isteğin `cursor`'ı, yoksa null. */
    nextCursor: z.number().int().min(1).nullable(),
  })
  .strict();
export type AuditLogPage = z.infer<typeof AuditLogPageSchema>;
