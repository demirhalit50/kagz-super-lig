import { z } from "zod";
import { ManagerOfMonthSchema } from "./manager-of-month";
import { AwardKindSchema } from "./awards";
import { IdSchema, IsoDateTimeSchema } from "./common";
import { DivisionSchema } from "./divisions";
import { CompetitionSchema } from "./match";
import { ManagerSeasonGoalSchema } from "./season-goal";

/**
 * Menajer sayfası ve ikili geçmiş (GAME_DESIGN › Menajer sayfası ve ikili geçmiş; kullanıcı
 * isteği, 2026-12-07). Müze kulübü anlatır, menajer sayfası kişiyi: kulüp el değiştirse de kayıt
 * menajerle kalır. Bütün lig üyelerine açıktır; gizli değer yoktur.
 * - Her maçta iki tarafı kimin yönettiği maç başlarken kaydedilir (sunucu: `matches` satırı). Bu
 *   özellikten önce oynanan maçlar, özellik açıldığı andaki kulüp sahibine yazıldı.
 * - **Resmi maç:** lig, kupa ve play-off. Dostluk maçı ve Salı Turnuvası maçı yalnızca ikili
 *   geçmişin kendi ayrı satırında sayılır. Hükmen biten maç (oynanmadı) hiçbir sayıya girmez. Yayını süren maç, bitene kadar
 *   sayılmaz.
 * - Galibiyet / beraberlik / mağlubiyet skora göredir: penaltı atışlarıyla biten kupa ve play-off
 *   maçı beraberlik sayılır (atışların skoru maç satırında ayrıca döner).
 * - Bot kulübe karşı oynanan maçlar genel sayılara girer; botla ikili geçmiş tutulmaz.
 * - Menajer: şu an bir kulübü olan ya da en az bir maç yönetmiş kullanıcı.
 */

/** İkili geçmişte listelenen son maç sayısı. */
export const HEAD_TO_HEAD_RECENT = 5;

const Count = z.number().int().min(0);
const Season = z.number().int().min(1);

export const ManagerRefSchema = z
  .object({
    userId: IdSchema,
    name: z.string(),
    /** Şu an yönettiği kulüp; kulübü yoksa null. */
    clubId: IdSchema.nullable(),
  })
  .strict();
export type ManagerRef = z.infer<typeof ManagerRefSchema>;

/** Maç sayıları (menajer açısından). */
export const ManagerRecordSchema = z
  .object({
    played: Count,
    wins: Count,
    draws: Count,
    losses: Count,
    goalsFor: Count,
    goalsAgainst: Count,
  })
  .strict();
export type ManagerRecord = z.infer<typeof ManagerRecordSchema>;

/** Menajerler listesindeki satır. */
export const ManagerSummarySchema = z
  .object({
    manager: ManagerRefSchema,
    /** En az bir resmi maç yönettiği sezon sayısı. */
    seasons: Count,
    /** Resmi maçlar (bot kulübe karşı olanlar dahil). */
    record: ManagerRecordSchema,
    /** Lig ve kupa şampiyonluklarının toplamı. */
    titles: Count,
  })
  .strict();
export type ManagerSummary = z.infer<typeof ManagerSummarySchema>;

export const MANAGER_TITLE_KINDS = ["league", "cup"] as const;

/** Şampiyonluk: sezon biterken (kupada finalde) kulübü yöneten menajere yazılır. */
export const ManagerTitleSchema = z
  .object({
    kind: z.enum(MANAGER_TITLE_KINDS),
    season: Season,
    clubId: IdSchema,
    /** Yalnızca iki lig oynanan sezonun lig şampiyonluğunda (1. Lig şampiyonluğu da sayılır). */
    division: DivisionSchema.optional(),
  })
  .strict();
export type ManagerTitle = z.infer<typeof ManagerTitleSchema>;

/** Biten bir sezondaki lig sırası (sezonun son lig maçında kulübü yöneten menajere yazılır). */
export const ManagerLeagueFinishSchema = z
  .object({
    season: Season,
    clubId: IdSchema,
    /** Kendi ligindeki sırası. */
    position: z.number().int().min(1),
    /** Yalnızca iki lig oynanan sezonda. En iyi sıra genel sıraya göre seçilir (önce Süper Lig). */
    division: DivisionSchema.optional(),
  })
  .strict();
export type ManagerLeagueFinish = z.infer<typeof ManagerLeagueFinishSchema>;

/** Oyuncusunun kazandığı sezon ödülü (Yılın Çöpü dahil); sezon biterken kulübü yönetene yazılır. */
export const ManagerAwardSchema = z
  .object({
    season: Season,
    kind: AwardKindSchema,
    playerId: IdSchema,
    playerName: z.string(),
    clubId: IdSchema,
  })
  .strict();
