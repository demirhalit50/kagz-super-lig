import { z } from "zod";
import { ClubSchema } from "./club";
import { IdSchema, IsoDateTimeSchema } from "./common";
import { DivisionMapSchema } from "./divisions";
import { KitImageSideSchema } from "./kit";
import { LiveSpeedSchema } from "./live";
import { PlayerPublicSchema } from "./player";

/**
 * Admin lig yönetimi (GAME_DESIGN > Admin paneli ve güven). Her işlem sunucuda `audit_log`a yazılır
 * ve herkese açık işlem kaydında görünür.
 */

/** "YYYY-MM-DD" (İstanbul takvim günü). */
export const DateOnlySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD olmalı");

/** Yeni sezon formunda bir kerede eklenebilecek en fazla bot (asıl sınır `league.maxClubs`). */
export const SEASON_BOTS_MAX = 24;

/**
 * Yeni sezon: çift devreli fikstür `startsOn` gününden itibaren `league.matchdayCron` saatlerine
 * yerleştirilir. Devam eden (oynanmamış maçı olan) sezon varken 409 `season_in_progress`.
 */
export const StartSeasonBodySchema = z
  .object({
    startsOn: DateOnlySchema,
    /**
     * İsteğe bağlı: iki lig. Her kulüp bir lige atanır (shared `divisionMapProblem`); yoksa tek
     * lig. Geçersizse 400 `invalid_divisions`.
     */
    divisions: DivisionMapSchema.optional(),
    /**
     * İsteğe bağlı sezon numarası (GAME_DESIGN › Yeni sezonun numarası). Varsayılan bir sonraki
     * numara. Daha küçük bir numara yalnızca o numaradan sonuncuya kadar bütün sezonlar iptal
     * edildiyse seçilebilir (`SeasonPlan.reusableFrom`); aksi 409 `season_not_reusable`. Bir
     * sonrakinden büyükse 400.
     */
    season: z.number().int().min(1).optional(),
    /**
     * Eklenecek bot sayısı (GAME_DESIGN › Eksikleri dolduran botlar). Verilirse tam bu kadar bot
     * kurulur; toplam `league.maxClubs`ı aşarsa 400 `too_many_clubs`; `divisions` ile birlikte
     * 0 olmalı (400 `invalid_divisions`). Verilmezse eski davranış: eksikler `league.teams`e kadar.
     */
    bots: z.number().int().min(0).max(SEASON_BOTS_MAX).optional(),
  })
  .strict();
export type StartSeasonBody = z.infer<typeof StartSeasonBodySchema>;
export const StartSeasonResponseSchema = z
  .object({ season: z.number().int().min(1), fixtureCount: z.number().int().min(0) })
  .strict();

export const ADMIN_REASON_MIN = 5;
export const ADMIN_REASON_MAX = 200;
const ReasonSchema = z.string().trim().min(ADMIN_REASON_MIN).max(ADMIN_REASON_MAX);

/** Erteleme: yalnızca oynanmamış (`scheduled` / `locked`) maç. Aksi 409 `fixture_not_postponable`. */
export const PostponeFixtureBodySchema = z
  .object({ scheduledAt: IsoDateTimeSchema, reason: ReasonSchema.optional() })
  .strict();

/**
 * Yeniden oynatma (Halit kararı): oynanmış maçın sonucu silinir, **yeni seed** üretilir ve yeni
 * seed'in hash'i hemen yayımlanır (commit-reveal korunur); maç `scheduledAt`te yeniden oynanır.
 * Gerekçe zorunlu ve işlem kaydına düşer. Oynanmamış maçta 409 `fixture_not_played`.
 */
export const ReplayFixtureBodySchema = z
  .object({ scheduledAt: IsoDateTimeSchema, reason: ReasonSchema })
  .strict();

/**
 * Maç iptali (GAME_DESIGN › Maç iptali, Halit kararı 2026-12-03). Yalnızca oynanmamış maç
 * (`scheduled` / `locked` / `postponed`); aksi 409 `fixture_not_cancellable`.
 * - `void`: maç oynanmamış sayılır; fikstür `cancelled` olur, kimse puan almaz.
 * - `forfeit`: `winner` taraf hükmen 3-0 kazanır; fikstür `played`, skor 3-0, `forfeit: true`.
 *   Motor çalışmaz; oyuncu istatistiği, gelişim ve maç geliri yazılmaz.
 * İki durumda da maçın açık iddiaları iade edilir (`void`). Gerekçe zorunlu, işlem kaydına düşer.
 */
