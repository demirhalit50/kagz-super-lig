import { z } from "zod";
import { IdSchema } from "./common";

/**
 * Lig rekorları (GAME_DESIGN › Lig rekorları): müzedeki kulüp rekorlarının lig geneli. Yalnızca
 * resmi maçlar (lig, kupa, play-off; hükmen maçlar sayılmaz). Rekor kırılınca haber akışına
 * "Rekor" haberi düşer; eşitlemek rekor kırmak sayılmaz (ilk yapan tutar). Lig sıfırlanınca
 * rekorlar da sıfırlanır (veriden hesaplanır).
 */
export const LEAGUE_RECORD_KEYS = [
  "biggestWin",
  "mostGoalsMatch",
  "mostGoalsPlayerMatch",
  "highestRating",
  "longestWinStreak",
  "longestUnbeatenStreak",
  "longestWinlessStreak",
  "mostGoalsSeason",
  "mostAssistsSeason",
  "careerGoals",
  "careerApps",
  "youngestScorer",
  "oldestScorer",
  "highestFee",
] as const;
export const LeagueRecordKeySchema = z.enum(LEAGUE_RECORD_KEYS);
export type LeagueRecordKey = z.infer<typeof LeagueRecordKeySchema>;

export const LEAGUE_RECORD_GROUPS = ["match", "streak", "season", "transfer"] as const;
export type LeagueRecordGroup = (typeof LEAGUE_RECORD_GROUPS)[number];

export const LEAGUE_RECORD_GROUP_LABELS: Record<LeagueRecordGroup, string> = {
  match: "Maç",
  streak: "Seri",
  season: "Sezon ve kariyer",
  transfer: "Transfer",
};

export const LEAGUE_RECORD_META: Record<
  LeagueRecordKey,
  { label: string; group: LeagueRecordGroup; unit: string; lowerIsBetter?: true }
> = {
  biggestWin: { label: "En farklı galibiyet", group: "match", unit: "gol fark" },
  mostGoalsMatch: { label: "En gollü maç", group: "match", unit: "gol" },
  mostGoalsPlayerMatch: { label: "Bir maçta en çok gol", group: "match", unit: "gol" },
  highestRating: { label: "En yüksek maç puanı", group: "match", unit: "puan" },
  longestWinStreak: { label: "En uzun galibiyet serisi", group: "streak", unit: "maç" },
  longestUnbeatenStreak: { label: "En uzun yenilmezlik serisi", group: "streak", unit: "maç" },
  longestWinlessStreak: { label: "En uzun galibiyetsizlik serisi", group: "streak", unit: "maç" },
  mostGoalsSeason: { label: "Bir sezonda en çok gol", group: "season", unit: "gol" },
  mostAssistsSeason: { label: "Bir sezonda en çok asist", group: "season", unit: "asist" },
  careerGoals: { label: "Kariyerde en çok gol", group: "season", unit: "gol" },
  careerApps: { label: "Kariyerde en çok maç", group: "season", unit: "maç" },
  youngestScorer: {
    label: "En genç golcü",
    group: "season",
    unit: "yaş",
    lowerIsBetter: true,
  },
  oldestScorer: { label: "En yaşlı golcü", group: "season", unit: "yaş" },
  highestFee: { label: "Açık artırmada en yüksek bedel", group: "transfer", unit: "€" },
};

export const LeagueRecordSchema = z
  .object({
    key: LeagueRecordKeySchema,
    value: z.number(),
    /** Rekorun kırıldığı (serinin bittiği / sürdüğü) sezon; kariyer rekorlarında son sezon. */
    season: z.number().int().min(1),
    clubId: IdSchema.nullable(),
    clubName: z.string().nullable(),
    /** Serilerde serinin son maçındaki menajer (bot kulüpte null). */
    managerName: z.string().nullable(),
    playerId: IdSchema.nullable(),
    playerName: z.string().nullable(),
    fixtureId: IdSchema.nullable(),
    /** Okunur ayrıntı (ör. "Kartallar 6-0 Martılar"). */
    detail: z.string(),
  })
  .strict();
export type LeagueRecord = z.infer<typeof LeagueRecordSchema>;

export const LeagueRecordsSchema = z
  .object({
    /** `LEAGUE_RECORD_KEYS` sırasında; verisi olmayan rekor yoktur. */
    records: z.array(LeagueRecordSchema),
  })
  .strict();
export type LeagueRecords = z.infer<typeof LeagueRecordsSchema>;