export type ManagerAward = z.infer<typeof ManagerAwardSchema>;

/** Yönettiği kulüp (silinen kulübün adı da kalır). */
export const ManagerClubSchema = z
  .object({
    clubId: IdSchema,
    clubName: z.string(),
    firstSeason: Season,
    lastSeason: Season,
    /** Bu kulüpte yönettiği resmi maç. */
    played: Count,
  })
  .strict();
export type ManagerClub = z.infer<typeof ManagerClubSchema>;

/** Salı Turnuvası şampiyonluğu. */
export const ManagerTournamentTitleSchema = z
  .object({
    tournamentId: IdSchema,
    season: Season,
    startsAt: IsoDateTimeSchema,
    clubId: IdSchema,
  })
  .strict();
export type ManagerTournamentTitle = z.infer<typeof ManagerTournamentTitleSchema>;

export const ManagerProfileSchema = z
  .object({
    manager: ManagerRefSchema,
    /** En az bir resmi maç yönettiği sezon sayısı. */
    seasons: Count,
    /** Resmi maçlar (bot kulübe karşı olanlar dahil). Galibiyet yüzdesi `wins / played`. */
    record: ManagerRecordSchema,
    /** Lig ve kupa şampiyonlukları, yeniden eskiye. */
    titles: z.array(ManagerTitleSchema),
    /** En iyi lig sırası; biten sezonu yoksa null. */
    bestLeagueFinish: ManagerLeagueFinishSchema.nullable(),
    /** Oyuncularının kazandığı sezon ödülleri, yeniden eskiye. */
    awards: z.array(ManagerAwardSchema),
    /** İddiadaki net jeton kazancı: ödenenler eksi yatırılanlar (eksi olabilir). */
    bettingNet: z.number().int(),
    /** Yönettiği kulüpler, yeniden eskiye. */
    clubs: z.array(ManagerClubSchema),
    /**
     * Tutan sezon hedefleri (rozet; GAME_DESIGN › Sezon hedefi), yeniden eskiye. İsteğe bağlı:
     * sonradan eklendi.
     */
    seasonGoals: z.array(ManagerSeasonGoalSchema).optional(),
    /**
     * Salı Turnuvası şampiyonlukları, yeniden eskiye (finali yöneten menajere yazılır). İsteğe bağlı
     * (geriye uyumlu; bkz. `tournament.ts`).
     */
    tournamentTitles: z.array(ManagerTournamentTitleSchema).optional(),
    /** Ayın menajeri seçildiği dönemler, yeniden eskiye. İsteğe bağlı (geriye uyumlu). */
    managerOfMonth: z.array(ManagerOfMonthSchema).optional(),
  })
  .strict();
export type ManagerProfile = z.infer<typeof ManagerProfileSchema>;

/** İkili geçmişteki bir maç. */
export const HeadToHeadMatchSchema = z
  .object({
    fixtureId: IdSchema,
    season: Season,
    competition: CompetitionSchema,
    scheduledAt: IsoDateTimeSchema,
    homeClubId: IdSchema,
    awayClubId: IdSchema,
    homeScore: Count,
    awayScore: Count,
    /** Penaltı atışlarının skoru (kupa, play-off); atış olmadıysa null. */
    penalties: z.object({ home: Count, away: Count }).strict().nullable(),
    /** `manager`'ın o maçtaki tarafı. */
    managerSide: z.enum(["home", "away"]),
  })
  .strict();
export type HeadToHeadMatch = z.infer<typeof HeadToHeadMatchSchema>;

/** İki menajer arasındaki maçlar; sayılar `manager` açısından. */
export const HeadToHeadSchema = z
  .object({
    manager: ManagerRefSchema,
    opponent: ManagerRefSchema,
    /** Resmi maçlar (lig, kupa, play-off). */
    record: ManagerRecordSchema,
    /** En farklı resmi maç (eşitlikte golü çok olan, sonra yeni olan); maç yoksa null. */
    biggestMargin: HeadToHeadMatchSchema.nullable(),
    /** Son resmi maçlar, yeniden eskiye. */
    recent: z.array(HeadToHeadMatchSchema).max(HEAD_TO_HEAD_RECENT),
    /** Dostluk maçları (ayrı satır; resmi sayılara girmez). */
    friendly: ManagerRecordSchema,
    /**
     * Salı Turnuvası maçları (ayrı satır; resmi sayılara girmez; penaltılarla biten maç skora göre
     * beraberliktir). İsteğe bağlı (geriye uyumlu).
     */
    tournament: ManagerRecordSchema.optional(),
  })
  .strict();
export type HeadToHead = z.infer<typeof HeadToHeadSchema>;