export const FIXTURE_CANCEL_MODES = ["void", "forfeit"] as const;
export const FixtureCancelModeSchema = z.enum(FIXTURE_CANCEL_MODES);
export type FixtureCancelMode = z.infer<typeof FixtureCancelModeSchema>;
export const FORFEIT_SCORE = 3;

export const CancelFixtureBodySchema = z
  .object({
    mode: FixtureCancelModeSchema,
    /** Yalnızca `forfeit`te ve orada zorunlu. */
    winner: z.enum(["home", "away"]).optional(),
    reason: ReasonSchema,
  })
  .strict()
  .refine((b) => (b.mode === "forfeit") === (b.winner !== undefined), {
    message: "Hükmen iptalde kazanan seçilir; oynanmamış iptalde seçilmez",
    path: ["winner"],
  });
export type CancelFixtureBody = z.infer<typeof CancelFixtureBodySchema>;

/**
 * Ligi iptal et (GAME_DESIGN › Ligi iptal et): kalan bütün maçlar `cancelled` olur, sezon
 * şampiyonsuz kapanır (düşme, ödül, sezon sonu ödemesi yok). Açılmamış transfer dönemleri silinir
 * (o döneme konan oyuncular kulübünde kalır). Yeni sezon başlatılana kadar ara dönem: maç ve
 * transfer dönemi yok; kulüp kimliği, arma ve maskot sınırsız değişir (`LeagueStructure.paused`).
 * `season` güncel sezon olmalı (eski ekrandan yanlışlıkla gönderilmesin); değilse 409
 * `season_mismatch`. Canlı maç varken 409 `match_live`.
 */
export const CancelSeasonBodySchema = z
  .object({ season: z.number().int().min(1), reason: ReasonSchema })
  .strict();
export const CancelSeasonResponseSchema = z
  .object({ season: z.number().int().min(1), cancelledCount: z.number().int().min(0) })
  .strict();
export type CancelSeasonResponse = z.infer<typeof CancelSeasonResponseSchema>;

/**
 * Ligi yeniden başlat (GAME_DESIGN › Ligi yeniden başlat): bu sezonun bütün sonuçları ve puan
 * tablosu silinir, aynı sezon numarasıyla `startsOn`dan yeni fikstür çekilir. Kadrolar, bütçeler
 * ve gelişim olduğu gibi kalır; sırada bekleyen kulüpler yeni fikstüre girer. `divisions` yeni
 * sezon başlatmadaki gibi. 409 `season_mismatch`, 409 `match_live`, 400 `invalid_divisions`.
 * Yanıt `StartSeasonResponseSchema`.
 */
export const RestartSeasonBodySchema = z
  .object({
    season: z.number().int().min(1),
    startsOn: DateOnlySchema,
    reason: ReasonSchema,
    divisions: DivisionMapSchema.optional(),
  })
  .strict();
export type RestartSeasonBody = z.infer<typeof RestartSeasonBodySchema>;

/**
 * Bekleyen kulüpleri lige al (GAME_DESIGN › Admin paneli › Bekleyen kulüpleri lige al): sezona
 * sonradan katılıp sırada bekleyen kulüpler bu sezona alınır.
 *
 * - Sezonun hiçbir lig ya da kupa maçı kilitlenmemişse fikstür aynı başlangıç günü ve aynı kura
 *   tuzuyla yeniden çekilir.
 * - Sezon başladıysa (kullanıcı isteği, 2026-12-09) oynanmış maçlar kalır, herkes yine herkesle iki
 *   kez oynar: normal maç günleri yerinde kalır, yeni kulübe yer açan maçlar ve yeni kulübün sığmayan
 *   maçları ek maç günlerine (`league.catchUpCron`) konur; gerekirse sezon uzar. Kupanın 1. turu
 *   kilitlenmediyse kupa kurası yeniden çekilir, yoksa yeni kulüp bu sezon kupaya giremez.
 *
 * Bütçe, puan cezası ve kadrolar olduğu gibi kalır; silinen maçlara oynanmış açık iddialar iade
 * edilir.
 *
 * - `GET` durum: `season` güncel sezon (sezon yoksa ya da bittiyse null), `started` sezonun bir
 *   lig ya da kupa maçı kilitlendi / oynandı / iptal edildi mi, `clubs` sırada bekleyenler,
 *   `midSeason` sezon başladıysa ve bekleyen varsa ne olacağı (ligin kalan maçı yoksa null).
 * - `POST`: 409 `season_mismatch`, `match_live`, `season_started` (ligin kalan maçı yok),
 *   `no_joining_clubs`.
 */
