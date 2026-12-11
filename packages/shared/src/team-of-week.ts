import { z } from "zod";
import { IdSchema, IsoDateTimeSchema } from "./common";
import { DivisionSchema } from "./divisions";
import { PositionSchema, type Position } from "./player";

/**
 * Haftanın 11'i (GAME_DESIGN › Haftanın 11'i ve ayın menajeri):
 * - Lig haftasının bütün maçları bitince, o hafta en az `awards.teamOfWeekMinMinutes` (60) dakika
 *   oynamış oyunculardan maç puanı en yüksek 1 kaleci, 4 savunma, 4 orta saha, 2 forvet (4-4-2).
 * - Mevki, oyuncunun maçta oynadığı yerdir (yedek girdiyse yerine girdiği oyuncunun yeri).
 * - Eşitlikte çok gol + asist, sonra genç olan. İki lig varken her ligin 11'i ayrıdır.
 * - Ödülü yoktur; haber akışına düşer, oyuncu profilinde ve kulüp müzesinde sayaç.
 */

export const TEAM_OF_WEEK_LINES = ["GK", "DEF", "MID", "FWD"] as const;
export const TeamOfWeekLineSchema = z.enum(TEAM_OF_WEEK_LINES);
export type TeamOfWeekLine = z.infer<typeof TeamOfWeekLineSchema>;

/** 4-4-2: hattın oyuncu sayısı. */
export const TEAM_OF_WEEK_SHAPE: Record<TeamOfWeekLine, number> = { GK: 1, DEF: 4, MID: 4, FWD: 2 };

export const TEAM_OF_WEEK_LINE_LABELS: Record<TeamOfWeekLine, string> = {
  GK: "Kaleci",
  DEF: "Savunma",
  MID: "Orta saha",
  FWD: "Forvet",
};

/**
 * Mevkinin hattı. Kanatlar (LW, RW) forvet sayılır: 4-4-2'de kanat orta sahası LM / RM'dir.
 * TODO(design): GAME_DESIGN'da hat eşlemesi yok; Halit'in Claude'u seçti (2026-12-12).
 */
export function teamOfWeekLine(position: Position): TeamOfWeekLine {
  if (position === "GK") return "GK";
  if (position === "CB" || position === "LB" || position === "RB") return "DEF";
  if (position === "LW" || position === "RW" || position === "ST") return "FWD";
  return "MID";
}

export const TeamOfWeekPickSchema = z
  .object({
    playerId: IdSchema,
    playerName: z.string(),
    clubId: IdSchema,
    clubName: z.string(),
    line: TeamOfWeekLineSchema,
    /** Maçta oynadığı yer. */
    position: PositionSchema,
    rating: z.number().min(1).max(10),
    goals: z.number().int().min(0),
    assists: z.number().int().min(0),
    fixtureId: IdSchema,
  })
  .strict();
export type TeamOfWeekPick = z.infer<typeof TeamOfWeekPickSchema>;

export const TeamOfWeekSchema = z
  .object({
    season: z.number().int().min(1),
    round: z.number().int().min(1),
    /** İki lig oynanan sezonda lig; tek ligde null. */
    division: DivisionSchema.nullable(),
    /** Hat sırasında (kaleci, savunma, orta saha, forvet), hat içinde puana göre. */
    picks: z.array(TeamOfWeekPickSchema).max(11),
    createdAt: IsoDateTimeSchema,
  })
  .strict();
export type TeamOfWeek = z.infer<typeof TeamOfWeekSchema>;

export const TeamOfWeekOverviewSchema = z
  .object({
    /** Bu sezonun haftaları, yeniden eskiye. */
    weeks: z.array(TeamOfWeekSchema),
  })
  .strict();
export type TeamOfWeekOverview = z.infer<typeof TeamOfWeekOverviewSchema>;

/** Oyuncunun haftanın 11'ine kaç kez seçildiği (bütün sezonlar). */
export const PlayerTeamOfWeekCountSchema = z
  .object({ playerId: IdSchema, count: z.number().int().min(0) })
  .strict();
export type PlayerTeamOfWeekCount = z.infer<typeof PlayerTeamOfWeekCountSchema>;
