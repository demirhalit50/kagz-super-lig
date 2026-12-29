import type { BigMomentKind, GeneratedPlayer } from "@kagz/engine";
import type { StoredKits } from "../domain/kits";
import type { StoredMascot } from "../domain/mascot";
import type {
  AiProvider,
  AttributeKey,
  Attributes,
  AwardKind,
  AgeOutDecision,
  Auction,
  AnalystAttributes,
  ClubSongKind,
  CoachAttributes,
  CommentaryLine,
  Competition,
  CrestTemplate,
  CupRoundKey,
  Division,
  EmailTopic,
  InboxTopic,
  PushTopic,
  SealLeaf,
  FeedPostKind,
  FinanceKind,
  LoanPlan,
  GroupInviteRole,
  InviteRole,
  KitImageSide,
  KitKind,
  KitPattern,
  Lot,
  ConditionSample,
  MatchInput,
  MatchLineups,
  MatchRatings,
  MatchStats,
  MoraleReason,
  NewsKind,
  Position,
  PressOption,
  PressTone,
  PositionFrame,
  ShotKind,
  Woodwork,
  ShootoutKick,
  SpeedChange,
  SponsorOffer,
  SponsorOfferKind,
  LiveTacticOrder,
  LiveSpeed,
  Tactic,
  TensionReason,
  FriendlyStatus,
  TournamentCancelReason,
  TournamentSize,
  TournamentStatus,
  TradeKind,
  TradeSide,
  TradeStatus,
  TrainingFocus,
  YouthLineup,
  YouthResult,
} from "@kagz/shared";
import type { SeasonGoalKind, SeasonGoalProgress, SeasonGoalStatus } from "@kagz/shared";
import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  check,
  customType,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const id = () => uuid("id").primaryKey().defaultRandom();
/** Ham bayt sütunu (postgres.js `Buffer` döner). */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

export const userRole = pgEnum("user_role", ["player", "admin", "guest"]);
export const inviteKind = pgEnum("invite_kind", ["new", "reset"]);
export const agingProfile = pgEnum("aging_profile", ["early", "normal", "late"]);
export const personality = pgEnum("personality", [
  "standard",
  "ambitious",
  "lazy",
  "professional",
  "mediaDarling",
]);
export const fixtureStatus = pgEnum("fixture_status", [
  "scheduled",
  "locked",
  /** Simüle edildi, ortak saatle yayında; sonuç yayın bitince (`played`) açıklanır. */
  "live",
  "played",
  "postponed",
  /**
   * Admin "oynanmamış say" iptali (GAME_DESIGN › Maç iptali): kimse puan almaz. Sezonun bitmesi
   * için `played` gibi sayılır (`league/fixture-status.ts`). Hükmen iptal `played` + `forfeit`tir.
   */
  "cancelled",
]);
export const squadType = pgEnum("squad_type", ["first", "paf"]);
export const facilityType = pgEnum("facility_type", ["stadium", "academy", "scoutNetwork"]);
/** Aday listesinin türü: antrenör ya da genç yetenek avcısı (avcısı sonraki iş). */
export const staffKind = pgEnum("staff_kind", ["coach", "scout", "analyst"]);
export const auctionStatus = pgEnum("auction_status", ["scheduled", "open", "closed", "cancelled"]);

// --- Kullanıcılar ve oturumlar ---

