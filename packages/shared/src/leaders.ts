import { z } from "zod";
import { IdSchema } from "./common";
import { DivisionSchema } from "./divisions";

/**
 * Gol ve asist krallığı (Halit kararı, 2026-12-06; GAME_DESIGN › Gol ve asist krallığı). Yalnızca
 * lig maçları sayılır (kupa ve play-off ayrı); penaltı atışları sayılmaz, kendi kalesine gol
 * kimsenin golü değildir. Herkese açık.
 */

/** Listede en fazla bu kadar oyuncu. */
export const LEADERS_LIMIT = 10;

export const LeaderEntrySchema = z
  .object({
    playerId: IdSchema,
    name: z.string(),
    /** Oyuncunun şu anki kulübü (sezonda değiştiyse yenisi); kulüpsüzse null. */
    clubId: IdSchema.nullable(),
    /** Gol ya da asist sayısı. */
    value: z.number().int().min(1),
    /** Bu sezon oynadığı lig maçı (eşitlikte az maç önde). */
    matches: z.number().int().min(0),
  })
  .strict();
export type LeaderEntry = z.infer<typeof LeaderEntrySchema>;

export const SeasonLeadersSchema = z
  .object({
    season: z.number().int().min(1),
    /** İki lig varken o ligin listesi; tek ligde null. */
    division: DivisionSchema.nullable(),
    scorers: z.array(LeaderEntrySchema).max(LEADERS_LIMIT),
    assists: z.array(LeaderEntrySchema).max(LEADERS_LIMIT),
  })
  .strict();
export type SeasonLeaders = z.infer<typeof SeasonLeadersSchema>;

/** Sayım için gereken olay alanları (maç olayları sırasıyla). */
export interface LeaderEvent {
  type: string;
  playerId: string | null;
  targetPlayerId: string | null;
}

/**
 * Bir maçın golleri ve asistleri: `goal` olayının `playerId`'si golü atan, `targetPlayerId`'si
 * asist yapan. `ownGoal`un hemen ardından gelen `goal` olayı sayılmaz (kendi kalesine gol).
 */
export function countGoalsAndAssists(events: readonly LeaderEvent[]): {
  goals: Map<string, number>;
  assists: Map<string, number>;
} {
  const goals = new Map<string, number>();
  const assists = new Map<string, number>();
  const add = (m: Map<string, number>, id: string) => m.set(id, (m.get(id) ?? 0) + 1);
  events.forEach((e, i) => {
    if (e.type !== "goal") return;
    if (events[i - 1]?.type === "ownGoal") return;
    if (e.playerId) add(goals, e.playerId);
    if (e.targetPlayerId) add(assists, e.targetPlayerId);
  });
  return { goals, assists };
}

/** Sıralama: çok olan önde, eşitlikte az maç, sonra ad (kararlı). En fazla `LEADERS_LIMIT`. */
export function rankLeaders(list: readonly LeaderEntry[]): LeaderEntry[] {
  return [...list]
    .sort(
      (a, b) => b.value - a.value || a.matches - b.matches || a.name.localeCompare(b.name, "tr"),
    )
    .slice(0, LEADERS_LIMIT);
}
