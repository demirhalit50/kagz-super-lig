import { z } from "zod";
import { IdSchema } from "./common";
import { DivisionSchema } from "./divisions";
import { KitDesignSchema } from "./kit";

/** Saha ölçüleri desimetre cinsinden (105 m × 68 m). Ev sahibi x = PITCH_LENGTH yönüne hücum eder. */
export const PITCH_LENGTH = 1050;
export const PITCH_WIDTH = 680;
/** Konum örnekleme aralığı (saniye). Saniyede 2 örnek. */
export const FRAME_INTERVAL_SECONDS = 0.5;

export const SideSchema = z.enum(["home", "away"]);
export type Side = z.infer<typeof SideSchema>;

const Coord = z.number().int();
export const PointSchema = z.tuple([Coord, Coord]);
export type Point = z.infer<typeof PointSchema>;

/** 11 oyuncunun düz konum dizisi: [x0, y0, x1, y1, …], dizilim yuvası sırasında. */
const TeamCoordsSchema = z.array(Coord).length(22);

/** Belirli bir andaki top ve 22 oyuncunun konumu. */
export const PositionFrameSchema = z
  .object({
    /** Maç saati (saniye). */
    t: z.number().min(0),
    ball: PointSchema,
    /**
     * Topun yerden yüksekliği (desimetre): yalnızca havadan giden topta (uzun top, orta); yerdeyse
     * alan yok. Yalnızca görsel (2D'de top büyür, gölgesi yerde kalır). İsteğe bağlı: eski maçların
     * kayıtlarında yoktur.
     */
    ballHeight: z.number().int().min(0).optional(),
    home: TeamCoordsSchema,
    away: TeamCoordsSchema,
  })
  .strict();
export type PositionFrame = z.infer<typeof PositionFrameSchema>;