export const LateJoinCupSchema = z.enum(["redraw", "excluded", "none"]);
export type LateJoinCup = z.infer<typeof LateJoinCupSchema>;

/**
 * Sezon ortasında lige alma: `playedRounds` yerinde kalan son hafta, `extraMatchdays` eklenen ek
 * maç günü (`extendedMatchdays` tanesi son maç gününden sonra: sezon uzar), `added` yeni maç,
 * `moved` günü değişen maç, `previousEndsAt` / `endsAt` ligin son maçı önce / sonra, `cup` kupa
 * (`redraw` yeniden çekilir, `excluded` yeni kulüp bu sezon giremez, `none` kupa yok).
 */
export const LateJoinPreviewSchema = z
  .object({
    playedRounds: z.number().int().min(0),
    extraMatchdays: z.number().int().min(0),
    extendedMatchdays: z.number().int().min(0),
    added: z.number().int().min(0),
    moved: z.number().int().min(0),
    previousEndsAt: IsoDateTimeSchema,
    endsAt: IsoDateTimeSchema,
    cup: LateJoinCupSchema,
  })
  .strict();
export type LateJoinPreview = z.infer<typeof LateJoinPreviewSchema>;

export const JoiningClubsSchema = z
  .object({
    season: z.number().int().min(1).nullable(),
    started: z.boolean(),
    clubs: z.array(z.object({ id: IdSchema, name: z.string() }).strict()),
    midSeason: LateJoinPreviewSchema.nullable().optional(),
  })
  .strict();
export type JoiningClubs = z.infer<typeof JoiningClubsSchema>;

export const AdmitJoiningBodySchema = z
  .object({ season: z.number().int().min(1), reason: ReasonSchema })
  .strict();
export type AdmitJoiningBody = z.infer<typeof AdmitJoiningBodySchema>;

/** `fixtureCount`: yeniden çekilen fikstürün maç sayısı; sezon ortasında eklenen maç sayısı. */
export const AdmitJoiningResponseSchema = z
  .object({
    season: z.number().int().min(1),
    fixtureCount: z.number().int().min(0),
    joined: z.number().int().min(1),
    midSeason: LateJoinPreviewSchema.nullable().optional(),
  })
  .strict();
export type AdmitJoiningResponse = z.infer<typeof AdmitJoiningResponseSchema>;

/**
 * Kalan lig maçlarını bugünkü takvime taşı (Halit kararı, 2026-12-13; GAME_DESIGN › Lig ve sezon
 * yapısı › Oyun haftası). `keptMatchdays` yerinde kalan maç günü, `movedMatchdays` / `moved` günü
 * değişen maç günü / lig maçı, `previousEndsAt` / `endsAt` ligin son maçı önce / sonra,
 * `cupRoundsMoved` kayan kupa turu, `friendlyClashes` yeni günlere 2 saatten yakın kalan (taşınmayan)
 * dostluk maçı.
 */
export const SeasonRescheduleSchema = z
  .object({
    season: z.number().int().min(1),
    keptMatchdays: z.number().int().min(0),
    movedMatchdays: z.number().int().min(0),
    moved: z.number().int().min(0),
    previousEndsAt: IsoDateTimeSchema,
    endsAt: IsoDateTimeSchema,
    cupRoundsMoved: z.number().int().min(0),
    friendlyClashes: z.number().int().min(0),
  })
  .strict();
export type SeasonReschedule = z.infer<typeof SeasonRescheduleSchema>;

