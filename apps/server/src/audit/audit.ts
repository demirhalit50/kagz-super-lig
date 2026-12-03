import type { User } from "@kagz/shared";
import type { Db } from "../db/client";
import { auditLog } from "../db/schema";

/**
 * Denetim kaydı yazar (Değişmez kural 5). Her admin işlemi bunu çağırmalıdır.
 * Tablo append-only'dir; bu modül yalnızca INSERT yapar.
 */
export async function writeAudit(
  db: Pick<Db, "insert">,
  entry: {
    /** E-postasız (`email` yok) aktör de olur: kayda yalnızca kullanıcı id'si yazılır. */
    actor: (Pick<User, "id"> & { email?: string | null }) | null;
    action: string;
    target?: string | null;
    before?: unknown;
    after?: unknown;
  },
) {
  await db.insert(auditLog).values({
    actorUserId: entry.actor?.id ?? null,
    actorEmail: entry.actor?.email ?? null,
    action: entry.action,
    target: entry.target ?? null,
    before: entry.before === undefined ? null : entry.before,
    after: entry.after === undefined ? null : entry.after,
  });
}