export const MATCH_EVENT_TYPES = [
  "kickoff",
  "pass",
  "longBall",
  "dribble",
  "cross",
  "tackle",
  "interception",
  "foul",
  "freeKick",
  "corner",
  "shot",
  "save",
  "miss",
  "block",
  "goal",
  "halfTime",
  "fullTime",
  // Faz 1 › oyuncu durumu ve nadir olaylar (GAME_DESIGN › Nadir olaylar). Yalnızca eklendi.
  /** Sarı kart; `side`/`playerId` kartı gören oyuncu. */
  "yellowCard",
  /** Kırmızı kart (doğrudan ya da ikinci sarı). Oyuncu oyundan çıkar, takım eksik kalır. */
  "redCard",
  /** Sakatlık; `side`/`playerId` sakatlanan oyuncu. */
  "injury",
  /** Penaltı kazanıldı; `side`/`playerId` atacak oyuncu. Ardından `shot` gelir. */
  "penalty",
  /**
   * Kendi kalesine gol; `side`/`playerId` topu kendi kalesine sokan savunmacı. Ardından golü
   * kazanan takımın `goal` olayı gelir (`side` = yararlanan takım, `playerId` = aynı savunmacı).
   */
  "ownGoal",
  /** Kaleci hatası; `side`/`playerId` kaleci. Ardından rakibin `goal` olayı gelir. */
  "keeperError",
  // Faz 1 › oyuncu değişikliği ve senaryo taktikleri. Yalnızca eklendi.
  /** Oyuncu değişikliği; `playerId` giren, `targetPlayerId` çıkan oyuncu. */
  "substitution",
  /**
   * Senaryo taktiğine geçiş ya da asıl taktiğe dönüş (GAME_DESIGN › Senaryo taktikleri); `side`
   * taktiği değişen takım. Hangi senaryo olduğu o anki skordan anlaşılır (geride / önde / eşit).
   */
  "tacticChange",
  /**
   * Kavga (GAME_DESIGN › Derbiler › Kavga): kartla biten bir faulün ardından iki takımın oyuncuları
   * birbirine girer. `side`/`playerId` kavgayı başlatan, `targetPlayerId` karşısındaki (faulü yapan
   * ya da faule uğrayan; diğer takımdan). Oyuncular 20–30 sn olay yerinde itişir; ardından gelen
   * `yellowCard` / `redCard` olayları kavganın kartlarıdır. Maçta en çok bir kez. Yalnızca eklendi.
   */
  "brawl",
  // 3D tekrar için duran toplar (Halit isteği, 2026-12-05). Yalnızca eklendi: eski maçlarda yok.
  /**
   * Taç atışı: top yan çizgiden çıktı (GAME_DESIGN › Taç). `side`/`playerId` atan oyuncu; olayın
   * `t`'si top atanın eline geçtiği an. Ardından atışın kendisi aynı oyuncunun `pass` olayı olarak
   * gelir (`t` topun elden çıktığı an; araya girilirse hedefsiz `pass` ve rakibin `interception`ı),
   * uzun taçta `longThrow` olarak. 3D'de atan oyuncu taç hareketini yapar.
   */
  "throwIn",
  /**
   * Aut atışı: top kale çizgisinden atak yapan takımla çıktı (`miss` ya da savunmanın sektirmediği
   * top). `side`/`playerId` kaleci; ardından atış `pass` ya da `longBall` olarak gelir (aynı kaleci).
   * 3D'de kaleci topu yere koyar, sonra vurur.
   */
  "goalKick",
  /**
   * Uzun taç (GAME_DESIGN › Taç): `throwIn`'in ardından, `pass` yerine gelen atış; top ceza
   * sahasına fırlatılır. `side`/`playerId` atan (`throwIn`'deki oyuncu), `targetPlayerId` topa
   * yükselen arkadaş (ardından onun şutu gelir); savunma uzaklaştırırsa null. Yalnızca eklendi.
   */
  "longThrow",
  /**
   * Ofsayt (GAME_DESIGN › Ofsayt): arkaya atılan topta (hedefsiz `pass` ya da `longBall`) koşan
   * oyuncu ofsaytta yakalandı. `side`/`playerId` ofsayta düşen oyuncu; ardından rakibin `freeKick`
   * olayı gelir. Yalnızca eklendi: eski maçlarda yok.
   */
  "offside",
  /**
   * Eklenen süre duyurusu (GAME_DESIGN › Uzatma dakikaları): devrenin normal süresi doldu (45:00 /
   * 90:00), hakem `added` dakika ekledi. `side`/`playerId` null. Yalnızca eklendi: eski maçlarda yok.
   */
  "addedTime",
] as const;
export const MatchEventTypeSchema = z.enum(MATCH_EVENT_TYPES);
export type MatchEventType = z.infer<typeof MatchEventTypeSchema>;

/**
 * Şutun vuruş tipi (GAME_DESIGN › Vuruş tipi): ayak, kafa, vole (havadaki topa ayakla), rövaşata,
 * serbest vuruş, penaltı. 2D / 3D tekrar ve maç anlatımı kullanır.
 */
export const SHOT_KINDS = ["foot", "header", "volley", "bicycle", "freeKick", "penalty"] as const;
export const ShotKindSchema = z.enum(SHOT_KINDS);
export type ShotKind = z.infer<typeof ShotKindSchema>;

/**
 * Direğe çarpan şut (GAME_DESIGN › Direk): yan direk ya da üst direk. Top direkten auta gider.
 */
export const WOODWORK_KINDS = ["post", "bar"] as const;
export const WoodworkSchema = z.enum(WOODWORK_KINDS);
export type Woodwork = z.infer<typeof WoodworkSchema>;

