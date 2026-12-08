import { contract, type PushPreferences } from "@kagz/shared";
import { and, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { pushPreferences, pushSubscriptions } from "../db/schema";
import { HttpError, badRequest } from "../http/errors";
import { registerRoute } from "../http/route";
import { pushPreferencesOf } from "../push/notify";
import { appPushSender, isPushEndpoint } from "../push/sender";

/**
 * Telefon bildirimi (GAME_DESIGN › Teknik notlar › Telefon bildirimi; shared `push.ts`): kişinin
 * cihazları ve tür tercihleri. Kişinin kendi ayarı: işlem kaydı yok. Cihaz adresi yalnızca bilinen
 * bildirim servislerinden kabul edilir (`isPushEndpoint`).
 */
export function pushRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const clock = () => deps.now?.() ?? new Date();
  const sender = appPushSender(deps);

  const settingsOf = async (userId: string) => {
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId));
    return {
      enabled: sender !== null,
      publicKey: sender?.publicKey ?? null,
      devices: row?.n ?? 0,
      preferences: (await pushPreferencesOf(db, [userId])).get(userId)!,
    };
  };

  registerRoute(app, contract.getPushSettings, async ({ user }) => settingsOf(user!.id));

  registerRoute(app, contract.updatePushPreferences, async ({ body, user }) => {
    const current = (await pushPreferencesOf(db, [user!.id])).get(user!.id)!;
    const next: PushPreferences = { ...current, ...body };
    await db
      .insert(pushPreferences)
      .values({ userId: user!.id, ...next, updatedAt: clock() })
      .onConflictDoUpdate({
        target: pushPreferences.userId,
        set: { ...next, updatedAt: clock() },
      });
    return settingsOf(user!.id);
  });

  registerRoute(app, contract.addPushDevice, async ({ body, user }) => {
    if (!sender) throw new HttpError(503, "push_disabled", "Lig şu an bildirim göndermiyor");
    if (!isPushEndpoint(body.endpoint))
      throw badRequest("Bu tarayıcının bildirim adresi tanınmadı");
    const device = { userId: user!.id, p256dh: body.keys.p256dh, auth: body.keys.auth };
    await db
      .insert(pushSubscriptions)
      .values({ endpoint: body.endpoint, ...device, createdAt: clock() })
      .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: device });
    return settingsOf(user!.id);
  });

  registerRoute(app, contract.removePushDevice, async ({ body, user }) => {
    await db
      .delete(pushSubscriptions)
      .where(
        and(eq(pushSubscriptions.userId, user!.id), eq(pushSubscriptions.endpoint, body.endpoint)),
      );
    return settingsOf(user!.id);
  });
}
