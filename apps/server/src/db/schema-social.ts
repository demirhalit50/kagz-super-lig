import type { GoalCandidate } from "@kagz/shared";
import { integer, jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./schema";

/**
 * Sosyal özelliklerin tabloları (CLAUDE.md › Halit'e atanan sunucu işleri): haftanın golü,
 * ileride kulüp müzesi, iddia ve kara market. İş kuralları `src/social/` altında.
 */

/**
 * Haftanın golü oyları (GAME_DESIGN › Haftanın golü): kullanıcı başına haftada 1 oy, oylama
 * kapanana kadar değiştirilebilir. `candidateId` = `<fixtureId>-<seq>`.
 */
export const goalOfWeekVotes = pgTable(
  "goal_of_week_votes",
  {
    season: integer("season").notNull(),
    week: integer("week").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    candidateId: text("candidate_id").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.season, t.week, t.userId] })],
);

/**
 * Kapanmış haftanın donmuş sonucu: adaylar oy sayılarıyla, kazanan. Bir kez yazılır (maç sonradan
 * düzeltilse de kazanan değişmez); kazanan haberi bu satırla birlikte üretilir.
 */
export const goalOfWeekResults = pgTable(
  "goal_of_week_results",
  {
    season: integer("season").notNull(),
    week: integer("week").notNull(),
    /** Haftanın ilk günü (lig saat dilimi, YYYY-MM-DD). */
    weekFrom: text("week_from").notNull(),
    candidates: jsonb("candidates").$type<GoalCandidate[]>().notNull(),
    winnerId: text("winner_id"),
    totalVotes: integer("total_votes").notNull(),
    closesAt: timestamp("closes_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.season, t.week] })],
);