export const MatchEventSchema = z
  .object({
    /** Olay sırası (0'dan başlar). */
    seq: z.number().int().min(0),
    /** Maç saati (saniye). */
    t: z.number().min(0),
    /**
     * Maç dakikası. Eklenen sürede devrenin son dakikasında kalır (45 / 90) ve `added` doludur.
     * `t` geçen süredir (eklenen süre dahil); ikinci yarı `halfTime` olayının `t`'sinde başlar.
     */
    minute: z.number().int().min(0),
    /**
     * Eklenen sürenin kaçıncı dakikası (GAME_DESIGN › Uzatma dakikaları): "45+2" → `minute` 45,
     * `added` 2. `addedTime`, `halfTime` ve `fullTime` olaylarında eklenen toplam dakika. Normal
     * sürede ve eski maçlarda yok.
     */
    added: z.number().int().min(1).max(30).optional(),
    type: MatchEventTypeSchema,
    /** Olayı yapan takım (devre arası gibi olaylarda null). */
    side: SideSchema.nullable(),
    playerId: IdSchema.nullable(),
    /**
     * Pasın alıcısı, müdahale edilen oyuncu vb. Gol olayında asist yapan oyuncu (yoksa null);
     * oyuncu değişikliğinde çıkan oyuncu.
     */
    targetPlayerId: IdSchema.nullable(),
    /** 3×3 bölge: 0–8, ev sahibinin hücum yönüne göre (0 = ev sahibi sol-geri). */
    zone: z.number().int().min(0).max(8).nullable(),
    /** Şutlarda beklenen gol değeri. */
    xg: z.number().min(0).max(1).nullable(),
    /**
     * Gol zorluk puanı (0–100; yalnızca gol olaylarında, kendi kalesine gol hariç). Haftanın golü
     * adaylarını belirler (GAME_DESIGN). İsteğe bağlı: eski maçlarda yok.
     */
    difficulty: z.number().int().min(0).max(100).optional(),
    /** Şutun vuruş tipi (yalnızca şut olaylarında). İsteğe bağlı: eski maçlarda yok. */
    shotKind: ShotKindSchema.optional(),
    /**
     * Şut direğe çarptı (yalnızca `miss` olaylarında, direkten dönen şutta). İsteğe bağlı: eski
     * maçlarda ve direğe çarpmayan şutlarda yok.
     */
    woodwork: WoodworkSchema.optional(),
    /** Olay anındaki top ve 22 oyuncunun konumu. */
    snapshot: PositionFrameSchema,
  })
  .strict();
export type MatchEvent = z.infer<typeof MatchEventSchema>;

const SidePair = <T extends z.ZodTypeAny>(s: T) => z.object({ home: s, away: s }).strict();

export const MatchStatsSchema = z
  .object({
    possession: SidePair(z.number().min(0).max(100)),
    shots: SidePair(z.number().int().min(0)),
    shotsOnTarget: SidePair(z.number().int().min(0)),
    xg: SidePair(z.number().min(0)),
    fouls: SidePair(z.number().int().min(0)),
    corners: SidePair(z.number().int().min(0)),
    /** Ofsayta düşme sayısı (GAME_DESIGN › Ofsayt). İsteğe bağlı: eski maçlarda yok. */
    offsides: SidePair(z.number().int().min(0)).optional(),
  })
  .strict();
export type MatchStats = z.infer<typeof MatchStatsSchema>;

export const ScoreSchema = SidePair(z.number().int().min(0));
export type Score = z.infer<typeof ScoreSchema>;

export const LineupEntrySchema = z
  .object({
    slot: z.number().int().min(0).max(10),
    playerId: IdSchema,
    shirtNumber: z.number().int().nullable(),
    name: z.string(),
    position: z.string(),
  })
  .strict();
export type LineupEntry = z.infer<typeof LineupEntrySchema>;

/** Yedek: ilk 11 dışında maç kadrosunda olan oyuncu (yuvası yok). */
export const BenchEntrySchema = LineupEntrySchema.omit({ slot: true });
export type BenchEntry = z.infer<typeof BenchEntrySchema>;