export const SeasonRescheduleBodySchema = z
  .object({ season: z.number().int().min(1), reason: ReasonSchema })
  .strict();
export type SeasonRescheduleBody = z.infer<typeof SeasonRescheduleBodySchema>;

/**
 * Transfer dönemini aç / kapat (Halit kararı, 2026-12-04; GAME_DESIGN › Transfer › Admin aç/kapat).
 * - **Aç:** Sıradaki planlanmış dönem hemen açılır ve dalgalar o andan başlar (takvimdeki dönemin
 *   yerine geçer). Takvimde dönem yoksa sunucu sezonun durumuna göre yeni bir dönem açar. 409
 *   `auction_open` (zaten açık bir dönem var).
 * - **Kapat:** Açık dönem erken kapanır: yeni dalga açılmaz, açık dalgaların oyuncuları süresini
 *   doldurur, çıkmamış oyuncular çıkmaz. 409 `no_open_auction`.
 * Yanıt güncel dönem. İşlem kaydı `auction.open` / `auction.close` (gerekçe, dönem).
 */
export const TransferWindowBodySchema = z.object({ reason: ReasonSchema }).strict();
export type TransferWindowBody = z.infer<typeof TransferWindowBodySchema>;

/** "Ligi sıfırla" onayında elle yazılan kelime. */
export const LEAGUE_RESET_CONFIRM = "SIFIRLA";

/**
 * Ligi sıfırla (Halit kararı, 2026-12-04; GAME_DESIGN › Ligi sıfırla). Bütün oyun verisi silinir;
 * hesaplar, menajerli kulüplerin kimliği (ad, renk, forma, stadyum adı, arma, maskot, slogan) ve
 * kara market kozmetikleri kalır; bot kulüpler silinir. Canlı maç varken 409 `match_live`.
 * Bütçe açılış bütçesine döner ve ara dönem başlar (`LeagueStructure.paused`): kimlik sınırsız
 * değişir, hemen bir transfer dönemi açılır ve 1. sezon başlatılana kadar açık kalır.
 * Ardından 1. sezon başlatılır. İşlem kaydı `league.reset`.
 */
export const ResetLeagueBodySchema = z
  .object({ confirm: z.literal(LEAGUE_RESET_CONFIRM), reason: ReasonSchema })
  .strict();
export type ResetLeagueBody = z.infer<typeof ResetLeagueBodySchema>;
export const ResetLeagueResponseSchema = z
  .object({
    /** Kalan (menajerli) kulüp sayısı. */
    clubs: z.number().int().min(0),
    deletedBots: z.number().int().min(0),
  })
  .strict();
export type ResetLeagueResponse = z.infer<typeof ResetLeagueResponseSchema>;

/**
 * Süper admin düzeltmesi (Halit isteği): hata durumunda oyuncunun **açık** verisi düzeltilir.
 * Gizli değerler (PO, GK, yaşlanma profili) bu uçla değişmez: işlem kaydı herkese açıktır ve
 * önceki/sonraki değerler orada görünür. `currentAbility` ve `potentialRange` sunucuda yeniden
 * hesaplanır, gönderilmez. `clubId: null` oyuncuyu serbest bırakır.
 */
export const AdminPlayerChangesSchema = PlayerPublicSchema.pick({
  firstName: true,
  lastName: true,
  age: true,
  position: true,
  shirtNumber: true,
  clubId: true,
  personality: true,
  attributes: true,
})
  .partial()
  .strict()
  .refine((c) => Object.keys(c).length > 0, "En az bir alan değişmeli");
export type AdminPlayerChanges = z.infer<typeof AdminPlayerChangesSchema>;

/**
 * Hiçbir alan gerçekten değişmiyorsa 400 `no_changes`; forma numarası kulüpte kullanılıyorsa
 * 409 `shirt_number_taken`. İşlem kaydı: `player.update`, hedef oyuncu id'si; `before`/`after`
 * yalnızca değişen alanları düz anahtarlarla tutar (özellikler `passing` gibi kendi adıyla, kulüp
 * `club` anahtarıyla kulüp adı ya da "Serbest"; MY değiştiyse `currentAbility`),
 * `after` ayrıca `reason` ve `player` (ad soyad) içerir.
 */
