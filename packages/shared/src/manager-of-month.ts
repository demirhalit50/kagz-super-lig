import { z } from "zod";
import { IdSchema } from "./common";

/**
 * Ayın menajeri (GAME_DESIGN › Haftanın 11'i ve ayın menajeri): her 4 lig haftasında bir (1–4,
 * 5–8, …), o haftalarda en çok puan toplayan menajer; eşitlikte averaj, sonra atılan gol. Bot
 * kulüp seçilmez. Ödül `awards.managerOfMonthReward` jeton (cüzdana) ve menajer sayfasında rozet.
 * İki ligli sezonda bütün lig maçları birlikte sayılır (tek menajer).
 */
export const ManagerOfMonthSchema = z
  .object({
    season: z.number().int().min(1),
    /** Haftalar: `fromRound`–`toRound` (dahil). */
    fromRound: z.number().int().min(1),
    toRound: z.number().int().min(1),
    clubId: IdSchema,
    clubName: z.string(),
    points: z.number().int().min(0),
    goalDiff: z.number().int(),
    goalsFor: z.number().int().min(0),
    /** Verilen jeton. */
    reward: z.number().int().min(0),
  })
  .strict();
export type ManagerOfMonth = z.infer<typeof ManagerOfMonthSchema>;
