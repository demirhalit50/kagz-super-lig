import { z } from "zod";
import { IdSchema, IsoDateTimeSchema } from "./common";
import { LiveSpeedSchema } from "./live";
import { FixtureStatusSchema, ScoreSchema } from "./match";

/**
 * Salı Turnuvası (kullanıcı isteği, 2026-12-07; GAME_DESIGN › Lig ve sezon yapısı › Salı Turnuvası).
 * Hafta ortasında, isteyenlerin katıldığı hızlı bir eleme turnuvası; lig ve kupadan bağımsızdır.
 *
 * - **Ne zaman:** Sezon içinde her Salı 21:00 (`tournament.cron`, lig saat dilimi). O gün lig, kupa
 *   ya da play-off maçı varsa oynanmaz (o Salı atlanır).
 * - **Katılım:** Menajer kayıt kapanana kadar (başlamadan `tournament.entryCloseMinutes` önce,
 *   Salı 20:00) "Katıl" der, vazgeçebilir. Bot ve menajersiz kulüp katılamaz. 3–8 kulüp
 *   katılırsa hepsi oynar, 3'ün altında turnuva yapılmaz (`tournamentSize`). 8'den çok istekli
 *   varsa en uzun süredir turnuva oynamamış olanlar girer, eşitlikte kura sırası belirler.
 * - **Tek kalan (kullanıcı isteği, 2026-12-29):** Bir turda kulüp sayısı tekse biri tek kalır ve o
 *   sezon ligde oynayan bir botla eşleşir; bu turnuvada oynamamış bot yoksa bay geçer (rakipsiz üst
 *   tura çıkar). 5 ve 6 katılımda yarı finale 3 kulüp kaldığı için kural orada da işler. Aynı kulüp
 *   turnuvada ikinci kez tek kalmaz. Bot `participantClubIds`'te yer almaz; hangi turda kimin tek
 *   kaldığı eşleşmelerden çıkar (`tournamentFills`).
 * - **Kura (doğrulanabilir):** Turnuva açılırken gizli bir tohum üretilir ve yalnızca özeti
 *   (`seedHash`) yayımlanır; kayıt kapanınca tohum açıklanır (`seed`) ve işlem kaydına yazılır.
 *   Kura tohumu = sha256("kagz-tournament-draw:v1|<başlama anı, ISO>|<katılan kulüp id'leri,
 *   sıralı, virgülle>|<tohum>"). Seçim sırası sha256("<kura tohumu>:select:<kulüp id>"), eşleşme
 *   sırası sha256("<kura tohumu>:bracket:<kulüp id>") değerine göre küçükten büyüğedir. İlk turda
 *   tek kalan, eşleşme sırasının sonuncusudur; sonraki turda (0'dan sayılan tur n) adaylar
 *   (`tournamentOddCandidates`) içinde sha256("<kura tohumu>:odd:<n>:<kulüp id>") değeri en küçük
 *   olandır. Bot, sha256("<kura tohumu>:bot:<kulüp id>") değeri en küçük olan, turnuvada henüz
 *   oynamamış bottur. Tohum kayıt kapanana kadar bilinmediği için kimse girip çıkarak kurayı seçemez.
 * - **Eşleşmeler:** Kura bir kez çekilir: sıradaki ardışık ikililer eşleşir (`participantClubIds`:
 *   1–2, 3–4, …), tek kalanın bot maçı turun son `slot`'udur. Sonraki turda galipler `slot`
 *   sırasıyla (bay geçen en sonda) yine ardışık eşleşir; 4 ve 8 kulüpte `slot` 2k ve 2k+1 galipleri
 *   `slot` k'da karşılaşır. Saha tarafsızdır (ev sahibi avantajı yok); `homeClubId` yalnızca sıradır.
 * - **Maçlar:** Kayıtlı taktikle oynanır, canlı taktik değişikliği yapılır. Yayın hızı
 *   `rules.speed` (2x: bir maç yaklaşık 15 dakika); admin değiştirebilir, 1x dışında menajerler
 *   değiştiremez. Berabere biten maç uzatmasız penaltılara gider, atışlar yayında tek tek oynar. Bir tur bitince sonraki tur `rules.roundGapMinutes` (3) dakika
 *   sonra başlar. Maçlar fikstürde `competition = "tournament"` ile durur.
 * - **Etkisi yok:** Dostluk maçındaki gibi kondisyon, sakatlık, kart, gelir, gelişim, istatistik,
 *   krallık, derbi gerginliği, iddia, müze ve haftanın golü etkilenmez.
 * - **Ödül:** Yalnızca jeton (menajerin cüzdanına, `WalletTx.kind = "tournament"`): şampiyona
 *   `rules.prizeWinner`, finalde kaybedene `rules.prizeFinalist` (bot ödül almaz). Şampiyon haber
 *   akışına düşer.
 */