export const users = pgTable("users", {
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  /** Menajer son görülmesini listede gizledi (kendi tercihi). */
  lastSeenHidden: boolean("last_seen_hidden").notNull().default(false),
  id: id(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  displayName: text("display_name").notNull(),
  role: userRole("role").notNull().default("player"),
  /**
   * Yalnızca misafirde (`role: guest`): favori takım. Geçmişi `favorite_history`'dedir (ödül,
   * maçın taktik kilidi anındaki favoriye göre verilir). FK `favorite_history` üzerinden denetlenir.
   */
  favoriteClubId: uuid("favorite_club_id"),
  /**
   * Admin iki faktörlü doğrulama (auth/totp.ts). Anahtarlar şifreli saklanır (auth/secret-box.ts)
   * ve hiçbir yanıtta dönmez. `totpSecret` doluysa kurulum tamamdır; `totpPendingSecret` henüz
   * onaylanmamış kurulumdur. `totpLastStep`: son kabul edilen kodun adımı (tekrar kullanım yok).
   */
  totpSecret: text("totp_secret"),
  totpPendingSecret: text("totp_pending_secret"),
  totpLastStep: bigint("totp_last_step", { mode: "number" }),
  createdAt: createdAt(),
});

export const sessions = pgTable(
  "sessions",
  {
    /** Çerezdeki token'ın sha256 özeti. Token'ın kendisi saklanmaz. */
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** Bu oturumda TOTP kodunun en son doğrulandığı an (admin uçları için). */
    totpVerifiedAt: timestamp("totp_verified_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

/**
 * Tek kullanımlık davet / şifre belirleme bağlantıları (shared `invite.ts`). Bağlantıdaki kod
 * saklanmaz; yalnızca özeti durur (veritabanını gören bağlantıyı kullanamaz).
 */
export const invites = pgTable(
  "invites",
  {
    /** Bağlantıdaki kodun sha256 özeti. */
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    displayName: text("display_name").notNull(),
    kind: inviteKind("kind").notNull(),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** Bağlantı kullanılınca kişinin sahibi olacağı kulüp (GAME_DESIGN › Davet ve kulüp). */
    clubId: uuid("club_id").references(() => clubs.id, { onDelete: "set null" }),
    /** Şifre belirlenince hesabın rolü; null ise rol değişmez (yeni hesapta `player`). */
    role: text("role").$type<InviteRole>(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** Doluysa bağlantı kullanılmıştır (bir daha geçmez). */
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("invites_email_idx").on(t.email)],
);

/**
 * "Şifremi unuttum" bağlantıları (GAME_DESIGN › Teknik notlar › E-posta; sözleşme shared
 * `password-reset.ts`). Kişinin tek açık bağlantısı olur; yenisi istenince eskisi silinir.
 */
export const passwordResets = pgTable(
  "password_resets",
  {
    /** Bağlantıdaki kodun sha256 özeti. Kodun kendisi saklanmaz. */
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** Doluysa bağlantı kullanılmıştır (bir daha geçmez). */
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("password_resets_user_idx").on(t.userId)],
);

/**
 * Kişinin e-posta tercihleri (GAME_DESIGN › Teknik notlar › E-posta; shared `email.ts`). Satırı
 * olmayan kişi için hepsi açık.
 */
export const emailPreferences = pgTable("email_preferences", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  /** Maç başlıyor e-postası (Burak isteği, 2026-12-20). */
  match: boolean("match").notNull().default(true),
  tactic: boolean("tactic").notNull().default(true),
  outbid: boolean("outbid").notNull().default(true),
  transferWindow: boolean("transfer_window").notNull().default(true),
  announcement: boolean("announcement").notNull().default(true),
  squad: boolean("squad").notNull().default(true),
  training: boolean("training").notNull().default(true),
  trade: boolean("trade").notNull().default(true),
  friendly: boolean("friendly").notNull().default(true),
  report: boolean("report").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Gönderilecek e-posta satırları (hatırlatma ve duyuru). Maç günü işi her dakika gönderir:
 * hatırlatmalar kişi başına saatte tek e-postada birleşir, duyurular hemen gider. `key` aynı olayın
 * iki kez yazılmasını önler (ör. `wave:<dönem>:<dalga>`). Gönderilen satır 14 gün sonra silinir.
 * E-posta adresi burada tutulmaz; gönderirken hesaptan okunur.
 */
export const emailOutbox = pgTable(
  "email_outbox",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    topic: text("topic").$type<EmailTopic>().notNull(),
    key: text("key").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    /** Sitede ilgili sayfa (ör. `/tactic`); e-postada bağlantı olur. */
    path: text("path"),
    createdAt: createdAt(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    attempts: integer("attempts").notNull().default(0),
  },
  (t) => [
    uniqueIndex("email_outbox_user_key").on(t.userId, t.key),
    index("email_outbox_pending").on(t.sentAt),
  ],
);

/**
 * Mesaj kutusu (GAME_DESIGN › Teknik notlar › Mesaj kutusu; shared `inbox.ts`). E-postayla aynı
 * olaylar buraya da yazılır (`inbox/notify.ts`); `key` aynı olayın iki kez yazılmasını önler.
 * `inbox.keepDays` günden eski satırlar silinir.
 */
export const inboxMessages = pgTable(
  "inbox_messages",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    topic: text("topic").$type<InboxTopic>().notNull(),
    key: text("key").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    path: text("path"),
    createdAt: createdAt(),
    readAt: timestamp("read_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("inbox_messages_user_key").on(t.userId, t.key),
    index("inbox_messages_user_created").on(t.userId, t.createdAt),
  ],
);

/**
 * Telefon bildirimi için kayıtlı cihazlar (GAME_DESIGN › Teknik notlar › Telefon bildirimi; shared
 * `push.ts`). `endpoint` tarayıcının bildirim servisindeki adrestir; aynı cihaz başka hesapla
 * kaydedilirse satır yeni hesaba geçer. Gönderimde "artık yok" yanıtı gelen satır silinir.
 */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("push_subscriptions_endpoint").on(t.endpoint),
    index("push_subscriptions_user").on(t.userId),
  ],
);

/** Kişinin bildirim türü tercihleri (shared `push.ts`). Satırı olmayan kişi için hepsi açık. */
export const pushPreferences = pgTable("push_preferences", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  match: boolean("match").notNull().default(true),
  tactic: boolean("tactic").notNull().default(true),
  outbid: boolean("outbid").notNull().default(true),
  transferWindow: boolean("transfer_window").notNull().default(true),
  squad: boolean("squad").notNull().default(true),
  trade: boolean("trade").notNull().default(true),
  friendly: boolean("friendly").notNull().default(true),
  training: boolean("training").notNull().default(true),
  report: boolean("report").notNull().default(true),
  voice: boolean("voice").notNull().default(true),
  troll: boolean("troll").notNull().default(true),
  announcement: boolean("announcement").notNull().default(true),
  tournament: boolean("tournament").notNull().default(true),
  feedComment: boolean("feed_comment").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Bildirim kaydı: her olay kişi başına bir kez değerlendirilir (`key`: `inbox:<mesaj>`,
 * `match:<fikstür>` ya da `voice:<ses bildirimi>`). `sent` false: tercih kapalı, saatlik sınır ya da
 * gönderilemedi (olay mesaj kutusunda kalır). Gece (sessiz saat) maç dışındaki olay kaydedilmez,
 * sessiz saat bitince değerlendirilir. Saatlik sınır `sent` satırlarından sayılır. 14 gün sonra
 * silinir.
 */
export const pushLog = pgTable(
  "push_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    topic: text("topic").$type<PushTopic>().notNull(),
    sent: boolean("sent").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("push_log_user_key").on(t.userId, t.key),
    index("push_log_user_created").on(t.userId, t.createdAt),
  ],
);

/**
 * Grup davet bağlantıları (GAME_DESIGN › Grup davet bağlantısı): süresi dolana ya da iptal edilene
 * kadar herkes katılabilir. Kodun kendisi saklanmaz, yalnızca özeti durur.
 */
export const groupInvites = pgTable("group_invites", {
  id: id(),
  /** Bağlantıdaki kodun sha256 özeti. */
  tokenHash: text("token_hash").notNull().unique(),
  /** Katılanın rolü: menajer (kulübünü kurar) ya da misafir. */
  role: text("role").$type<GroupInviteRole>().notNull(),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  /** Bu bağlantıyla açılan hesap sayısı. */
  joinedCount: integer("joined_count").notNull().default(0),
  createdAt: createdAt(),
});

// --- Kulüpler ve oyuncular ---

export const clubs = pgTable(
  "clubs",
  {
    id: id(),
    /** Ligdeki (çöp kutusunda olmayan) kulüpler arasında tekil: bkz. `clubs_name_active`. */
    name: text("name").notNull(),
    shortName: text("short_name").notNull(),
    ownerUserId: uuid("owner_user_id")
      .unique()
      .references(() => users.id, { onDelete: "set null" }),
    isBot: boolean("is_bot").notNull().default(true),
    primaryColor: text("primary_color").notNull(),
    secondaryColor: text("secondary_color").notNull(),
    stadiumName: text("stadium_name").notNull(),
    /** Forma tipi (GAME_DESIGN › Kulüp kurma); null ise düz. */
    kitPattern: text("kit_pattern").$type<KitPattern>(),
    /**
     * Kulüp arması (GAME_DESIGN › Kulüp arması): şablon ya da yüklenen görsel (baytları
     * `club_crest_images`'te; `version` her yüklemede artar ve adresin önbelleğini yeniler). Null ise
     * kısaltmalı rozet.
     */
    crest: jsonb("crest").$type<CrestTemplate | { kind: "image"; version: number }>(),
    /**
     * Yüklenen görsellerin sayacı: kulüp başına hiç azalmaz (admin kaldırsa da), böylece yeni
     * yüklenen görsel, önbelleğe alınmış eski bir görselin adresini asla yeniden kullanmaz.
     */
    crestVersion: integer("crest_version").notNull().default(0),
    /** Sezonluk değiştirme hakkının harcandığı son sezon. */
    crestChangedSeason: integer("crest_changed_season"),
    /** Sıradaki seçim hakkı harcamaz: ilk seçim ve admin kaldırdıktan sonraki seçim. */
    crestFreeNext: boolean("crest_free_next").notNull().default(true),
    /** Kulüp sloganı (GAME_DESIGN › Kulüp maskotu ve sloganı); null ise yok. */
    slogan: text("slogan"),
    /**
     * Kulüp maskotu: şablon ya da yüklenen görsel (baytları `club_mascot_images`'te). Sürüm, sayaç ve
     * hak alanları armadakilerle aynı işi görür.
     */
    mascot: jsonb("mascot").$type<StoredMascot>(),
    mascotVersion: integer("mascot_version").notNull().default(0),
    mascotChangedSeason: integer("mascot_changed_season"),
    mascotFreeNext: boolean("mascot_free_next").notNull().default(true),
    /**
     * Formalar (GAME_DESIGN › Forma tasarımı): iç saha ve deplasman şablonu. İç saha deseni
     * `kitPattern`, zemini ve desen rengi kulübün renkleridir (burada yalnızca kol, yaka, numara).
     * Null ise tasarlanmamış: `defaultClubKits`.
     */
    kits: jsonb("kits").$type<StoredKits>(),
    /** Şablonların sezonluk değiştirme hakkı (armadaki alanlarla aynı iş). */
    kitsChangedSeason: integer("kits_changed_season"),
    kitsFreeNext: boolean("kits_free_next").notNull().default(true),
    /**
     * Yüklenen forma görsellerinin güncel sürümü (baytları `club_kit_images`'te); null ise görsel
     * yok. Ön yüz ve arka yüz ayrı tutulur. Sayaç kulüp başına hiç azalmaz (bkz. `crestVersion`).
     */
    kitHomeImage: integer("kit_home_image"),
    kitAwayImage: integer("kit_away_image"),
    kitHomeBackImage: integer("kit_home_back_image"),
    kitAwayBackImage: integer("kit_away_back_image"),
    kitImageVersion: integer("kit_image_version").notNull().default(0),
    /** Kullanılabilir bütçe (kuruş değil, oyun birimi). Faz 4. */
    budget: bigint("budget", { mode: "number" }).notNull().default(0),
    /**
     * PAF maç kadrosu (GAME_DESIGN › PAF takım): menajerin seçtiği ilk 11 ve yedekler; null ise sunucu
     * en iyileri seçer.
     */
    youthLineup: jsonb("youth_lineup").$type<YouthLineup>(),
    /** Başlangıç PAF kadrosunun kurulduğu sezon (bir kez kurulur). */
    youthSeededSeason: integer("youth_seeded_season"),
    /** Altyapıdan yeni gençlerin geldiği son sezon (sezonda bir kez gelir). */
    youthIntakeSeason: integer("youth_intake_season"),
    /**
     * Haftalık genç gelişinin (GAME_DESIGN › PAF takım ve altyapı › Haftalık geliş) yapıldığı son
     * hafta (`ShortlistWeek.generation`) ve anı: iş tekrar çalışsa da haftada bir kez yapılır.
     */
    youthWeek: text("youth_week"),
    youthWeekAt: timestamp("youth_week_at", { withTimezone: true }),
    /** Haftalık antrenman odağı (GAME_DESIGN › Gelişim, A çarpanı); hiç seçilmediyse dengeli. */
    trainingFocus: text("training_focus").$type<TrainingFocus>().notNull().default("balanced"),
    trainingUpdatedAt: timestamp("training_updated_at", { withTimezone: true }),
    /** PAF'ın ayrı antrenman odağı (Halit kararı, 2026-12-01); seçenekler A takımla aynı. */
    youthTrainingFocus: text("youth_training_focus")
      .$type<TrainingFocus>()
      .notNull()
      .default("balanced"),
    youthTrainingUpdatedAt: timestamp("youth_training_updated_at", { withTimezone: true }),
    /**
     * Çöp kutusu (GAME_DESIGN › Takım silme ve çöp kutusu): doluysa kulüp silinmiştir. Satır, kadro,
     * tesisler ve bütçe korunur; kulüp listelerde, sezonda ve lig işlerinde yer almaz (donar). Geri
     * alınınca ikisi de boşalır.
     */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedReason: text("deleted_reason"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("clubs_name_active")
      .on(t.name)
      .where(sql`${t.deletedAt} is null`),
  ],
);

/** Yüklenen arma görseli (512×512 PNG, en fazla 300 KB). */
export const clubCrestImages = pgTable("club_crest_images", {
  clubId: uuid("club_id")
    .primaryKey()
    .references(() => clubs.id, { onDelete: "cascade" }),
  png: bytea("png").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Yüklenen maskot görseli (512×512 PNG, en fazla 300 KB). */
export const clubMascotImages = pgTable("club_mascot_images", {
  clubId: uuid("club_id")
    .primaryKey()
    .references(() => clubs.id, { onDelete: "cascade" }),
  png: bytea("png").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Kulübün marşı ve gol müziği (GAME_DESIGN › Ses ve müzik › Kulüp marşı ve gol müziği). Satır
 * hazır parçayı (`presetId`) ya da yüklenen MP3'ü (`mp3`) tutar; ikisi de boşsa kulüp o parçayı
 * kaldırmıştır. `version` her yüklemede artar ve hiç azalmaz: dosyanın adresi değişir, tarayıcı
 * önbelleğindeki eski (belki admin'in kaldırdığı) dosya çalmaz.
 */
export const clubSongs = pgTable(
  "club_songs",
  {
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    kind: text("kind").$type<ClubSongKind>().notNull(),
    presetId: text("preset_id"),
    mp3: bytea("mp3"),
    version: integer("version").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.clubId, t.kind] })],
);

/** Yüklenen forma görseli (formaya ve yüzüne göre: ön / arka; 512×512 PNG, en fazla 300 KB). */
export const clubKitImages = pgTable(
  "club_kit_images",
  {
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    kind: text("kind").$type<KitKind>().notNull(),
    side: text("side").$type<KitImageSide>().notNull().default("front"),
    png: bytea("png").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.clubId, t.kind, t.side] })],
);

export const players = pgTable(
  "players",
  {
    id: id(),
    clubId: uuid("club_id").references(() => clubs.id, { onDelete: "set null" }),
    squad: squadType("squad").notNull().default("first"),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    age: integer("age").notNull(),
    position: text("position").$type<Position>().notNull(),
    shirtNumber: integer("shirt_number"),
    attributes: jsonb("attributes").$type<Attributes>().notNull(),
    currentAbility: integer("current_ability").notNull(),
    personality: personality("personality").notNull(),
    // --- GİZLİ DEĞERLER: asla API'ye çıkmaz (bkz. domain/players.ts) ---
    potential: integer("potential").notNull(),
    growthRate: real("growth_rate").notNull(),
    agingProfile: agingProfile("aging_profile").notNull(),
    /**
     * Eski sakatlık sayacı (maç). Sakatlık artık zamanla (`injuredUntil`); maç günü işi yeni
     * sakatlığı buraya yazmaz, yalnızca elle konmuş sayacı oynamadığı maçlarda azaltır.
     */
    injuredMatches: integer("injured_matches").notNull().default(0),
    /**
     * Sakatlık bitişi (Halit kararı, 2026-12-06; GAME_DESIGN › Sakatlık ve kart cezaları): bu ana
     * kadar başlayan maçlarda oynayamaz. Maç günü işi yazar: maç saati + `injury.days` tablosundaki gün.
     */
    injuredUntil: timestamp("injured_until", { withTimezone: true }),
    /** Kart cezası: kaç maç daha cezalı. */
    suspendedMatches: integer("suspended_matches").notNull().default(0),
    /** Bu sezon ceza sınırına doğru biriken sarı kart (sezon başında sıfırlanır). */
    yellowCards: integer("yellow_cards").notNull().default(0),
    /**
     * Son maçını bıraktığı andaki kondisyon (0–100) ve o an. Maça giriş kondisyonu bundan,
     * geçen süreye göre toparlanarak hesaplanır (domain/condition.ts). Hiç oynamadıysa 100 / null.
     */
    condition: real("condition").notNull().default(100),
    conditionAt: timestamp("condition_at", { withTimezone: true }),
    /**
     * Oyuncu morali (GAME_DESIGN › Oyuncu morali): −max…+max puan (`morale.levels`), kulübün her
     * resmî maçından sonra güncellenir; seviyesi (−2…+2) maç kilitlenince motora girer. Yalnızca
     * kulübün sahibine görünür. `moraleReasons`: son güncellemedeki değişimin nedenleri.
     */
    morale: real("morale").notNull().default(0),
    moraleReasons: jsonb("morale_reasons").$type<MoraleReason[]>(),
    /**
     * GİZLİ: özellik başına birikmiş kesirli gelişim (0–1). Günlük küçük kazanımlar burada
     * birikir, 1'i geçince özellik bir artar. Ham değer gelişim hızını ele verdiği için API'ye
     * çıkmaz; yalnızca beşte birlik adımı (ara puan) özelliğe eklenerek ekrana ve maça gider
     * (GAME_DESIGN › Oyuncu modeli › Ara puanlar; `visibleAttributes`).
     */
    attributeProgress: jsonb("attribute_progress")
      .$type<Partial<Record<AttributeKey, number>>>()
      .notNull()
      .default({}),
    /** Oyuncu bu sezonun sonunda emekli olacağını açıkladı (bir sezon önceden duyurulur). */
    retiresAfterSeason: integer("retires_after_season"),
    /** Emekli olduğu sezon; doluysa oyuncu ligde değildir (kulübü yok), kaydı geçmiş için durur. */
    retiredSeason: integer("retired_season"),
    /** Büyük anlar mekaniğinin kullanım sayısı (kariyerde en fazla 2). Faz 3. */
    bigMomentsUsed: integer("big_moments_used").notNull().default(0),
    /**
     * Sezonluk maaş (€) ve sözleşmenin bittiği sezon (o sezonun sonuna kadar geçerli). Maaş yalnızca
     * kulübün sahibine gösterilir (finans ayrıntısı). Kulüpsüz oyuncuda 0 / null.
     */
    /** Altyapıdan geldiği sezon (PAF ekranındaki "yeni" işareti); altyapıdan gelmediyse null. */
    youthIntakeSeason: integer("youth_intake_season"),
    /**
     * Dolgu genç (GAME_DESIGN › PAF takım ve altyapı › Dolgu genç): kadroyu tamamlamak için gelen
     * genç. 21 yaşını geçene kadar lige satılamaz, bırakılınca havuza girmez; avcının yeni
     * gençlerine yer gerekirse PAF'taki en zayıf dolgular ayrılır (`domain/youth.ts`).
     */
    youthFiller: boolean("youth_filler").notNull().default(false),
    /** Avcının haftalık önerisinden alındı: 21 yaşını geçene kadar dolgu gençle aynı kilit. */
    youthWeekly: boolean("youth_weekly").notNull().default(false),
    /** A takım ile PAF arasında son taşındığı an (oyuncu başına haftada bir taşıma). */
    squadMovedAt: timestamp("squad_moved_at", { withTimezone: true }),
    /** Sezon sonunda 21'i geçecek PAF oyuncusu için menajerin kararı; verilmediyse null. */
    ageOutDecision: text("age_out_decision").$type<AgeOutDecision>(),
    /**
     * 21 yaş kuralıyla havuza konan gencin eski kulübü: oyuncu serbesttir, sıradaki dönemin
     * havuzuna bu kulüp adına çıkar (satılırsa bedeli kulübe yatar). Havuza çıkınca temizlenir.
     */
    pooledByClubId: uuid("pooled_by_club_id").references(() => clubs.id, { onDelete: "set null" }),
    salary: bigint("salary", { mode: "number" }).notNull().default(0),
    contractUntilSeason: integer("contract_until_season"),
    /**
     * Kiralık oyuncu (GAME_DESIGN › Kiralık oyuncu; league/player-loans.ts): oyuncu `clubId`'de
     * (kiralayan) oynarken sahibi olan kulüp ve döneceği sezon. Kiralık değilse ikisi de null.
     * Geri dönüş için saklananlar (eski kadro, maaş, sözleşme) `player_loans`'tadır.
     */
    loanFromClubId: uuid("loan_from_club_id").references(() => clubs.id, { onDelete: "set null" }),
    loanUntilSeason: integer("loan_until_season"),
    /**
     * GİZLİ: potansiyel aralığının kaydırmasını belirleyen rastgele tohum (domain/potential.ts).
     * Asla API'ye çıkmaz: bilen biri aralıktan gerçek potansiyeli geri hesaplayabilir.
     */
    rangeSeed: uuid("range_seed").notNull().defaultRandom(),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("players_club_idx").on(t.clubId)],
);

export const playerHistory = pgTable(
  "player_history",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    season: integer("season").notNull(),
    /**
     * Haftalık gelişimde işlenen lig haftası. Günlük gelişimde o gün tamamlanmış son lig haftası
     * (`day` doludur); aynı haftada birden çok kayıt olabilir, sıra `id`'dedir.
     */
    week: integer("week").notNull(),
    /** Günlük gelişimin günü (lig saat diliminde); haftalık kayıtta null. */
    day: date("day", { mode: "string" }),
    currentAbility: integer("current_ability").notNull(),
    /**
     * O andaki GÖRÜNEN özellikler: tam puan + ara puan (0,2 adımlı; GAME_DESIGN › Ara puanlar).
     * Oklar ve antrenman raporu iki kaydın farkını gösterir; ham ilerleme burada tutulmaz.
     */
    attributes: jsonb("attributes").$type<Attributes>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("player_history_player_idx").on(t.playerId, t.season, t.week)],
);

/**
 * Günlük gelişimin hangi gün çalıştığı (GAME_DESIGN › Günlük gelişim; aynı gün iki kez
 * işlenmesin). `scale`: o günün kaç haftalık gelişim olarak sayıldığı; sezonun kalan haftaları
 * kalan günlere bölünür.
 */
export const developmentDays = pgTable(
  "development_days",
  {
    season: integer("season").notNull(),
    day: date("day", { mode: "string" }).notNull(),
    scale: doublePrecision("scale").notNull(),
    players: integer("players").notNull(),
    ranAt: timestamp("ran_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.season, t.day] })],
);

/**
 * Sürmekte olan özellik antrenmanları (GAME_DESIGN › Özellik antrenmanı): oyuncu başına en çok bir.
 * `progress` (0–1) her antrenman gününde puanla orantılı artar; 1'e varınca özellik 1 artar ve satır
 * silinir (puanlar geri gelir). Oyuncu kulüpten ayrılınca satır anlamını yitirir, ilk fırsatta silinir.
 */
export const attributeTraining = pgTable(
  "attribute_training",
  {
    playerId: uuid("player_id")
      .primaryKey()
      .references(() => players.id, { onDelete: "cascade" }),
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    attribute: text("attribute").$type<AttributeKey>().notNull(),
    points: integer("points").notNull(),
    progress: doublePrecision("progress").notNull().default(0),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("attribute_training_club_idx").on(t.clubId)],
);

/**
 * Süre isteyen oyuncular (GAME_DESIGN › Süre isteyen oyuncu): "süre istiyor" etiketi, oyuncu başına
 * en çok bir satır. Lig maçı kesinleşince `league/playing-time.ts` yazar ve siler. `clubId` etiketin
 * verildiği kulüptür: oyuncu kulüpten (ya da A takımdan) ayrılınca satır anlamını yitirir, okunurken
 * sayılmaz ve kulübün sonraki resmi maçında silinir. Etiketi getiren maç silinirse (lig sıfırlanınca)
 * satır da silinir.
 */
export const playingTimeRequests = pgTable(
  "playing_time_requests",
  {
    playerId: uuid("player_id")
      .primaryKey()
      .references(() => players.id, { onDelete: "cascade" }),
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    /** Etiketi getiren lig maçı. */
    fixtureId: uuid("fixture_id")
      .notNull()
      .references(() => fixtures.id, { onDelete: "cascade" }),
    /** Etiketin verildiği an (maçın kesinleştiği an). */
    since: timestamp("since", { withTimezone: true }).notNull(),
  },
  (t) => [index("playing_time_requests_club_idx").on(t.clubId)],
);

/** Biten özellik antrenmanları: özellik arttı (`improved`) ya da sınıra dayandı (`capped`). */
export const attributeTrainingResults = pgTable(
  "attribute_training_results",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    attribute: text("attribute").$type<AttributeKey>().notNull(),
    outcome: text("outcome").$type<"improved" | "capped">().notNull(),
    /** Bittiği antrenman günü (lig saat diliminde). */
    day: date("day", { mode: "string" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("attribute_training_results_club_idx").on(t.clubId, t.id)],
);

/**
 * Ligin nabzı (otomatik denetim; `health/league-pulse.ts`): ligin özeti, en çok 7 gün tutulur.
 */
export const leaguePulse = pgTable("league_pulse", {
  id: id(),
  at: timestamp("at", { withTimezone: true }).notNull(),
  data: jsonb("data").$type<import("../health/league-pulse").PulseData>().notNull(),
});

/**
 * Özellik antrenmanının işlendiği günler (lig saat diliminde; aynı gün iki kez işlenmesin).
 * Özellik antrenmanı sezondan bağımsız her gün işler (kullanıcı isteği, 2026-12-09); sezon içinde
 * günlük gelişimle aynı işlemde, ondan önce.
 */
export const attributeTrainingDays = pgTable("attribute_training_days", {
  day: date("day", { mode: "string" }).primaryKey(),
  ranAt: timestamp("ran_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Haftalık gelişimin hangi hafta için çalıştığı (aynı hafta iki kez işlenmesin). Günlük gelişime
 * geçmeden önceki sezonlarda ve geçiş sezonunun ilk haftalarında yazıldı; her satır bir haftalık
 * gelişim sayılır.
 */
export const developmentRuns = pgTable(
  "development_runs",
  {
    season: integer("season").notNull(),
    week: integer("week").notNull(),
    players: integer("players").notNull(),
    ranAt: timestamp("ran_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.season, t.week] })],
);

/**
 * Antrenör (GAME_DESIGN › Antrenör): kulübün kiraladığı personel. `clubId` boşsa ya serbesttir
 * (`freeSinceSeason` dolu: kovulan, yerine yenisi gelen, sözleşmesi biten; başka kulüplerin aday
 * listesine çıkabilir) ya da henüz kimsenin imzalamadığı bir aday (`staff_candidates`).
 */
export const coaches = pgTable(
  "coaches",
  {
    id: id(),
    clubId: uuid("club_id").references(() => clubs.id, { onDelete: "set null" }),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    age: integer("age").notNull(),
    /** Taktik bilgisi, hücum/savunma antrenmanı, kondisyoner, genç geliştirme, oyuncu tanıma (1–20). */
    attributes: jsonb("attributes").$type<CoachAttributes>().notNull(),
    /** Sezonluk maaş (€) ve sözleşmenin bittiği sezon (dahil); serbest antrenörde 0 ve null. */
    salary: bigint("salary", { mode: "number" }).notNull().default(0),
    contractUntilSeason: integer("contract_until_season"),
    /** Serbest kaldığı sezon; kulübü varken ve hiç imzalanmamış adayda null. */
    freeSinceSeason: integer("free_since_season"),
    /** Serbest antrenörün ayrıldığı kulüp (o kulübün aday listesine çıkmaz). */
    lastClubId: uuid("last_club_id").references(() => clubs.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    // Bir kulübün en fazla bir antrenörü olur.
    uniqueIndex("coaches_club").on(t.clubId),
  ],
);

/**
 * Genç yetenek avcısı (GAME_DESIGN › PAF takım ve altyapı): yeni gençlerin kalitesini belirleyen
 * personel. `clubId` boşsa serbesttir ve sıradaki yaz döneminin avcı havuzuna çıkar.
 */
export const scouts = pgTable(
  "scouts",
  {
    id: id(),
    clubId: uuid("club_id").references(() => clubs.id, { onDelete: "set null" }),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    age: integer("age").notNull(),
    /** Genç bulma yeteneği (1–20). */
    ability: integer("ability").notNull(),
    /** Sezonluk maaş (€) ve sözleşmenin bittiği sezon (dahil); serbest avcıda 0 ve null. */
    salary: bigint("salary", { mode: "number" }).notNull().default(0),
    contractUntilSeason: integer("contract_until_season"),
    /** Serbest kaldığı sezon; kulübü varken ve hiç imzalanmamış adayda null (antrenörle aynı). */
    freeSinceSeason: integer("free_since_season"),
    /** Serbest avcının ayrıldığı kulüp (o kulübün aday listesine çıkmaz). */
    lastClubId: uuid("last_club_id").references(() => clubs.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("scouts_club").on(t.clubId)],
);

/**
 * Analist (Halit kararı, 2026-12-06; GAME_DESIGN › Analist): maçları analiz eden ikinci personel.
 * Antrenör ve avcıyla aynı yaşam döngüsü: `clubId` boşsa serbesttir (`freeSinceSeason` dolu) ya da
 * henüz imzalanmamış bir adaydır (`staff_candidates`).
 */
export const analysts = pgTable(
  "analysts",
  {
    id: id(),
    clubId: uuid("club_id").references(() => clubs.id, { onDelete: "set null" }),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    age: integer("age").notNull(),
    /** Maç okuma, rakip analizi, gözlem (1–20). */
    attributes: jsonb("attributes").$type<AnalystAttributes>().notNull(),
    /** Sezonluk maaş (€) ve sözleşmenin bittiği sezon (dahil); serbest analistte 0 ve null. */
    salary: bigint("salary", { mode: "number" }).notNull().default(0),
    contractUntilSeason: integer("contract_until_season"),
    freeSinceSeason: integer("free_since_season"),
    lastClubId: uuid("last_club_id").references(() => clubs.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("analysts_club").on(t.clubId)],
);

/**
 * PAF maçı (GAME_DESIGN › PAF ligi): A takım maçıyla aynı eşleşme, aynı gün; basit hesap (skor, gol
 * atanlar, dakikalar). A takım maçı kesinleşince yazılır.
 */
export const youthMatches = pgTable("youth_matches", {
  fixtureId: uuid("fixture_id")
    .primaryKey()
    .references(() => fixtures.id, { onDelete: "cascade" }),
  homeScore: integer("home_score").notNull(),
  awayScore: integer("away_score").notNull(),
  scorers: jsonb("scorers").$type<YouthResult["scorers"]>().notNull(),
  /** Oyuncu başına oynanan dakika (haftalık gelişimin süre faktörü). */
  minutes: jsonb("minutes").$type<Record<string, number>>().notNull(),
  playedAt: timestamp("played_at", { withTimezone: true }).notNull().defaultNow(),
});

export const tactics = pgTable("tactics", {
  clubId: uuid("club_id")
    .primaryKey()
    .references(() => clubs.id, { onDelete: "cascade" }),
  tactic: jsonb("tactic").$type<Tactic>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// --- Sezon, fikstür ve maçlar ---

export const seasons = pgTable("seasons", {
  season: integer("season").primaryKey(),
  /** Sezonun başlangıç günü (YYYY-MM-DD, lig saat diliminde). */
  startsOn: date("starts_on", { mode: "string" }).notNull(),
  /**
   * Fikstür kurasının tohumu: açık verilerden türetilir, herkes yeniden hesaplayabilir
   * (domain/fixture-draw.ts). Kura sırası puan tablosunda son eşitlik ölçütüdür.
   */
  drawSeed: text("draw_seed").notNull(),
  /**
   * 1. sezonun kura tuzu (Halit kararı, 2026-12-06): her **Ligi sıfırla** sonrası kura farklı çıksın
   * diye 1. sezonda önceki sezon özeti yerine `genesis:<tuz>` kullanılır. Sezon başlarken rastgele
   * üretilir, işlem kaydında yayımlanır; fikstür yeniden çekilirse (yeniden başlatma) aynı tuz
   * kullanılır. Sonraki sezonlarda ve eski 1. sezonlarda null (`genesis`).
   */
  drawSalt: text("draw_salt"),
  /** Sezon sonu işinin (yaşlanma, emeklilik) çalıştığı an; null: sezon henüz kapanmadı. */
  endedAt: timestamp("ended_at", { withTimezone: true }),
  /**
   * Admin ligi iptal ettiyse (GAME_DESIGN › Ligi iptal et): sezon şampiyonsuz kapanır; play-off,
   * ödül töreni ve küme düşme olmaz, sonraki sezonun lig dağılımı aynen kalır.
   */
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/**
 * Sıfırlamadan sonraki ara dönem (GAME_DESIGN › Ligi sıfırla › Sıfırlamadan sonra ara dönem): satır
 * varsa lig sıfırlandı ve 1. sezon henüz başlatılmadı. Tek satırdır (`id` hep 1); sıfırlama yazar,
 * `startSeason` siler. Bu sürede kimlik serbesttir ve 1. sezonun yaz dönemi planlanan bitişinde
 * kapanmaz (`league/interim.ts`).
 */
export const leagueInterim = pgTable("league_interim", {
  id: integer("id").primaryKey().default(1),
  since: timestamp("since", { withTimezone: true }).notNull(),
});

export const fixtures = pgTable(
  "fixtures",
  {
    id: id(),
    season: integer("season").notNull(),
    round: integer("round").notNull(),
    homeClubId: uuid("home_club_id")
      .notNull()
      .references(() => clubs.id),
    awayClubId: uuid("away_club_id")
      .notNull()
      .references(() => clubs.id),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
    status: fixtureStatus("status").notNull().default("scheduled"),
    /** GİZLİ (maç oynanana kadar). Commit-reveal: bkz. domain/commit-reveal.ts */
    seed: text("seed").notNull(),
    /** sha256(seed), maçtan önce herkese açık. */
    seedHash: text("seed_hash").notNull(),
    /**
     * Taktik kilidinde dondurulan girdinin özeti (sha256(seed + girdi)), kilitten sonra herkese açık.
     * Girdinin kendisi `match_inputs` tablosundadır.
     */
    inputHash: text("input_hash"),
    /**
     * Derbi mi (GAME_DESIGN › Derbiler): taktik kilidinde iki kulübün gerginliği eşiğe ulaştıysa.
     * Kart çarpanı maç girdisine yazılır; bilet doluluğu ve spiker de buna bakar.
     */
    derby: boolean("derby").notNull().default(false),
    /**
     * Yarışma (shared `Competition`): lig maçı ya da kupa maçı. Lig hesapları (puan tablosu, haftalık
     * gelişim, maaşlar, PAF maçı, basın toplantısı) yalnızca lig maçlarına bakar. Kupa maçının
     * `round`'u kupa turunun sırasıdır (1 = 1. tur).
     */
    competition: text("competition").$type<Competition>().notNull().default("league"),
    /** İki lig oynanan sezonda lig maçının ligi; tek ligde ve kupa / play-off maçında null. */
    division: text("division").$type<Division>(),
    /**
     * Admin hükmen iptali (GAME_DESIGN › Maç iptali): motor çalışmadı; `matches` satırında yalnızca
     * 3-0 skor var (istatistik, kadro, olay, konum yok). Durum `played`.
     */
    forfeit: boolean("forfeit").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    index("fixtures_schedule_idx").on(t.status, t.scheduledAt),
    uniqueIndex("fixtures_unique_pairing").on(t.season, t.competition, t.round, t.homeClubId),
  ],
);

/**
 * Kilit anında dondurulan maç girdisi (iki takımın kadrosu, taktiği, motor ayarları). Maç tam bu
 * girdiyle oynanır. Maç oynanana kadar GİZLİDİR (rakibin taktiğini içerir); sonra doğrulama
 * ucundan açıklanır.
 */
export const matchInputs = pgTable("match_inputs", {
  fixtureId: uuid("fixture_id")
    .primaryKey()
    .references(() => fixtures.id, { onDelete: "cascade" }),
  input: jsonb("input").$type<MatchInput>().notNull(),
  lockedAt: timestamp("locked_at", { withTimezone: true }).notNull().defaultNow(),
});

export const matches = pgTable("matches", {
  fixtureId: uuid("fixture_id")
    .primaryKey()
    .references(() => fixtures.id, { onDelete: "cascade" }),
  homeScore: integer("home_score").notNull(),
  awayScore: integer("away_score").notNull(),
  stats: jsonb("stats").$type<MatchStats>().notNull(),
  lineups: jsonb("lineups").$type<MatchLineups>().notNull(),
  /** Motora giren veri (yalnızca görünen özellikler). Seed ile birlikte maç yeniden oynatılabilir. */
  engineInput: jsonb("engine_input").$type<Record<string, unknown>>().notNull(),
  /** Saniyede 2 konum örneği. Faz 1'de boyut sorun olursa ayrı depolamaya taşınabilir. */
  positions: jsonb("positions").$type<PositionFrame[]>().notNull(),
  /** Dakika başına 11+11 oyuncu kondisyonu (motor 0.2.0+). Eski maçlarda yok. */
  condition: jsonb("condition").$type<ConditionSample[]>(),
  /** Maçın oynandığı motor sürümü: yeniden oynatarak doğrulama aynı sürümle yapılmalı. */
  engineVersion: text("engine_version"),
  /** Oyuncu puanları ve maçın oyuncusu (motor 0.6.0+). Eski maçlarda yok. */
  ratings: jsonb("ratings").$type<MatchRatings>(),
  playerOfTheMatchId: text("player_of_the_match_id"),
  playedAt: timestamp("played_at", { withTimezone: true }).notNull().defaultNow(),
  /** Uzatma oynandı mı (kupa); skor uzatma sonrası skordur. */
  extraTime: boolean("extra_time").notNull().default(false),
  /** Penaltı atışlarının skoru (kupa); atış olmadıysa null. */
  penaltiesHome: integer("penalties_home"),
  penaltiesAway: integer("penalties_away"),
  /** Penaltı atışları sırasıyla; atış olmadıysa (ya da kayıttan önceki maçta) null. */
  shootout: jsonb("shootout").$type<ShootoutKick[]>(),
  /** Maçın kesinleştiği an (`played`); maç ses odası bundan `voice.matchRoomCloseMinutes` sonra kapanır. */
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  /** Canlı yayının başladığı an (ortak saatin sıfırı); yayınsız oynanan maçta null. */
  liveStartedAt: timestamp("live_started_at", { withTimezone: true }),
  /** Yayındaki hız değişiklikleri; ortak saat bunlardan hesaplanır (shared `liveMatchTime`). */
  liveSpeedChanges: jsonb("live_speed_changes").$type<SpeedChange[]>().notNull().default([]),
  /**
   * Canlı taktik emirleri (GAME_DESIGN › Canlı taktik değişikliği): maç bu emirlerle yeniden
   * simüle edildi. Maç bitince doğrulama paketinde açıklanır.
   */
  liveOrders: jsonb("live_orders").$type<LiveTacticOrder[]>().notNull().default([]),
  /**
   * Maçın oyunculara etkisi (sakatlıklar, maç sonu kondisyonu). Yayın bitince işlenir: canlı
   * maçın sonucu oyuncu durumundan sızmasın. Yayınsız oynanan maçta hemen işlenir.
   */
  aftermath: jsonb("aftermath").$type<MatchAftermathData>(),
  /**
   * Maçı yöneten menajerler (GAME_DESIGN › Menajer sayfası ve ikili geçmiş): maç başlarken kulübün
   * sahibi olan kullanıcı; bot ya da sahipsiz kulüpte null. Kulüp sonradan el değiştirse de kayıt
   * menajerle kalır (`league/managers.ts`). Bu sütunlardan önce oynanan maçlar, migration
   * çalıştığı andaki sahibe yazıldı.
   */
  homeManagerUserId: uuid("home_manager_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  awayManagerUserId: uuid("away_manager_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
});

export interface MatchAftermathData {
  injuries: { playerId: string; matches: number }[];
  finalCondition: { home: Record<string, number>; away: Record<string, number> };
}

/**
 * Adminin maç günü hızı (GAME_DESIGN › Maç izleme kuralları › Admin'in maç günü hızı). Gün, lig
 * saat dilimindeki takvim günüdür; satır yoksa 1x. Yayına giren maç bu hızla başlar; hız
 * değişince yayındaki maçların `live_speed_changes`'ine eklenir (`live/matchday-speed.ts`).
 */
export const matchdaySpeeds = pgTable("matchday_speeds", {
  day: date("day", { mode: "string" }).primaryKey(),
  speed: integer("speed").$type<LiveSpeed>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
});

/**
 * Yapay zeka spikerin maç anlatımı (shared `MatchCommentary`). Maç kesinleşince arka plan işi
 * yazar; maç yeniden oynatılırsa (maç kaydı silinince) anlatım da silinir.
 * - `working`: bir işçi şu an yazıyor (`updatedAt`'ten bu yana uzun sürdüyse yeniden alınabilir)
 * - `ready`: satırlar hazır
 * - `failed`: son deneme başarısız; deneme hakkı kaldıysa sonraki çalışmada yeniden denenir
 */
export const matchCommentaries = pgTable("match_commentaries", {
  fixtureId: uuid("fixture_id")
    .primaryKey()
    .references(() => matches.fixtureId, { onDelete: "cascade" }),
  status: text("status").$type<"working" | "ready" | "failed">().notNull(),
  /** Yazıldığı andaki spiker adı. */
  author: text("author"),
  lines: jsonb("lines").$type<CommentaryLine[]>().notNull().default([]),
  model: text("model"),
  attempts: integer("attempts").notNull().default(0),
  /** Son hata (kısa, anahtar içermez). */
  error: text("error"),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const matchEvents = pgTable(
  "match_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    fixtureId: uuid("fixture_id")
      .notNull()
      .references(() => fixtures.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    t: real("t").notNull(),
    minute: integer("minute").notNull(),
    /**
     * Eklenen sürenin kaçıncı dakikası ("45+2" → 2; GAME_DESIGN › Uzatma dakikaları). Normal sürede
     * ve eski maçlarda yok.
     */
    added: integer("added"),
    type: text("type").notNull(),
    side: text("side"),
    playerId: text("player_id"),
    targetPlayerId: text("target_player_id"),
    zone: integer("zone"),
    xg: real("xg"),
    /** Gol zorluk puanı (0–100; yalnızca gol olaylarında). */
    difficulty: integer("difficulty"),
    /** Vuruş tipi (yalnızca şut olaylarında; GAME_DESIGN › Vuruş tipi). Eski maçlarda yok. */
    shotKind: text("shot_kind").$type<ShotKind>(),
    /** Direğe çarpan şut (yalnızca `miss` olaylarında; GAME_DESIGN › Direk). Eski maçlarda yok. */
    woodwork: text("woodwork").$type<Woodwork>(),
    snapshot: jsonb("snapshot").$type<PositionFrame>().notNull(),
  },
  (t) => [uniqueIndex("match_events_fixture_seq").on(t.fixtureId, t.seq)],
);

/**
 * Misafirin favori takım geçmişi (GAME_DESIGN › Misafir): her değişiklik bir satırdır; `clubId`
 * null ise favori o andan itibaren yoktur (ör. misafir menajer oldu). Belirli bir andaki favori,
 * o andan önceki son satırdır.
 */
export const favoriteHistory = pgTable(
  "favorite_history",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    clubId: uuid("club_id").references(() => clubs.id, { onDelete: "cascade" }),
    since: timestamp("since", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("favorite_history_user_idx").on(t.userId, t.since)],
);

// --- Transfer ve ekonomi (Faz 4) ---

/**
 * Transfer dönemi (GAME_DESIGN › Transfer: açık artırma). Sezon başlatılırken yaz ve kış dönemleri
 * takvime yazılır (`scheduled`); saati gelince havuz üretilir ve dönem açılır (`open`).
 */
export const auctions = pgTable(
  "auctions",
  {
    id: id(),
    season: integer("season").notNull(),
    kind: text("kind").$type<Auction["kind"]>().notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    /** Planlanan bitiş; son dakikada teklif alan oyuncunun kendi bitişi (`auction_lots.ends_at`) uzar. */
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    status: auctionStatus("status").notNull().default("scheduled"),
    /**
     * Admin dönemi erken kapattıysa zamanı (GAME_DESIGN › Transfer › Admin aç/kapat): yeni dalga
     * açılmaz, açık dalgalar süresini doldurur.
     */
    closedEarlyAt: timestamp("closed_early_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  // Sezon + tür tekil değil: admin takvim dışında ek dönem açabilir (aynı sezonda ikinci kış gibi).
  (t) => [index("auctions_season_kind_idx").on(t.season, t.kind)],
);

/** Havuzdaki bir oyuncu: taban fiyatı, kazanana yazılacak maaşı ve sözleşme süresi. */
export const auctionLots = pgTable(
  "auction_lots",
  {
    id: id(),
    auctionId: uuid("auction_id")
      .notNull()
      .references(() => auctions.id, { onDelete: "cascade" }),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    /** Oyuncuyu havuza koyan kulüp; lig havuzuysa null. */
    sellerClubId: uuid("seller_club_id").references(() => clubs.id, { onDelete: "set null" }),
    /**
     * Oyuncunun havuza nereden geldiği: `league` ligin ürettiği (teklif almazsa silinir), `listed`
     * kulübünün koyduğu (teklif almazsa kulübünde kalır), `free` serbest kalan (sözleşmesi biten ya
     * da bırakılan; teklif almazsa ligden ayrılır), `youth` 21 yaş kuralıyla kulübünün havuza koyduğu
     * genç (oyuncu serbesttir; satılırsa bedeli `sellerClubId`'ye yatar, teklif almazsa ligden ayrılır).
     */
    origin: text("origin")
      .$type<"league" | "listed" | "free" | "youth">()
      .notNull()
      .default("league"),
    basePrice: bigint("base_price", { mode: "number" }).notNull(),
    /** Sezonluk maaş (€) ve sözleşme süresi (sezon); pazarlık yok, sunucu belirler. */
    salary: bigint("salary", { mode: "number" }).notNull(),
    contractSeasons: integer("contract_seasons").notNull(),
    /**
     * Oyuncunun çıktığı dalganın açılışı (GAME_DESIGN › Transfer › Dalgalı havuz). O ana kadar
     * oyuncu yalnızca onu havuza koyan kulübe görünür; dönem açılırken yeniden hesaplanır.
     */
    opensAt: timestamp("opens_at", { withTimezone: true }).notNull().defaultNow(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    status: text("status").$type<Lot["status"]>().notNull().default("open"),
    winnerClubId: uuid("winner_club_id").references(() => clubs.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("auction_lots_auction_player").on(t.auctionId, t.playerId),
    index("auction_lots_player_idx").on(t.playerId),
  ],
);

export const bids = pgTable(
  "bids",
  {
    id: id(),
    lotId: uuid("lot_id")
      .notNull()
      .references(() => auctionLots.id, { onDelete: "cascade" }),
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id),
    amount: bigint("amount", { mode: "number" }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("bids_lot_idx").on(t.lotId, t.amount)],
);

/**
 * Takas ve doğrudan satış teklifi (GAME_DESIGN › Takas ve doğrudan satış; shared `trade.ts`).
 * Teklif gönderildiği transfer dönemine bağlıdır (`auctionId`); dönem kapanınca ya da süresi
 * (`expiresAt`) dolunca bekleyen teklif okunurken `expired` sayılır (satır `pending` kalır).
 * Değerler teklif anındaki taban fiyatlardan yazılır.
 */
export const trades = pgTable(
  "trades",
  {
    id: id(),
    auctionId: uuid("auction_id")
      .notNull()
      .references(() => auctions.id, { onDelete: "cascade" }),
    proposerClubId: uuid("proposer_club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    receiverClubId: uuid("receiver_club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    /** `loan`: kiralama teklifi (oyuncular tek yönde, para kiralama bedeli; player-loans.ts). */
    kind: text("kind").$type<TradeKind>().notNull().default("trade"),
    /** Para (0 ise yok) ve ödeyen taraf. */
    money: bigint("money", { mode: "number" }).notNull().default(0),
    moneyPayer: text("money_payer").$type<TradeSide>(),
    proposerValue: bigint("proposer_value", { mode: "number" }).notNull(),
    receiverValue: bigint("receiver_value", { mode: "number" }).notNull(),
    status: text("status").$type<TradeStatus>().notNull().default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("trades_proposer_idx").on(t.proposerClubId, t.status),
    index("trades_receiver_idx").on(t.receiverClubId, t.status),
  ],
);

/** Tekliftaki oyuncu: verecek kulüp ve teklif anındaki taban fiyatı. */
export const tradePlayers = pgTable(
  "trade_players",
  {
    tradeId: uuid("trade_id")
      .notNull()
      .references(() => trades.id, { onDelete: "cascade" }),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    fromClubId: uuid("from_club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    basePrice: bigint("base_price", { mode: "number" }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tradeId, t.playerId] }),
    index("trade_players_player_idx").on(t.playerId),
  ],
);

/**
 * Oyuncu kiralaması (GAME_DESIGN › Kiralık oyuncu; league/player-loans.ts). Kulüp kredisiyle
 * (`loans`) ilgisi yok. Kabul edilen kiralama teklifinde oyuncu başına bir satır: sahibi, kiralayan,
 * sezon ve geri dönüşte geri konacak değerler (geldiği kadro, sahibindeki maaş ve sözleşme).
 * `returnedAt` boşsa kiralama sürüyor; oyuncu başına en çok bir açık kiralama olur.
 */
export const playerLoans = pgTable(
  "player_loans",
  {
    id: id(),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    ownerClubId: uuid("owner_club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    borrowerClubId: uuid("borrower_club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    /** Kiralamanın bittiği sezon (o sezonun sonunda döner). */
    season: integer("season").notNull(),
    fromSquad: squadType("from_squad").notNull(),
    /** Sahibindeki maaş ve sözleşme bitişi (PAF oyuncusunda 0 / null); dönüşte geri konur. */
    ownerSalary: bigint("owner_salary", { mode: "number" }).notNull().default(0),
    ownerContractUntilSeason: integer("owner_contract_until_season"),
    /** Kiralamanın yapıldığı teklif (bedel oradadır). */
    tradeId: uuid("trade_id").references(() => trades.id, { onDelete: "set null" }),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    returnedAt: timestamp("returned_at", { withTimezone: true }),
  },
  (t) => [
    index("player_loans_owner_idx").on(t.ownerClubId, t.returnedAt),
    index("player_loans_borrower_idx").on(t.borrowerClubId, t.returnedAt),
    uniqueIndex("player_loans_open_idx")
      .on(t.playerId)
      .where(sql`${t.returnedAt} is null`),
  ],
);

/**
 * Dostluk maçı teklifi (Halit kararı, 2026-12-06; GAME_DESIGN › Dostluk maçı; shared `friendly.ts`).
 * Kabul edilince maç fikstüre (`competition = 'friendly'`) yazılır ve `fixture_id` dolar.
 */
export const friendlies = pgTable(
  "friendlies",
  {
    id: id(),
    proposerClubId: uuid("proposer_club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    receiverClubId: uuid("receiver_club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
    status: text("status").$type<FriendlyStatus>().notNull().default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    fixtureId: uuid("fixture_id").references(() => fixtures.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    index("friendlies_proposer_idx").on(t.proposerClubId, t.status),
    index("friendlies_receiver_idx").on(t.receiverClubId, t.status),
  ],
);

/**
 * Kulübe özel haftalık aday listesi (GAME_DESIGN › Antrenör › Doğrudan anlaşma ve antrenör scout'u).
 * `generation` listenin üretildiği haftadır (`league/shortlist.ts`); hafta değişince liste yeniden
 * üretilir. `signedAt` bu listeden imza atıldıysa dolu (haftada en fazla bir imza).
 */
export const staffShortlists = pgTable(
  "staff_shortlists",
  {
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    kind: staffKind("kind").notNull(),
    generation: text("generation").notNull(),
    generatedAt: timestamp("generated_at", { withTimezone: true }).notNull(),
    signedAt: timestamp("signed_at", { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.clubId, t.kind] })],
);

/**
 * Listedeki bir aday: sabit maaş ve imza ücreti. Antrenör adayı `coaches`, avcı adayı `scouts`
 * tablosundadır (kulübü yok); bir antrenör ya da avcı aynı anda yalnızca bir listede olur.
 */
export const staffCandidates = pgTable(
  "staff_candidates",
  {
    id: id(),
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    kind: staffKind("kind").notNull(),
    slot: integer("slot").notNull(),
    coachId: uuid("coach_id").references(() => coaches.id, { onDelete: "cascade" }),
    scoutId: uuid("scout_id").references(() => scouts.id, { onDelete: "cascade" }),
    analystId: uuid("analyst_id").references(() => analysts.id, { onDelete: "cascade" }),
    salary: bigint("salary", { mode: "number" }).notNull(),
    signingFee: bigint("signing_fee", { mode: "number" }).notNull(),
  },
  (t) => [
    uniqueIndex("staff_candidates_coach").on(t.coachId),
    uniqueIndex("staff_candidates_scout").on(t.scoutId),
    uniqueIndex("staff_candidates_analyst").on(t.analystId),
    index("staff_candidates_club").on(t.clubId, t.kind),
  ],
);

/** Öneri satırındaki genç: üretilen değerler ve başlangıç ilerlemesi (alınınca `players`'a yazılır). */
export type ProspectData = GeneratedPlayer & {
  attributeProgress: Partial<Record<AttributeKey, number>>;
};

/**
 * Avcının genç önerileri (GAME_DESIGN › PAF takım ve altyapı › Haftalık geliş). `players` satırı
 * menajer öneriyi alınca açılır (aynı id ile). GİZLİ: `data` potansiyeli, gelişim katsayısını ve
 * yaşlanma profilini, `rangeSeed` aralığın tohumunu taşır; API'ye yalnızca `PlayerPublic` çıkar.
 */
export const youthProspects = pgTable(
  "youth_prospects",
  {
    id: id(),
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    /** Önerildiği hafta (`ShortlistWeek.generation`). */
    week: text("week").notNull(),
    /** Haftalık öneri; false ise sezonluk gelişte kadroya sığmayan genç. */
    weekly: boolean("weekly").notNull(),
    slot: integer("slot").notNull(),
    data: jsonb("data").$type<ProspectData>().notNull(),
    rangeSeed: uuid("range_seed").notNull().defaultRandom(),
  },
  (t) => [index("youth_prospects_club").on(t.clubId)],
);

export const budgetTransactions = pgTable(
  "budget_transactions",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id),
    /** Pozitif gelir, negatif gider. */
    amount: bigint("amount", { mode: "number" }).notNull(),
    kind: text("kind").$type<FinanceKind>().notNull(),
    description: text("description").notNull(),
    reference: text("reference"),
    /** Hareketin ait olduğu sezon (sezonluk gelir-gider dökümü için). */
    season: integer("season"),
    createdAt: createdAt(),
  },
  (t) => [index("budget_tx_club_idx").on(t.clubId, t.createdAt)],
);

/**
 * Kredi (GAME_DESIGN › Stadyum ve ekonomi › Kredi). Kulüp başına aynı anda tek süren kredi
 * (`loans_one_active`). Koşullar (vade, ek süre, ceza puanı) çekerken krediye yazılır: sonradan ayar
 * değişse de anlaşma değişmez. Tutarlar tam euro.
 */
export const loans = pgTable(
  "loans",
  {
    id: id(),
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    /** Çekildiği sezon. */
    season: integer("season").notNull(),
    plan: text("plan").$type<LoanPlan>().notNull(),
    principal: bigint("principal", { mode: "number" }).notNull(),
    totalDue: bigint("total_due", { mode: "number" }).notNull(),
    remaining: bigint("remaining", { mode: "number" }).notNull(),
    /** Taksitli planda ödenememiş taksitler. */
    overdue: bigint("overdue", { mode: "number" }).notNull().default(0),
    /** Taksitli planda maç başına taksit; vade sonunda planında 0. */
    installment: bigint("installment", { mode: "number" }).notNull().default(0),
    /** Asıl vade (maç); taksitler bu kadar maç kesilir. */
    termMatches: integer("term_matches").notNull(),
    /** Borcun tamamının ödenmesi gereken maç; her ceza `graceMatches` ekler. */
    dueAfterMatches: integer("due_after_matches").notNull(),
    graceMatches: integer("grace_matches").notNull(),
    penaltyPoints: integer("penalty_points").notNull(),
    matchesPlayed: integer("matches_played").notNull().default(0),
    /** Verilen puan cezası sayısı. */
    penalties: integer("penalties").notNull().default(0),
    status: text("status").$type<"active" | "repaid">().notNull().default("active"),
    takenAt: timestamp("taken_at", { withTimezone: true }).notNull(),
    repaidAt: timestamp("repaid_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("loans_one_active")
      .on(t.clubId)
      .where(sql`${t.status} = 'active'`),
  ],
);

/**
 * Krediye sayılan maçlar: her maç bir krediye bir kez sayılır (maç yeniden işlense de). Maç
 * silinse de sayım kalır (yabancı anahtar yok; kesilen taksit geri alınmaz).
 */
export const loanMatches = pgTable(
  "loan_matches",
  {
    loanId: uuid("loan_id")
      .notNull()
      .references(() => loans.id, { onDelete: "cascade" }),
    fixtureId: uuid("fixture_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.loanId, t.fixtureId] })],
);

/**
 * Lig puanı cezası (kredi borcu; GAME_DESIGN › Kredi). Sezonun puan tablosunda toplam puandan
 * düşülür. `round`: cezanın düştüğü andaki son oynanmış lig haftası (geçmiş tablolar için).
 */
export const pointDeductions = pgTable(
  "point_deductions",
  {
    id: id(),
    season: integer("season").notNull(),
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    points: integer("points").notNull(),
    round: integer("round").notNull(),
    reason: text("reason").notNull(),
    loanId: uuid("loan_id").references(() => loans.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("point_deductions_season_idx").on(t.season, t.clubId)],
);

/**
 * Kulübün sezonluk sponsor teklifleri ve seçimi (GAME_DESIGN › Stadyum ve ekonomi › Sponsor).
 * Teklifler sezon başlatılırken üretilir; tutarlar o anki ayardan teklife yazılır (sonradan ayar
 * değişse de anlaşma değişmez). `result*` yalnızca hedefli ve karışık teklifte sezon sonunda dolar.
 */
export const clubSponsors = pgTable(
  "club_sponsors",
  {
    season: integer("season").notNull(),
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    /** Hedefin hesaplandığı sezon başı ilk 11 gücü sırası (kulübün kendi liginde). */
    strengthRank: integer("strength_rank").notNull(),
    offers: jsonb("offers").$type<SponsorOffer[]>().notNull(),
    chosenKind: text("chosen_kind").$type<SponsorOfferKind>(),
    chosenAt: timestamp("chosen_at", { withTimezone: true }),
    /** Süre bitince kendiliğinden verilen sabit teklif. */
    auto: boolean("auto").notNull().default(false),
    resultPosition: integer("result_position"),
    resultMet: boolean("result_met"),
    resultPaid: bigint("result_paid", { mode: "number" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.season, t.clubId] })],
);

export const facilities = pgTable(
  "facilities",
  {
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    type: facilityType("type").notNull(),
    level: integer("level").notNull().default(1),
    /** Süren inşaat (bir üst seviyeye): başladığı ve biteceği an; inşaat yoksa null. */
    upgradeStartedAt: timestamp("upgrade_started_at", { withTimezone: true }),
    upgradeCompletesAt: timestamp("upgrade_completes_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.clubId, t.type] })],
);

/**
 * Zincirleme kayıt: günün mührü (GAME_DESIGN › Admin paneli ve güven › Zincirleme kayıt; shared
 * `seal.ts`). Gün başına bir satır; `leaves` o günün kayıt özetleridir (`{ kind, ref, hash }`).
 * Yalnızca eklenir: veritabanı tetikleyicisi UPDATE, DELETE ve TRUNCATE'i reddeder; ligi
 * sıfırlamak da silmez.
 */
export const dailySeals = pgTable("daily_seals", {
  day: text("day").primaryKey(),
  prevHash: text("prev_hash"),
  hash: text("hash").notNull(),
  leaves: jsonb("leaves").$type<SealLeaf[]>().notNull(),
  sealedAt: timestamp("sealed_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Lig haber akışı (shared `NewsItem`). Sistem haberleri (büyük anlar, duyurular) ve ileride yapay
 * zeka spikerin yazdıkları. Metinler gizli değer içermez (büyük anlarda artış miktarı yazılmaz).
 */
export const news = pgTable(
  "news",
  {
    id: id(),
    kind: text("kind").$type<NewsKind>().notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    /** Yazarın görünen adı (ör. "Lig yönetimi"). */
    author: text("author").notNull().default("Lig yönetimi"),
    source: text("source").$type<"ai" | "system">().notNull().default("system"),
    fixtureId: uuid("fixture_id").references(() => fixtures.id, { onDelete: "set null" }),
    /** Haberin ilgili olduğu kulüpler ve oyuncular ("Kulübüm" süzgeci ve bağlantılar için). */
    clubIds: uuid("club_ids")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    playerIds: uuid("player_ids")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    createdAt: createdAt(),
  },
  (t) => [index("news_created_idx").on(t.createdAt)],
);

/**
 * Yapay zeka spikerin yazdığı haberlerin iş kaydı: hangi haberin yazıldığı (aynı haber iki kez
 * yazılmasın) ve deneme durumu. Anahtar: `matchReport:<maç>`, `headline:<sezon>:<hafta>`,
 * `transferRumor:<sezon>:<hafta>`. Durumlar `match_commentaries` ile aynı.
 */
export const aiNews = pgTable("ai_news", {
  key: text("key").primaryKey(),
  status: text("status").$type<"working" | "ready" | "failed">().notNull(),
  newsId: uuid("news_id").references(() => news.id, { onDelete: "set null" }),
  attempts: integer("attempts").notNull().default(0),
  error: text("error"),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Sosyal akış (GAME_DESIGN › Sosyal akış; shared `feed.ts`): kurgusal hesapların paylaşımları.
 * `accountKey` hesabın sabit anahtarıdır (`ai/feed-accounts.ts`). Hangi olay için yazıldığı
 * `ai_news`'teki iş kaydında tutulur (`feed:` önekli anahtar); kaldırılan paylaşım yeniden yazılmaz.
 */
export const feedPosts = pgTable(
  "feed_posts",
  {
    id: id(),
    kind: text("kind").$type<FeedPostKind>().notNull(),
    accountKey: text("account_key").notNull(),
    text: text("text").notNull(),
    fixtureId: uuid("fixture_id").references(() => fixtures.id, { onDelete: "set null" }),
    clubIds: uuid("club_ids")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    createdAt: createdAt(),
  },
  (t) => [index("feed_posts_created_idx").on(t.createdAt)],
);

/** Paylaşımın yorumları: ya kurgusal bir hesabın (`accountKey`) ya da bir lig üyesinin (`userId`). */
export const feedComments = pgTable(
  "feed_comments",
  {
    id: id(),
    postId: uuid("post_id")
      .notNull()
      .references(() => feedPosts.id, { onDelete: "cascade" }),
    accountKey: text("account_key"),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("feed_comments_post_idx").on(t.postId, t.createdAt),
    index("feed_comments_user_idx").on(t.userId, t.createdAt),
    check("feed_comments_author", sql`(${t.accountKey} is null) <> (${t.userId} is null)`),
  ],
);

export const feedLikes = pgTable(
  "feed_likes",
  {
    postId: uuid("post_id")
      .notNull()
      .references(() => feedPosts.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.postId, t.userId] })],
);

/**
 * İki lig (GAME_DESIGN › Lig yapısı): sezonun lig dağılımı. Tek lig oynanan sezonda satır yoktur.
 * Admin sezonu başlatırken her kulübü bir lige atar (işlem kaydı `season.start`).
 */
export const seasonDivisions = pgTable(
  "season_divisions",
  {
    season: integer("season").notNull(),
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    division: text("division").$type<Division>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.season, t.clubId] })],
);

/**
 * Ses odasından çıkarılanlar (GAME_DESIGN › Sesli lobiler): `until`'e kadar o odaya token
 * verilmez. Her çıkarma ayrıca işlem kaydına (`voice.kick`) yazılır.
 */
export const voiceKicks = pgTable(
  "voice_kicks",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    roomId: text("room_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    until: timestamp("until", { withTimezone: true }).notNull(),
    actorUserId: uuid("actor_user_id"),
    createdAt: createdAt(),
  },
  (t) => [index("voice_kicks_room_user").on(t.roomId, t.userId)],
);

/**
 * Boş ses odasına biri girdi (GAME_DESIGN › Teknik notlar › Telefon bildirimi; kullanıcı isteği,
 * 2026-12-08): telefon bildirimi işi buradan herkese (giren hariç) "X ses odasında" bildirimi
 * çıkarır. Aynı oda için `push.voiceCooldownMinutes` içinde ikinci kayıt yazılmaz; bir günden eski
 * kayıtlar yeni kayıt yazılırken silinir.
 */
export const voiceNotices = pgTable(
  "voice_notices",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    roomId: text("room_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [index("voice_notices_room_created").on(t.roomId, t.createdAt)],
);

/**
 * Sezon sonu ödülleri (GAME_DESIGN › Sezon sonu ödülleri): ligin son maçı bitince oylama açılır,
 * `closesAt`'te kazananlar açıklanır (`revealedAt`).
 */
export const awardSeasons = pgTable("award_seasons", {
  season: integer("season").primaryKey(),
  opensAt: timestamp("opens_at", { withTimezone: true }).notNull(),
  closesAt: timestamp("closes_at", { withTimezone: true }).notNull(),
  revealedAt: timestamp("revealed_at", { withTimezone: true }),
});

/**
 * Ödül adayları (oylama açılırken istatistikten seçilir; o anki bilgilerle donar).
 * GİZLİ: `potentialGain` ve `growthGain` (kazanana uygulanan artış) yalnızca sunucuda kalır.
 */
export const awardCandidates = pgTable(
  "award_candidates",
  {
    id: id(),
    season: integer("season").notNull(),
    kind: text("kind").$type<AwardKind>().notNull(),
    /** İstatistik sırası (0 = en iyi); oylar eşitse bu sıra belirler. */
    position: integer("position").notNull(),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    clubId: uuid("club_id").references(() => clubs.id, { onDelete: "set null" }),
    playerName: text("player_name").notNull(),
    age: integer("age").notNull(),
    matches: integer("matches").notNull(),
    averageRating: real("average_rating"),
    transferFee: bigint("transfer_fee", { mode: "number" }),
    /** Yalnızca Puskás: aday gol (shared `AwardGoalSchema`). */
    goal: jsonb("goal").$type<{
      fixtureId: string;
      week: number;
      t: number;
      minute: number;
      added?: number;
      difficulty: number;
    }>(),
    winner: boolean("winner").notNull().default(false),
    potentialGain: integer("potential_gain"),
    growthGain: real("growth_gain"),
  },
  (t) => [uniqueIndex("award_candidates_slot").on(t.season, t.kind, t.playerId)],
);

/** Ödül oyları: kullanıcı başına ödül başına 1 oy, kapanana kadar değiştirilebilir. */
export const awardVotes = pgTable(
  "award_votes",
  {
    season: integer("season").notNull(),
    kind: text("kind").$type<AwardKind>().notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    candidateId: uuid("candidate_id")
      .notNull()
      .references(() => awardCandidates.id, { onDelete: "cascade" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.season, t.kind, t.userId] })],
);

/**
 * Sezon hedefi (GAME_DESIGN › Sezon hedefi; `league/season-goals.ts`). Kulüp başına sezonda tek
 * hedef; hedef onu seçen menajerindir (`userId`). Seçim ilk lig maçı başlayana kadar değiştirilebilir
 * (aynı satır güncellenir). Sezon kapanırken bir kez değerlendirilir: `status`, o andaki ilerleme
 * (`progress`) ve ödenen jeton yazılır. Sezon kaydı silinince (ligi sıfırla, iptal edilen sezonun
 * numarasının yeniden kullanılması) hedefleri de silinir (yabancı anahtar).
 */
export const seasonGoals = pgTable(
  "season_goals",
  {
    id: id(),
    season: integer("season")
      .notNull()
      .references(() => seasons.season, { onDelete: "cascade" }),
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    /** Hedefi seçen menajer. */
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<SeasonGoalKind>().notNull(),
    status: text("status").$type<SeasonGoalStatus>().notNull().default("active"),
    /** Değerlendirme anındaki ilerleme; `active` iken null (istekte hesaplanır). */
    progress: jsonb("progress").$type<SeasonGoalProgress>(),
    /** Ödenen jeton; yalnızca `achieved`. */
    reward: integer("reward"),
    pickedAt: timestamp("picked_at", { withTimezone: true }).notNull(),
    settledAt: timestamp("settled_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("season_goals_club").on(t.season, t.clubId),
    index("season_goals_user").on(t.userId),
  ],
);

/**
 * Lig kupası turları (GAME_DESIGN › Lig kupası). Sezon başında bütün turların takvimi yazılır;
 * her turun kurası önceki tur bitince çekilir (`drawnAt`). Kura tohumu açık verilerden türetilir
 * (`league/cup.ts` › `cupDrawSeed`).
 */
export const cupRounds = pgTable(
  "cup_rounds",
  {
    season: integer("season").notNull(),
    /** Turun sırası (0 = 1. tur). */
    position: integer("position").notNull(),
    key: text("key").$type<CupRoundKey>().notNull(),
    afterLeagueRound: integer("after_league_round").notNull(),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
    drawSeed: text("draw_seed"),
    drawnAt: timestamp("drawn_at", { withTimezone: true }),
    /** Yalnızca 1. tur: bir üst tura en iyi kaybeden olarak çıkanlar (tur bitince yazılır). */
    luckyLoserClubIds: uuid("lucky_loser_club_ids")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    /** Yalnızca 1. tur ve tek sayıda takımda: maç oynamadan geçen. */
    byeClubIds: uuid("bye_club_ids")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
  },
  (t) => [primaryKey({ columns: [t.season, t.position] })],
);

/** Kupa eşleşmesi: bir maç (`fixtures`, `competition = 'cup'`) ve kazananı. */
export const cupTies = pgTable(
  "cup_ties",
  {
    id: id(),
    season: integer("season").notNull(),
    position: integer("position").notNull(),
    fixtureId: uuid("fixture_id")
      .notNull()
      .references(() => fixtures.id, { onDelete: "cascade" }),
    /** Tarafsız saha (final): ev sahibi avantajı yok. */
    neutral: boolean("neutral").notNull().default(false),
    /**
     * Kupa ateşi alan takım: maç kilitlenirken ligde en az `cup.underdogGap` sıra aşağıda olan
     * (kilitte yazılır; kilitlenmemiş maçta null).
     */
    underdogClubId: uuid("underdog_club_id").references(() => clubs.id, { onDelete: "set null" }),
    winnerClubId: uuid("winner_club_id").references(() => clubs.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("cup_ties_fixture").on(t.fixtureId),
    index("cup_ties_round").on(t.season, t.position),
  ],
);

// --- Salı Turnuvası (GAME_DESIGN › Salı Turnuvası; shared `tournament.ts`; `league/tournament.ts`) ---

/**
 * Bir Salı'nın turnuvası. Satır, kayıt açılırken yazılır (`open`); kayıt kapanınca kura çekilir
 * (`drawn`) ya da turnuva oynanmaz (`cancelled`); final bitince `finished`.
 * Kura tohumu (`seed`) kayıt kapanana kadar gizlidir, özeti (`seedHash`) baştan açıktır.
 */
export const tournaments = pgTable(
  "tournaments",
  {
    id: id(),
    season: integer("season").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    entryClosesAt: timestamp("entry_closes_at", { withTimezone: true }).notNull(),
    status: text("status").$type<TournamentStatus>().notNull().default("open"),
    cancelReason: text("cancel_reason").$type<TournamentCancelReason>(),
    seed: text("seed").notNull(),
    seedHash: text("seed_hash").notNull(),
    /** Adminin bu turnuva için seçtiği yayın hızı; null ise `tournament.speed`. */
    speed: integer("speed").$type<LiveSpeed>(),
    /** Tablonun büyüklüğü (3–4 kulüpte 4, 5–8'de 8); kura çekilene kadar null. */
    size: integer("size").$type<TournamentSize>(),
    /** Turnuvaya giren kulüpler (tek kalana rakip olan bot hariç), kura sırasıyla. */
    participantClubIds: uuid("participant_club_ids")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    championClubId: uuid("champion_club_id").references(() => clubs.id, { onDelete: "set null" }),
    runnerUpClubId: uuid("runner_up_club_id").references(() => clubs.id, { onDelete: "set null" }),
    drawnAt: timestamp("drawn_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("tournaments_starts_at").on(t.startsAt)],
);

/** Turnuvaya katılmak isteyen kulüp. `selected`: kurada yer buldu mu (kura çekilene kadar null). */
export const tournamentEntries = pgTable(
  "tournament_entries",
  {
    tournamentId: uuid("tournament_id")
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    selected: boolean("selected"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tournamentId, t.clubId] })],
);

/**
 * Turnuva eşleşmesi: bir maç (`fixtures`, `competition = 'tournament'`) ve kazananı. `round` ilk
 * turdan sayılır (0); `slot` turdaki sıradır. Bay geçenin satırı yoktur (shared `tournamentFills`).
 */
export const tournamentTies = pgTable(
  "tournament_ties",
  {
    id: id(),
    tournamentId: uuid("tournament_id")
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    round: integer("round").notNull(),
    slot: integer("slot").notNull(),
    fixtureId: uuid("fixture_id")
      .notNull()
      .references(() => fixtures.id, { onDelete: "cascade" }),
    winnerClubId: uuid("winner_club_id").references(() => clubs.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("tournament_ties_fixture").on(t.fixtureId),
    uniqueIndex("tournament_ties_slot").on(t.tournamentId, t.round, t.slot),
  ],
);

/**
 * Derbi gerginliği (GAME_DESIGN › Derbiler): iki kulüp arasında biriken puanın kalemleri. Bir
 * eşleşmenin gerginliği o sezonun kalemlerinin toplamıdır; yeni sezonda önceki toplamın yarısı
 * `carryOver` olarak devreder. Kulüpler id'ye göre sıralıdır (`clubLow` < `clubHigh`).
 */
export const rivalryEntries = pgTable(
  "rivalry_entries",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    season: integer("season").notNull(),
    clubLow: uuid("club_low")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    clubHigh: uuid("club_high")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    /** Kalemi doğuran maç; geçen sezondan devreden puanda null. */
    fixtureId: uuid("fixture_id").references(() => fixtures.id, { onDelete: "cascade" }),
    reason: text("reason").$type<TensionReason>().notNull(),
    points: integer("points").notNull(),
    count: integer("count").notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [index("rivalry_entries_pair").on(t.season, t.clubLow, t.clubHigh)],
);

/**
 * Basın toplantısı soruları (GAME_DESIGN › Basın toplantısı): kulübün bir maç öncesi aldığı 3 soru
 * ve verdiği cevaplar. Sorular ilk açılışta kalıplardan seçilir (`template` = kalıbın sırası).
 * GİZLİ: `delta` (cevabın puanı) yalnızca kulübün sahibine görünür; moral kilitte maç girdisine
 * yazılır. Cevap değiştirilemez.
 */
export const pressQuestions = pgTable(
  "press_questions",
  {
    id: id(),
    fixtureId: uuid("fixture_id")
      .notNull()
      .references(() => fixtures.id, { onDelete: "cascade" }),
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    /** Toplantıdaki sırası (0–2). */
    position: integer("position").notNull(),
    template: integer("template").notNull(),
    text: text("text").notNull(),
    /** Sakin, sert, trol sırasıyla hazır cevaplar. */
    options: jsonb("options").$type<PressOption[]>().notNull(),
    tone: text("tone").$type<PressTone>(),
    delta: integer("delta"),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("press_questions_slot").on(t.fixtureId, t.clubId, t.position)],
);

/**
 * Büyük anlar (GAME_DESIGN › Büyük anlar): tutan her an bir satırdır. GİZLİ: artış miktarı ve
 * potansiyel yalnızca sunucuda kalır; herkese açık olan haberdir (`news`).
 */
export const bigMoments = pgTable(
  "big_moments",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    fixtureId: uuid("fixture_id").references(() => fixtures.id, { onDelete: "set null" }),
    season: integer("season").notNull(),
    kind: text("kind").$type<BigMomentKind>().notNull(),
    importance: real("importance").notNull(),
    chance: real("chance").notNull(),
    gain: integer("gain").notNull(),
    potentialBefore: integer("potential_before").notNull(),
    potentialAfter: integer("potential_after").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("big_moments_player_idx").on(t.playerId)],
);

// --- Ayarlar ve denetim ---

/** Denge değerleri. Kod önce buraya bakar, yoksa settings/defaults.ts. */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
});

/**
 * Dil modeline giden her istek (yapay zeka spiker). Aylık harcama buradan toplanır; başarısız
 * istek de satırdır (ücreti 0, `error` dolu). Spiker ayarlarının kendisi `settings` tablosunda
 * `commentator` anahtarındadır (denge ayarları listesinde görünmez; kendi admin ucu vardır).
 * İstek ve yanıt metni saklanmaz; anahtar hiçbir alana yazılmaz.
 */
export const aiRequests = pgTable(
  "ai_requests",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    /** "YYYY-MM" (lig saat dilimi): aylık harcama bu alana göre toplanır. */
    month: text("month").notNull(),
    /** Ne için üretildi: `matchCommentary`, `news` ya da `comparison` (model karşılaştırma). */
    feature: text("feature").notNull(),
    /** İsteğin konusu (ör. maç kimliği); yoksa null. */
    subject: text("subject"),
    provider: text("provider").$type<AiProvider>().notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    /** ABD doları. Sağlayıcı bildirmediyse `commentator.fallbackPrice` ile tahmin edilir. */
    costUsd: doublePrecision("cost_usd").notNull().default(0),
    durationMs: integer("duration_ms").notNull().default(0),
    /** Hata (kısa, anahtar içermez); başarılıysa null. */
    error: text("error"),
    createdAt: createdAt(),
  },
  (t) => [index("ai_requests_month_idx").on(t.month)],
);

/**
 * Append-only denetim kaydı. Migration'daki tetikleyici UPDATE/DELETE/TRUNCATE'i reddeder.
 * Kullanıcı silinse bile kayıt kalsın diye yabancı anahtar yoktur; e-posta da saklanır.
 */
export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    actorUserId: uuid("actor_user_id"),
    actorEmail: text("actor_email"),
    action: text("action").notNull(),
    target: text("target"),
    before: jsonb("before"),
    after: jsonb("after"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [index("audit_log_created_idx").on(t.createdAt)],
);