export const AdminUpdatePlayerBodySchema = z
  .object({ changes: AdminPlayerChangesSchema, reason: ReasonSchema })
  .strict();

/**
 * Süper admin kulüp düzeltmesi: kulübün görünen verisi (ad, kısaltma, renkler, stadyum adı).
 * Sahiplik ve bot durumu bu uçla değişmez.
 */
export const AdminClubChangesSchema = ClubSchema.pick({
  name: true,
  shortName: true,
  primaryColor: true,
  secondaryColor: true,
  stadiumName: true,
})
  .partial()
  .strict()
  .refine((c) => Object.keys(c).length > 0, "En az bir alan değişmeli");
export type AdminClubChanges = z.infer<typeof AdminClubChangesSchema>;

/** Admin yüklenen bir armayı kaldırır (uygunsuz görsel); menajer o sezon yeniden seçebilir. */
export const AdminRemoveCrestBodySchema = z.object({ reason: ReasonSchema }).strict();
export type AdminRemoveCrestBody = z.infer<typeof AdminRemoveCrestBodySchema>;

/** Admin yüklenen bir forma görselini kaldırır: gerekçe ve formanın yüzü (verilmezse ön yüz). */
export const AdminRemoveKitImageBodySchema = z
  .object({ reason: ReasonSchema, side: KitImageSideSchema.optional() })
  .strict();
export type AdminRemoveKitImageBody = z.infer<typeof AdminRemoveKitImageBodySchema>;

/**
 * Hiçbir alan değişmiyorsa 400 `no_changes`; ad ya da kısaltma başka kulüpte varsa (büyük/küçük
 * harf duyarsız) 409 `club_name_taken`. İşlem kaydı: `club.update`, hedef kulüp id'si; `before`/
 * `after` yalnızca değişen alanlar, `after` ayrıca `reason`.
 */
export const AdminUpdateClubBodySchema = z
  .object({ changes: AdminClubChangesSchema, reason: ReasonSchema })
  .strict();

/** Admin bütçe düzeltmesinde bir seferde en çok bu kadar eklenir ya da düşülür (€). */
export const ADMIN_BUDGET_ADJUST_MAX = 100_000_000;

/**
 * Bütçe düzeltmesi (kullanıcı isteği, 2026-12-21; GAME_DESIGN › Admin paneli): admin gerekçe
 * yazarak kulübün bütçesine para ekler (artı) ya da düşer (eksi). Bütçe hareketi
 * (`adminAdjustment`) ve işlem kaydı (`club.budget`) olarak yazılır. Tutar sıfır olamaz.
 */
export const AdminAdjustBudgetBodySchema = z
  .object({
    amount: z
      .number()
      .int()
      .min(-ADMIN_BUDGET_ADJUST_MAX)
      .max(ADMIN_BUDGET_ADJUST_MAX)
      .refine((v) => v !== 0, "Tutar sıfır olamaz"),
    reason: ReasonSchema,
  })
  .strict();
export type AdminAdjustBudgetBody = z.infer<typeof AdminAdjustBudgetBodySchema>;

/**
 * Kulübü bota devret (GAME_DESIGN › Ayrılan menajer): menajer kulüpten çıkar, kulüp bot kurallarına
 * geçer. Kulüp sonra davetle yeni bir menajere verilebilir.
 */
export const AdminReleaseClubBodySchema = z.object({ reason: ReasonSchema }).strict();
export type AdminReleaseClubBody = z.infer<typeof AdminReleaseClubBodySchema>;

/**
 * Bot takımı sil ve çöp kutusu (Halit kararı, 2026-12-03; GAME_DESIGN › Takım silme ve çöp
 * kutusu). Yalnızca sahibi olmayan bot takım, yalnızca sezon başlamadan (bu sezon hiç lig ya da
 * kupa maçı oynanmamışken) silinir. Silinen takım kadrosu, tesisleri ve bütçesiyle çöp kutusuna
 * gider; gerekçe yazılarak geri alınabilir (yine yalnızca sezon başlamadan). Silme ve geri alma
 * sonrasında bu sezonun fikstürü kalan takımlarla yeniden çekilir.
 *
 * Hatalar: 404 `not_found`, 409 `club_not_bot` (sahibi var ya da bot değil), 409
 * `club_reserved` (bekleyen bir davet bu kulüp için), 409 `season_started`; geri almada 409
 * `club_name_taken` (ad ya da kısaltma artık başka kulüpte), 409 `league_full`. İşlem kaydı:
 * `club.delete` (`after.reason`), `club.restore` (`after.reason`); hedef kulüp id'si.
 */
