import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../db/client";
import { inboxMessages, players, users } from "../db/schema";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, seedTestLeague } from "../test/league";
import { runDuePulse } from "./league-pulse";

describe.runIf(HAS_TEST_DB)("ligin nabzı (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    await seedTestLeague(db, 2);
    await addAdmin(db);
  });

  afterAll(async () => {
    await close?.();
  });

  it("toplu MY düşüşünde adminlere denetim mesajı; süresi gelmeden ölçmez", async () => {
    const t0 = new Date("2030-01-01T10:00:00Z");
    expect(await runDuePulse(db, t0)).toEqual([]);
    // Bütün oyuncuların MY'si 7 düştü (ör. ağırlıklar yeniden hesaplandı).
    await db.update(players).set({ currentAbility: sql`${players.currentAbility} - 7` });
    expect(await runDuePulse(db, new Date(t0.getTime() + 30 * 60_000))).toEqual([]);
    const found = await runDuePulse(db, new Date(t0.getTime() + 61 * 60_000));
    expect(found.length).toBeGreaterThanOrEqual(2);
    const [admin] = await db.select().from(users).where(eq(users.role, "admin"));
    const inbox = await db
      .select()
      .from(inboxMessages)
      .where(and(eq(inboxMessages.userId, admin!.id), eq(inboxMessages.topic, "announcement")));
    expect(inbox).toHaveLength(1);
    expect(inbox[0]!.title).toContain("Denetim");
    // Değişiklik yoksa yeni mesaj yok.
    expect(await runDuePulse(db, new Date(t0.getTime() + 125 * 60_000))).toEqual([]);
  });
});