/**
 * - `open`: kayıt açık. `drawn`: kayıt kapandı, kura çekildi; maçlar oynanıyor ya da oynanacak.
 * - `finished`: şampiyon belli. `cancelled`: oynanmadı (`cancelReason`).
 */
export const TOURNAMENT_STATUSES = ["open", "drawn", "finished", "cancelled"] as const;
export const TournamentStatusSchema = z.enum(TOURNAMENT_STATUSES);
export type TournamentStatus = z.infer<typeof TournamentStatusSchema>;

/**
 * - `tooFew`: 3'ten az kulüp katıldı. `matchday`: o gün lig, kupa ya da play-off maçı var.
 * - `seasonOver`: kayıt kapanırken sezon bitmişti.
 */
export const TOURNAMENT_CANCEL_REASONS = ["tooFew", "matchday", "seasonOver"] as const;
export const TournamentCancelReasonSchema = z.enum(TOURNAMENT_CANCEL_REASONS);
export type TournamentCancelReason = z.infer<typeof TournamentCancelReasonSchema>;

export const TOURNAMENT_CANCEL_LABELS: Record<TournamentCancelReason, string> = {
  tooFew: "Yeterli katılım olmadı",
  matchday: "O gün lig ya da kupa maçı var",
  seasonOver: "Sezon bitti",
};

/** Turnuvanın oynanması için en az katılan ve turnuvaya en çok giren kulüp. */
export const TOURNAMENT_MIN_ENTRANTS = 3;
export const TOURNAMENT_MAX_PARTICIPANTS = 8;

/** Tablo büyüklükleri: 4 yarı finalden, 8 çeyrek finalden başlar. */
export const TOURNAMENT_SIZES = [4, 8] as const;
export const TournamentSizeSchema = z.union([z.literal(4), z.literal(8)]);
export type TournamentSize = z.infer<typeof TournamentSizeSchema>;

/**
 * Katılan kulüp sayısına göre tablonun büyüklüğü: 3–4 kulüp yarı finalden, 5 ve üstü çeyrek
 * finalden başlar; 3'ün altında turnuva yok (null).
 */
export function tournamentSize(entrants: number): TournamentSize | null {
  if (entrants > 4) return 8;
  return entrants >= TOURNAMENT_MIN_ENTRANTS ? 4 : null;
}

export const TOURNAMENT_ROUNDS = ["quarterFinal", "semiFinal", "final"] as const;
export const TournamentRoundSchema = z.enum(TOURNAMENT_ROUNDS);
export type TournamentRound = z.infer<typeof TournamentRoundSchema>;

export const TOURNAMENT_ROUND_LABELS: Record<TournamentRound, string> = {
  quarterFinal: "Çeyrek final",
  semiFinal: "Yarı final",
  final: "Final",
};

/** Turnuvanın turları, ilk turdan finale (4'lük tablo: yarı final, final; 8'lik: çeyrek finalden). */
export function tournamentRounds(size: TournamentSize): TournamentRound[] {
  return size === 8 ? ["quarterFinal", "semiFinal", "final"] : ["semiFinal", "final"];
}