export const AdminDeleteClubBodySchema = z.object({ reason: ReasonSchema }).strict();
export type AdminDeleteClubBody = z.infer<typeof AdminDeleteClubBodySchema>;
export const AdminRestoreClubBodySchema = z.object({ reason: ReasonSchema }).strict();
export type AdminRestoreClubBody = z.infer<typeof AdminRestoreClubBodySchema>;

/** Çöp kutusundaki takım (en yeni silinen önce). */
export const TrashedClubSchema = z
  .object({
    club: ClubSchema,
    deletedAt: IsoDateTimeSchema,
    reason: z.string(),
    playerCount: z.number().int().min(0),
  })
  .strict();
export type TrashedClub = z.infer<typeof TrashedClubSchema>;

/**
 * Admin duyurusu (Halit kararı, 2026-12-03; GAME_DESIGN › Duyurular): haber akışında herkese
 * `announcement` ("Duyuru") türüyle, yazar "Lig yönetimi" olarak görünür. Sunucuya giren her
 * güncelleme yayından sonra bu yolla ilan edilir. İşlem kaydı: `news.announce` (`after.title`).
 */
export const ANNOUNCEMENT_TITLE_MAX = 120;
export const ANNOUNCEMENT_BODY_MAX = 2000;
export const AdminCreateAnnouncementBodySchema = z
  .object({
    title: z.string().trim().min(3).max(ANNOUNCEMENT_TITLE_MAX),
    body: z.string().trim().min(1).max(ANNOUNCEMENT_BODY_MAX),
  })
  .strict();
export type AdminCreateAnnouncementBody = z.infer<typeof AdminCreateAnnouncementBodySchema>;

/**
 * Bot takım gücü (Halit kararı): 5 seviye. Her seviye ilk 11'in hedef ortalama MY'sidir ve
 * `settings` › `bot.strength.<seviye>` anahtarından okunur (varsayılan 55 / 62 / 68 / 74 / 80; Halit kararı, 2026-12-05).
 */
export const BOT_STRENGTHS = ["veryWeak", "weak", "average", "strong", "veryStrong"] as const;
export const BotStrengthSchema = z.enum(BOT_STRENGTHS);
export type BotStrength = z.infer<typeof BotStrengthSchema>;
export const BOT_STRENGTH_LABELS: Record<BotStrength, string> = {
  veryWeak: "Çok zayıf",
  weak: "Zayıf",
  average: "Orta",
  strong: "Güçlü",
  veryStrong: "Çok güçlü",
};
export const botStrengthSettingKey = (s: BotStrength) => `bot.strength.${s}`;

/**
 * Admin bot takım oluşturur: kulüp ve seçilen güce göre üretilmiş tam kadro (oyuncular normal
 * üreticiyle, gizli değerleriyle birlikte sunucuda). Sezon sürerken oluşturulan bot **sonraki
 * sezon** lige ve kupaya katılır (Halit kararı); fikstür bozulmaz. Toplam kulüp sayısı
 * `settings` › `league.maxClubs` (varsayılan 25) ile sınırlı.
 */
export const AdminCreateBotClubBodySchema = ClubSchema.pick({
  name: true,
  shortName: true,
  primaryColor: true,
  secondaryColor: true,
  stadiumName: true,
})
  .extend({
    name: z.string().trim().min(2).max(40),
    stadiumName: z.string().trim().min(2).max(40),
    strength: BotStrengthSchema,
  })
  .strict();
export type AdminCreateBotClubBody = z.infer<typeof AdminCreateBotClubBodySchema>;

/**
 * Hatalar: 409 `club_name_taken` (ad ya da kısaltma başka kulüpte, büyük/küçük harf duyarsız),
 * 409 `league_full`. İşlem kaydı: `club.create`, hedef yeni kulüp id'si; `after`: `name`,
 * `shortName`, `strength`, `startingElevenAbility`, `joinsSeason`.
 */
