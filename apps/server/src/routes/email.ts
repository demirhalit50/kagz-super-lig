import { contract, type EmailPreferences } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { emailPreferences } from "../db/schema";
import { registerRoute } from "../http/route";
import { appMailer } from "../mail/mailer";
import { preferencesOf } from "../mail/notifications";

/**
 * Kişinin e-posta tercihleri (GAME_DESIGN › Teknik notlar › E-posta; shared `email.ts`). Kişinin
 * kendi ayarı: işlem kaydı yok.
 */
export function emailRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const clock = () => deps.now?.() ?? new Date();
  const enabled = appMailer(deps) !== null;

  const settingsOf = async (user: { id: string; email: string }) => ({
    enabled,
    email: user.email,
    preferences: (await preferencesOf(db, [user.id])).get(user.id)!,
  });

  registerRoute(app, contract.getEmailSettings, async ({ user }) => settingsOf(user!));

  registerRoute(app, contract.updateEmailPreferences, async ({ body, user }) => {
    const current = (await preferencesOf(db, [user!.id])).get(user!.id)!;
    const next: EmailPreferences = { ...current, ...body };
    await db
      .insert(emailPreferences)
      .values({ userId: user!.id, ...next, updatedAt: clock() })
      .onConflictDoUpdate({
        target: emailPreferences.userId,
        set: { ...next, updatedAt: clock() },
      });
    return settingsOf(user!);
  });
}