export const MatchLineupsSchema = z
  .object({
    /** İlk 11 (yuva sırasında). */
    home: z.array(LineupEntrySchema).length(11),
    away: z.array(LineupEntrySchema).length(11),
    /**
     * Yedekler. Oyuna giren yedeklerin adı için gerekir (oyuncu değişikliği). İsteğe bağlı: eski
     * maçlarda yok.
     */
    bench: SidePair(z.array(BenchEntrySchema).max(7)).optional(),
  })
  .strict();
export type MatchLineups = z.infer<typeof MatchLineupsSchema>;

/**
 * `live`: maç simüle edildi ve ortak saatle yayında. Bu sırada `getMatch` olay, istatistik, skor
 * ve seed döndürmez; `getMatchReplay` 409 `match_live` verir. Veri yalnızca canlı akıştan gelir.
 * Yayın bitince `played`.
 * `cancelled`: admin maçı "oynanmamış" sayarak iptal etti (bkz. `CancelFixtureBodySchema`);
 * kimse puan almaz. Hükmen iptal `played` + `forfeit: true` olur.
 */
export const FIXTURE_STATUSES = [
  "scheduled",
  "locked",
  "live",
  "played",
  "postponed",
  "cancelled",
] as const;
export const FixtureStatusSchema = z.enum(FIXTURE_STATUSES);
export type FixtureStatus = z.infer<typeof FixtureStatusSchema>;

/** Maçın ait olduğu yarışma (GAME_DESIGN › Lig kupası). */
/** `playoff`: iki lig varken Süper Lig – 1. Lig play-off maçı (bkz. `divisions.ts`). */
/** `friendly`: dostluk maçı (bkz. `friendly.ts`); hiçbir lig hesabına girmez, fikstür listesinde yok. */
/**
 * `tournament`: Salı Turnuvası maçı (bkz. `tournament.ts`); dostluk maçı gibi hiçbir hesaba girmez,
 * eşleşmeler `getTournament` ucundadır.
 */
export const COMPETITIONS = ["league", "cup", "playoff", "friendly", "tournament"] as const;
export const CompetitionSchema = z.enum(COMPETITIONS);
export type Competition = z.infer<typeof CompetitionSchema>;

export const FixtureSchema = z
  .object({
    id: IdSchema,
    season: z.number().int().min(1),
    round: z.number().int().min(1),
    homeClubId: IdSchema,
    awayClubId: IdSchema,
    scheduledAt: z.string(),
    status: FixtureStatusSchema,
    /** Commit: seed'in sha256 özeti. Maçtan önce herkese açık. */
    seedHash: z.string(),
    /**
     * Commit: taktik kilidinde dondurulan maç girdisinin özeti (bkz. `verification.ts`). Kilitten
     * önce null. İsteğe bağlı (geriye uyumlu).
     */
    inputHash: z.string().nullable().optional(),
    score: ScoreSchema.nullable(),
    /**
     * Yoksa "league". Kupa maçında `round` kupa turunun sırasıdır (1–4); ayrıntı `getCup` ucunda.
     * Faz 7'de eklendi, isteğe bağlı (geriye uyumlu).
     */
    competition: CompetitionSchema.optional(),
    /** İki lig oynanan sezonda lig maçının ligi; tek ligde ve kupada alan yok. */
    division: DivisionSchema.optional(),
    /**
     * Admin hükmen iptali: maç oynanmadı, skor 3-0 yazıldı (bkz. `CancelFixtureBodySchema`).
     * Olay, istatistik ve tekrar yok. Yoksa false. İsteğe bağlı (geriye uyumlu).
     */
    forfeit: z.boolean().optional(),
  })
  .strict();
export type Fixture = z.infer<typeof FixtureSchema>;

/** Oyuncu maç puanı (1–10, bir ondalık). GAME_DESIGN > Maç sonu raporu. */
export const PlayerRatingSchema = z
  .object({ playerId: IdSchema, rating: z.number().min(1).max(10) })
  .strict();
export type PlayerRating = z.infer<typeof PlayerRatingSchema>;

