import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Rng, computeCurrentAbility, generatePlayer } from "@kagz/engine";
import { POSITIONS } from "@kagz/shared";
import { asc, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { playerHistory, players } from "./schema";

/**
 * 0087: kayıtlı MY'ler yeni ağırlıklara taşınır (GAME_DESIGN › MY ağırlıkları). Migration'daki
 * ağırlık tablosu ve hesap SQL'dedir; bu test dolu bir veritabanında aynı SQL'i koşar ve sonucu
 * motorun `computeCurrentAbility` hesabıyla karşılaştırır.
 */
const MIGRATION = readFileSync(
  fileURLToPath(new URL("../../drizzle/0087_my_weights.sql", import.meta.url)),
  "utf8",
);

describe.runIf(HAS_TEST_DB)("MY ağırlık geçişi (0087)", () => {
  it("MY motorla aynı hesaplanır, PO − MY korunur, geçmiş de güncellenir; ikinci koşu bir şey değiştirmez", async () => {
    const { db, close } = await createTestDb();
    try {
      const rng = new Rng("my-weights-migration");
      // Her mevkiden oyuncular; kayıtlı MY kasıtlı olarak eski (yanlış), PO onun biraz üstünde.
      const seeded = POSITIONS.flatMap((position) =>
        Array.from({ length: 12 }, (_, i) => {
          const p = generatePlayer(rng, { position });
          const stale = Math.max(1, Math.min(100, p.currentAbility + (i % 7) * 3 - 9));
          return {
            firstName: p.firstName,
            lastName: p.lastName,
            age: p.age,
            position: p.position,
            attributes: p.attributes,
            personality: p.personality,
            growthRate: p.growthRate,
            agingProfile: p.agingProfile,
            currentAbility: stale,
            potential: Math.min(100, stale + (i % 5) * 4),
          };
        }),
      );
      const inserted = await db
        .insert(players)
        .values(seeded)
        .returning({ id: players.id, position: players.position });
      // Geçmiş: oyuncunun bugünkünden farklı (bir puan düşük) özellikleriyle bir kayıt.
      await db.insert(playerHistory).values(
        inserted.map((row, i) => {
          const a = structuredClone(seeded[i]!.attributes);
          for (const group of Object.values(a) as Record<string, number>[]) {
            for (const key of Object.keys(group)) group[key] = Math.max(1, group[key]! - 1);
          }
          return { playerId: row.id, season: 1, week: 1, currentAbility: 1, attributes: a };
        }),
      );

      const run = async () => {
        for (const statement of MIGRATION.split("--> statement-breakpoint")) {
          await db.execute(sql.raw(statement));
        }
      };
      await run();

      const read = async () => ({
        players: await db.select().from(players).orderBy(asc(players.id)),
        history: await db.select().from(playerHistory).orderBy(asc(playerHistory.id)),
      });
      const after = await read();
      const byId = new Map(after.players.map((p) => [p.id, p]));
      inserted.forEach((row, i) => {
        const before = seeded[i]!;
        const now = byId.get(row.id)!;
        const my = computeCurrentAbility(now.attributes, now.position);
        expect(now.currentAbility).toBe(my);
        expect(now.attributes).toEqual(before.attributes);
        const shifted = before.potential + my - before.currentAbility;
        expect(now.potential).toBe(Math.max(my, Math.min(100, shifted)));
        expect(now.potential).toBeGreaterThanOrEqual(now.currentAbility);
      });
      for (const h of after.history) {
        expect(h.currentAbility).toBe(
          computeCurrentAbility(h.attributes, byId.get(h.playerId)!.position),
        );
      }

      await run();
      expect(await read()).toEqual(after);
    } finally {
      await close();
    }
  });
});