export const CreatedBotClubSchema = z
  .object({
    club: ClubSchema,
    strength: BotStrengthSchema,
    /** Üretilen kadronun otomatik dizilimdeki ilk 11 ortalama MY'si (açık değer). */
    startingElevenAbility: z.number().min(1).max(100),
    playerCount: z.number().int().min(1),
    /** Lige ve kupaya katılacağı sezon. */
    joinsSeason: z.number().int().min(1),
  })
  .strict();
export type CreatedBotClub = z.infer<typeof CreatedBotClubSchema>;

/**
 * Adminin maç günü hızı (GAME_DESIGN › Maç izleme kuralları › Admin'in maç günü hızı; Halit
 * kararı, 2026-12-04; 30x / 60x ve maç sırasında değiştirme: Hamıbıra kararı, 2026-12-04).
 *
 * Maç günü, lig saat dilimindeki (`league.timezone`) takvim günüdür; o gün başlayan bütün maçlar
 * (lig ve kupa) aynı hızda oynar. Varsayılan 1x'tir: menajerler 2x isteyebilir. 1x dışındaki hızda
 * menajer hız işlemleri kapanır. Hız günün maçları sürerken de değişebilir: yayındaki maçlar hemen
 * yeni hıza geçer, başlamamış olanlar bu hızla başlar.
 */
export const MatchdaySpeedSchema = z
  .object({
    day: DateOnlySchema,
    speed: LiveSpeedSchema,
    /** Günün ilk maçının saati. */
    firstKickoff: IsoDateTimeSchema,
    /** Günün maç sayısı (ertelenen ve iptal edilenler hariç). */
    fixtures: z.number().int().min(1),
    /** Şu an yayında olan maç sayısı. */
    live: z.number().int().min(0),
    /** Biten maç sayısı. */
    played: z.number().int().min(0),
  })
  .strict();
export type MatchdaySpeed = z.infer<typeof MatchdaySpeedSchema>;

/**
 * Salı Turnuvası'nın yayın hızı (Halit isteği, 2026-12-29): seçilmediyse `tournament.speed` (2x).
 * Turnuva sürerken değişirse yayındaki maçlar hemen geçer, sonraki turlar bu hızla başlar.
 */
export const TournamentSpeedSchema = z
  .object({
    id: IdSchema,
    startsAt: IsoDateTimeSchema,
    speed: LiveSpeedSchema,
    /** Şu an yayında olan turnuva maçı sayısı. */
    live: z.number().int().min(0),
  })
  .strict();
export type TournamentSpeed = z.infer<typeof TournamentSpeedSchema>;

export const MatchdaySpeedsSchema = z
  .object({
    /** Seçilebilecek hızlar, artan (`settings` › `live.adminSpeeds`; her zaman 1x dahil). */
    speeds: z.array(LiveSpeedSchema),
    /** Bitmemiş maçı olan günler, tarihe göre; en çok `MATCHDAY_SPEED_DAYS`. */
    days: z.array(MatchdaySpeedSchema),
    /** Kaydı açık ya da oynanan Salı Turnuvası; yoksa null. */
    tournament: TournamentSpeedSchema.nullable().optional(),
  })
  .strict();
export type MatchdaySpeeds = z.infer<typeof MatchdaySpeedsSchema>;

/** Hız listesinde gösterilen en fazla maç günü. */
export const MATCHDAY_SPEED_DAYS = 60;

/**
 * Hatalar: 400 `invalid_speed` (`live.adminSpeeds` içinde değil), 404 `not_found` (o gün maç
 * yok), 409 `matchday_finished` (günün bütün maçları bitti). İşlem kaydı: `matchday.speed`, hedef
 * gün; `before` / `after`: `speed`, `after.liveFixtures`: hemen yeni hıza geçen maç sayısı. Hız
 * değişmezse kayıt yazılmaz.
 */
export const SetMatchdaySpeedBodySchema = z.object({ speed: LiveSpeedSchema }).strict();
export type SetMatchdaySpeedBody = z.infer<typeof SetMatchdaySpeedBodySchema>;