export const TournamentRulesSchema = z
  .object({
    /** Kayıt, başlamadan kaç dakika önce kapanır. */
    entryCloseMinutes: z.number().int().min(0),
    /** Maçların yayın hızı (admin bu turnuva için seçtiyse o). */
    speed: LiveSpeedSchema,
    /** Bir tur bitince sonraki turun başlamasına kadar geçen süre (dakika). */
    roundGapMinutes: z.number().min(0),
    /** Şampiyonun ve finalde kaybedenin jeton ödülü. */
    prizeWinner: z.number().int().min(0),
    prizeFinalist: z.number().int().min(0),
  })
  .strict();
export type TournamentRules = z.infer<typeof TournamentRulesSchema>;

export const TournamentEntrantSchema = z
  .object({
    clubId: IdSchema,
    joinedAt: IsoDateTimeSchema,
    /** Kura çekilince: turnuvaya girdi mi (yer kalmadıysa false). Kayıt açıkken null. */
    selected: z.boolean().nullable(),
  })
  .strict();
export type TournamentEntrant = z.infer<typeof TournamentEntrantSchema>;

/** Turnuva eşleşmesi: bir maç ve kazananı. Sonraki turların eşleşmeleri, önceki tur bitince oluşur. */
export const TournamentTieSchema = z
  .object({
    id: IdSchema,
    round: TournamentRoundSchema,
    /** Turdaki sırası (0'dan). */
    slot: z.number().int().min(0),
    /** Maç ekranı için (`/matches/:fixtureId`). */
    fixtureId: IdSchema,
    /** Tarafsız saha: ev sahibi yalnızca sıradır. */
    homeClubId: IdSchema,
    awayClubId: IdSchema,
    scheduledAt: IsoDateTimeSchema,
    status: FixtureStatusSchema,
    /** Normal sürenin skoru; maç kesinleşene kadar (canlı yayında da) null. */
    score: ScoreSchema.nullable(),
    /** Penaltı atışlarının skoru (maç berabere bittiyse); yoksa null. */
    penalties: ScoreSchema.nullable(),
    winnerClubId: IdSchema.nullable(),
  })
  .strict();
export type TournamentTie = z.infer<typeof TournamentTieSchema>;

export const TournamentSchema = z
  .object({
    id: IdSchema,
    season: z.number().int().min(1),
    status: TournamentStatusSchema,
    /** Yalnızca `cancelled` iken. */
    cancelReason: TournamentCancelReasonSchema.nullable(),
    /** Kaydın kapandığı ve ilk maçların başladığı an. */
    entryClosesAt: IsoDateTimeSchema,
    startsAt: IsoDateTimeSchema,
    /** Katılmak isteyenler, kayıt sırasıyla. */
    entrants: z.array(TournamentEntrantSchema),
    /** Tablonun büyüklüğü (3–4 kulüpte 4, 5–8'de 8); kura çekilene kadar null. */
    size: TournamentSizeSchema.nullable(),
    /** Turnuvaya giren kulüpler (bot hariç), kura sırasıyla; kura çekilene kadar boş. */
    participantClubIds: z.array(IdSchema),
    /** Oluşmuş eşleşmeler: tur, sonra `slot` sırasıyla. */
    ties: z.array(TournamentTieSchema),
    championClubId: IdSchema.nullable(),
    runnerUpClubId: IdSchema.nullable(),
    /** Commit: kura tohumunun sha256 özeti; turnuva açılınca yayımlanır. */
    seedHash: z.string(),
    /** Reveal: kura tohumu; kayıt kapanana kadar null. */
    seed: z.string().nullable(),
  })
  .strict();
export type Tournament = z.infer<typeof TournamentSchema>;

/** Oluşmuş bir turda tek kalan kulüp ve turdan çıkanlar (`tournamentFills`). */
export interface TournamentRoundFill {
  /** Tek kalan: bota karşı oynadı ya da bay geçti; turda kulüp sayısı çiftse null. */
  oddClubId: string | null;
  /** Tek kalanın rakibi olarak bu turda giren bot; yoksa null. */
  botClubId: string | null;
  /** Bay geçen (bot yoktu); yoksa null. */
  byeClubId: string | null;
  /** Üst tura çıkanlar: galipler `slot` sırasıyla, sonra bay geçen. */
  advancing: string[];
}