export const MatchRatingsSchema = SidePair(z.array(PlayerRatingSchema));
export type MatchRatings = z.infer<typeof MatchRatingsSchema>;

/** Penaltı atışlarındaki bir vuruş (maç içindeki penaltı değil; berabere biten eleme maçı). */
export const ShootoutKickSchema = z
  .object({ side: SideSchema, playerId: IdSchema, scored: z.boolean() })
  .strict();
export type ShootoutKick = z.infer<typeof ShootoutKickSchema>;

export const MatchDetailSchema = z
  .object({
    fixture: FixtureSchema,
    /** Reveal: seed yalnızca maç oynandıktan sonra döner. */
    seed: z.string().nullable(),
    stats: MatchStatsSchema.nullable(),
    lineups: MatchLineupsSchema.nullable(),
    events: z.array(MatchEventSchema),
    /**
     * Oyuncu puanları ve maçın oyuncusu. İsteğe bağlı: motor puan üretene kadar sunucu bu
     * alanları göndermez; web mock'la çalışır.
     */
    ratings: MatchRatingsSchema.nullable().optional(),
    playerOfTheMatchId: IdSchema.nullable().optional(),
    /**
     * Maçta giyilen formalar (GAME_DESIGN › Forma tasarımı › Maçta hangi forma). Taktik kilidinde
     * maç girdisine dondurulur (`matchKits`); sonradan forma değişse de maç aynı formayla görünür.
     * Görsel adresi (`imageUrl`) gönderilmez. İsteğe bağlı: yoksa web kulüplerin formasından
     * `matchKits` ile hesaplar.
     */
    kits: SidePair(KitDesignSchema).optional(),
    /**
     * Maç kadrosundaki oyuncuların vuruş gücü (1–20; oyuncu id → `shotPower`): herkese açık Şut ve
     * Güç özelliğinin maça girdiği değer. Yalnızca gösterilen şut hızı için (`shot-speed.ts`).
     * İsteğe bağlı: yoksa ortalama güç sayılır.
     */
    shotPowers: z.record(IdSchema, z.number().min(1).max(20)).optional(),
    /**
     * Penaltı atışları (kupa, play-off, Salı Turnuvası), yalnızca maç oynandıktan sonra. `kicks`
     * atış sırasındadır; atışların kaydedilmediği eski maçlarda boştur. Atış yoksa alan gelmez.
     */
    shootout: z
      .object({ score: ScoreSchema, kicks: z.array(ShootoutKickSchema) })
      .strict()
      .optional(),
  })
  .strict();
export type MatchDetail = z.infer<typeof MatchDetailSchema>;

/** Kondisyon yüzdesi (0–100). Maç ekranında %60 altı sarı gösterilir. */
const ConditionValue = z.number().min(0).max(100);

/**
 * Bir maç dakikasındaki 11+11 oyuncunun kondisyonu, dizilim yuvası sırasında. `minute` geçen
 * dakikadır (olayların `t / 60`'ı; eklenen süre dahil): 90 dakikalık maçta 0'dan 90 + eklenen
 * sürelere kadar (GAME_DESIGN › Uzatma dakikaları).
 */
export const ConditionSampleSchema = z
  .object({
    minute: z.number().int().min(0).max(140),
    home: z.array(ConditionValue).length(11),
    away: z.array(ConditionValue).length(11),
  })
  .strict();
export type ConditionSample = z.infer<typeof ConditionSampleSchema>;

export const MatchReplaySchema = z
  .object({
    fixtureId: IdSchema,
    frameInterval: z.number(),
    frames: z.array(PositionFrameSchema),
    /**
     * Dakika başına oyuncu kondisyonu (dakikaya göre sıralı). İsteğe bağlı: motor maç içi
     * kondisyonu üretene kadar (Faz 1 [B]) sunucu bu alanı göndermez; web mock'la çalışır.
     */
    condition: z.array(ConditionSampleSchema).optional(),
  })
  .strict();
export type MatchReplay = z.infer<typeof MatchReplaySchema>;
