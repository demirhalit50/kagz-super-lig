import { contract } from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { writeAudit } from "../audit/audit";
import { settings } from "../db/schema";
import { HttpError, badRequest, notFound } from "../http/errors";
import { registerRoute } from "../http/route";
import { SETTINGS, isSettingKey } from "../settings/defaults";
import { getAllSettings } from "../settings/service";

/**
 * Admin uçları. Hepsi `access: "admin"` (route.ts kontrol eder) ve her DEĞİŞİKLİK
 * aynı transaction içinde audit_log'a yazılır (Değişmez kural 5).
 */
export function adminRoutes(app: FastifyInstance, { db, jobs }: AppDeps) {
  registerRoute(app, contract.adminListSettings, async () => getAllSettings(db));

  registerRoute(app, contract.adminUpdateSetting, async ({ params, body, user }) => {
    if (!isSettingKey(params.key)) throw notFound("Ayar");
    const def = SETTINGS[params.key];
    const parsed = def.schema.safeParse(body.value);
    if (!parsed.success) throw badRequest("Geçersiz ayar değeri", parsed.error.flatten());

    await db.transaction(async (tx) => {
      const [before] = await tx.select().from(settings).where(eq(settings.key, params.key));
      await tx
        .insert(settings)
        .values({ key: params.key, value: parsed.data, updatedBy: user!.id })
        .onConflictDoUpdate({
          target: settings.key,
          set: { value: parsed.data, updatedBy: user!.id, updatedAt: new Date() },
        });
      await writeAudit(tx, {
        actor: user,
        action: "settings.update",
        target: params.key,
        before: before ? before.value : { default: def.default },
        after: parsed.data,
      });
    });
    return { key: params.key, value: parsed.data, isDefault: false };
  });

  registerRoute(app, contract.adminRunMatchday, async ({ user }) => {
    if (!jobs)
      throw new HttpError(503, "scheduler_disabled", "Zamanlayıcı kapalı (ENABLE_SCHEDULER)");
    const jobId = await jobs.enqueueNow();
    await writeAudit(db, { actor: user, action: "matchday.run", target: jobId });
    return { jobId };
  });
}
