import { z } from "zod";

export const IdSchema = z.string().min(1).max(64);
export type Id = z.infer<typeof IdSchema>;

/** ISO 8601 tarih-saat metni. */
export const IsoDateTimeSchema = z.string().datetime({ offset: true });

export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

export const OkSchema = z.object({ ok: z.literal(true) });

export const USER_ROLES = ["player", "admin"] as const;
export const UserRoleSchema = z.enum(USER_ROLES);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const UserSchema = z
  .object({
    id: IdSchema,
    email: z.string().email(),
    displayName: z.string(),
    role: UserRoleSchema,
    clubId: IdSchema.nullable(),
    /**
     * Yalnızca adminlerde: iki faktörlü doğrulamanın durumu (bkz. `totp.ts`). `enabled`: kurulum
     * yapılmış mı; `verified`: bu oturumda admin uçları açık mı.
     */
    totp: z.object({ enabled: z.boolean(), verified: z.boolean() }).strict().optional(),
  })
  .strict();
export type User = z.infer<typeof UserSchema>;
