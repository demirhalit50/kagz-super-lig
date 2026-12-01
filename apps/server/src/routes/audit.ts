import { AUDIT_FORBIDDEN_KEYS, AUDIT_PAGE_SIZE, contract } from "@kagz/shared";
import { desc, eq, lt } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { auditLog, users } from "../db/schema";
import { registerRoute } from "../http/route";

const forbidden = new Set<string>(AUDIT_FORBIDDEN_KEYS);

/**
 * Kayıttaki değerden yasak anahtarları (gizli oyuncu değerleri, e-posta, kod, şifre) çıkarır.
 * Bunlar zaten yazılmamalıdır; yanıt şeması da reddeder. Burada ayıklanmaları, yanlışlıkla yazılmış
 * tek bir kaydın bütün sayfayı kullanılamaz yapmasını önler.
 */
export function redactAuditValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactAuditValue);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !forbidden.has(key))
        .map(([key, v]) => [key, redactAuditValue(v)]),
    );
  }
  return value;
}

export function auditRoutes(app: FastifyInstance, { db }: AppDeps) {
  /**
   * Herkese açık işlem kaydı (lig üyeleri): en yeniden eskiye, sayfalı. İşlemi yapan yalnızca
   * görünen adıyla döner; e-posta (`actor_email`) hiçbir zaman dönmez.
   */
  registerRoute(app, contract.getAuditLog, async ({ query }) => {
    const limit = query.limit ?? AUDIT_PAGE_SIZE;
    const rows = await db
      .select({
        id: auditLog.id,
        createdAt: auditLog.createdAt,
        actorUserId: auditLog.actorUserId,
        actorName: users.displayName,
        action: auditLog.action,
        target: auditLog.target,
        before: auditLog.before,
        after: auditLog.after,
      })
      .from(auditLog)
      .leftJoin(users, eq(users.id, auditLog.actorUserId))
      .where(query.cursor === undefined ? undefined : lt(auditLog.id, query.cursor))
      .orderBy(desc(auditLog.id))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    return {
      entries: page.map((r) => ({
        id: r.id,
        createdAt: r.createdAt.toISOString(),
        actor:
          r.actorUserId && r.actorName ? { userId: r.actorUserId, displayName: r.actorName } : null,
        action: r.action,
        target: r.target,
        before: redactAuditValue(r.before),
        after: redactAuditValue(r.after),
      })),
      nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
    };
  });
}
