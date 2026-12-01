/**
 * Adminin iki faktörlü doğrulama kurulumunu sıfırlar (telefon kaybı, SESSION_SECRET değişimi):
 *
 *   pnpm --filter @kagz/server totp:reset <e-posta>
 *
 * Yalnızca sunucuya erişimi olan kişi çalıştırabilir. Kullanıcının açık oturumlarındaki doğrulama
 * da düşer; admin bir sonraki girişte kurulumu yeniden yapar. İşlem `audit_log`'a yazılır.
 */
import { eq } from "drizzle-orm";
import { writeAudit } from "./audit/audit";
import { loadConfig } from "./config";
import { createDb } from "./db/client";
import { sessions, users } from "./db/schema";

const email = process.argv[2]?.toLowerCase();
if (!email) {
  console.error("Kullanım: pnpm --filter @kagz/server totp:reset <e-posta>");
  process.exit(2);
}

const config = loadConfig();
const { db, close } = createDb(config.DATABASE_URL);
try {
  const done = await db.transaction(async (tx) => {
    const [user] = await tx
      .update(users)
      .set({ totpSecret: null, totpPendingSecret: null, totpLastStep: null })
      .where(eq(users.email, email))
      .returning({ id: users.id });
    if (!user) return false;
    await tx.update(sessions).set({ totpVerifiedAt: null }).where(eq(sessions.userId, user.id));
    await writeAudit(tx, { actor: null, action: "totp.reset", target: user.id });
    return true;
  });
  if (done) console.log(`İki faktörlü doğrulama sıfırlandı: ${email}`);
  else {
    console.error(`Kullanıcı bulunamadı: ${email}`);
    process.exitCode = 1;
  }
} finally {
  await close();
}