/**
 * Turların tek kalanları, eşleşmelerden okunur: turun başındaki kulüplerden (ilk turda katılanlar,
 * sonra önceki turdan çıkanlar) maçı olmayan bay geçmiştir; maçı olup aralarında olmayan, o turda
 * giren bottur. `rounds` ilk turdan başlar, her tur `slot` sırasıyladır; oluşmamış tur verilmez.
 */
export function tournamentFills(
  participantClubIds: readonly string[],
  rounds: readonly (readonly Pick<TournamentTie, "homeClubId" | "awayClubId" | "winnerClubId">[])[],
): TournamentRoundFill[] {
  let field: readonly string[] = participantClubIds;
  return rounds.map((ties) => {
    const playing = new Set(ties.flatMap((t) => [t.homeClubId, t.awayClubId]));
    const byeClubId = field.find((id) => !playing.has(id)) ?? null;
    const botClubId = [...playing].find((id) => !field.includes(id)) ?? null;
    const botTie = ties.find((t) => t.homeClubId === botClubId || t.awayClubId === botClubId);
    const opponent = botTie?.homeClubId === botClubId ? botTie?.awayClubId : botTie?.homeClubId;
    const advancing = ties.flatMap((t) => t.winnerClubId ?? []);
    if (byeClubId) advancing.push(byeClubId);
    field = advancing;
    return { oddClubId: byeClubId ?? opponent ?? null, botClubId, byeClubId, advancing };
  });
}

/**
 * Sonraki turda tek kalabilecekler: üst tura çıkanlardan daha önce tek kalmamış ve bot olmayanlar
 * (öylesi yoksa hepsi).
 */
export function tournamentOddCandidates(fills: readonly TournamentRoundFill[]): string[] {
  const field = fills.at(-1)?.advancing ?? [];
  const out = new Set(fills.flatMap((f) => [f.oddClubId, f.botClubId]));
  const candidates = field.filter((id) => !out.has(id));
  return candidates.length > 0 ? candidates : field;
}

/** Turnuva sayfası: kaydı açık ya da oynanan turnuva, son biten turnuva ve kurallar. */
export const TournamentOverviewSchema = z
  .object({
    /** Kaydı açık ya da kurası çekilmiş, henüz bitmemiş turnuva; yoksa (sezon dışı) null. */
    current: TournamentSchema.nullable(),
    /** En son biten turnuva; yoksa null. */
    last: TournamentSchema.nullable(),
    rules: TournamentRulesSchema,
  })
  .strict();
export type TournamentOverview = z.infer<typeof TournamentOverviewSchema>;

/** Geçmiş turnuvalar listesindeki satır (oynanmış turnuvalar; iptal edilenler listede yok). */
export const TournamentSummarySchema = z
  .object({
    id: IdSchema,
    season: z.number().int().min(1),
    startsAt: IsoDateTimeSchema,
    status: TournamentStatusSchema,
    size: TournamentSizeSchema.nullable(),
    /** Turnuvaya giren kulüp sayısı (bot hariç). */
    participantCount: z.number().int().min(0).optional(),
    championClubId: IdSchema.nullable(),
    runnerUpClubId: IdSchema.nullable(),
  })
  .strict();
export type TournamentSummary = z.infer<typeof TournamentSummarySchema>;

/** Geçmiş turnuvalar, yeniden eskiye. */
export const TOURNAMENT_HISTORY_LIMIT = 50;
export const TournamentHistorySchema = z
  .array(TournamentSummarySchema)
  .max(TOURNAMENT_HISTORY_LIMIT);

/**
 * Katılma ve vazgeçme hataları (409):
 * - `tournament_closed`: kaydı açık turnuva yok ya da kayıt kapandı.
 * - `not_eligible`: kulüp katılamaz (bot, menajersiz ya da ligde değil).
 */
export const TOURNAMENT_ERROR_CODES = ["tournament_closed", "not_eligible"] as const;
export type TournamentErrorCode = (typeof TOURNAMENT_ERROR_CODES)[number];
