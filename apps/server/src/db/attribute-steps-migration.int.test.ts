import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Rng, generatePlayer } from "@kagz/engine";
import {
  ALL_ATTRIBUTES,
  POSITIONS,
  VisibleAttributesSchema,
  attributeDiff,
  attributeValue,
  visibleAttributes,
  type AttributeKey,
  type AttributeProgress,
  type Attributes,
} from "@kagz/shared";
import { asc, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { playerHistory, players } from "./schema";

/**
 * 0090: ara puanlar (GAME_DESIGN › Oyuncu modeli › Ara puanlar). Migration eksik ilerlemeleri
 * başlatır ve eski gelişim geçmişine oyuncunun bugünkü ara puanını ekler. Bu test dolu bir
 * veritabanında aynı SQL'i koşar ve sonucu sunucunun `visibleAttributes` hesabıyla karşılaştırır.
 */
const MIGRATION = readFileSync(
  fileURLToPath(new URL("../../drizzle/0090_attribute_steps.sql", import.meta.url)),
  "utf8",
);

/** Kayıtlı ilerleme örnekleri: adım sınırları (0,2 / 0,4 …) ve uçlar dahil. */
const SAMPLES = [0, 0.05, 0.2, 0.39999, 0.4, 0.6000000000000001, 0.85, 0.999];

const setValue = (a: Attributes, key: AttributeKey, value: number) => {
  for (const group of Object.values(a) as Partial<Record<AttributeKey, number>>[]) {
    if (key in group) group[key] = value;
  }
};

describe.runIf(HAS_TEST_DB)("ara puan geçişi (0090)", () => {
  it("eksik ilerleme başlatılır, kayıtlı ilerleme ve tam puanlar kalır, geçmiş görünen değere taşınır; ikinci koşu bir şey değiştirmez", async () => {
    const { db, close } = await createTestDb();
    try {
      const rng = new Rng("attribute-steps-migration");
      const seeded = POSITIONS.flatMap((position) =>
        Array.from({ length: 6 }, (_, i) => {
          const p = generatePlayer(rng, { position });
          const attributes = structuredClone(p.attributes);
          // Bazı oyuncularda 20'lik özellik: ara puanı olmaz.
          if (i % 3 === 0) setValue(attributes, "pace", 20);
          // i % 3: 0 → ilerleme hiç yok, 1 → yarısı kayıtlı, 2 → tamamı kayıtlı.
          const progress: AttributeProgress = {};
          ALL_ATTRIBUTES.forEach((key, k) => {
            if (i % 3 === 2 || (i % 3 === 1 && k % 2 === 0)) {
              progress[key] = SAMPLES[(k + i) % SAMPLES.length]!;
            }
          });
          return {
            firstName: p.firstName,
            lastName: p.lastName,
            age: p.age,
            position: p.position,
            attributes,
            attributeProgress: progress,
            personality: p.personality,
            growthRate: p.growthRate,
            agingProfile: p.agingProfile,
            currentAbility: p.currentAbility,
            potential: p.potential,
          };
        }),
      );
      const inserted = await db.insert(players).values(seeded).returning({ id: players.id });
      // Geçmiş: tam puanlı eski kayıt; her özellik bugünkünden bir puan düşük (en az 1), bir
      // özellik de o gün 20.
      const oldAttributes = seeded.map((s, i) => {
        const a = structuredClone(s.attributes);
        for (const group of Object.values(a) as Record<string, number>[]) {
          for (const key of Object.keys(group)) group[key] = Math.max(1, group[key]! - 1);
        }
        if (i % 4 === 0) setValue(a, "stamina", 20);
        return a;
      });
      await db.insert(playerHistory).values(
        inserted.map((row, i) => ({
          playerId: row.id,
          season: 1,
          week: 1,
          currentAbility: seeded[i]!.currentAbility,
          attributes: oldAttributes[i]!,
        })),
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
      const historyByPlayer = new Map(after.history.map((h) => [h.playerId, h]));
      let filled = 0;
      inserted.forEach((row, i) => {
        const before = seeded[i]!;
        const now = byId.get(row.id)!;
        // Tam puanlar ve gizli değerler aynı.
        expect(now.attributes).toEqual(before.attributes);
        expect(now.currentAbility).toBe(before.currentAbility);
        expect(now.potential).toBe(before.potential);
        // Her özelliğin ilerlemesi var; kayıtlı olan değişmedi, yenisi 0–0,999 arasında.
        expect(Object.keys(now.attributeProgress).sort()).toEqual([...ALL_ATTRIBUTES].sort());
        for (const key of ALL_ATTRIBUTES) {
          const value = now.attributeProgress[key]!;
          if (before.attributeProgress[key] !== undefined) {
            expect(value).toBe(before.attributeProgress[key]);
          } else {
            filled += 1;
            expect(value).toBeGreaterThanOrEqual(0);
            expect(value).toBeLessThanOrEqual(0.999);
          }
        }

        // Geçmiş: eski tam puan + oyuncunun bugünkü ara puanı (20'ler hariç).
        const visibleNow = visibleAttributes(now.attributes, now.attributeProgress);
        const history = historyByPlayer.get(row.id)!;
        expect(VisibleAttributesSchema.safeParse(history.attributes).success).toBe(true);
        const old = oldAttributes[i]!;
        for (const key of ALL_ATTRIBUTES) {
          const was = attributeValue(old, key);
          const step = attributeValue(visibleNow, key) - attributeValue(now.attributes, key);
          const expected = was >= 20 ? 20 : was + step;
          expect(attributeValue(history.attributes, key)).toBeCloseTo(expected, 9);
        }
        // Ok ve rapordaki fark eski tam puan farkıyla aynı kalır.
        const wholeDiff = attributeDiff(now.attributes, old);
        const visibleDiff = attributeDiff(visibleNow, history.attributes);
        for (const key of ALL_ATTRIBUTES) {
          // Bugün ara puanlı, o gün 20 olan özellikte fark ara puan kadar kayar (20'nin ara puanı yok).
          if (attributeValue(old, key) >= 20 && attributeValue(now.attributes, key) < 20) continue;
          expect(visibleDiff[key] ?? 0).toBe(wholeDiff[key] ?? 0);
        }
      });
      expect(filled).toBeGreaterThan(0);

      await run();
      expect(await read()).toEqual(after);
    } finally {
      await close();
    }
  });
});
