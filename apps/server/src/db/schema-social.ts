import type {
  BugKind,
  Coupon,
  CouponSelection,
  GoalCandidate,
  LiveBet,
  LiveMarket,
  ManagerLook,
  MatchFixingException,
  MatchFixingLineupEntry,
  MatchFixingSignal,
  MatchFixingSimulation,
  MatchFixingClaimStatus,
  MatchDecor,
  MatchFixingStatus,
  MatchFixingSuspectDetail,
  Division,
  Position,
  StadiumDecor,
  TeamOfWeekLine,
  TrollKind,
  WalletTx,
} from "@kagz/shared";
import {
  bigint,
  boolean,
  customType,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { clubs, fixtures, friendlies, inboxMessages, news, players, users } from "./schema";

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

/**
 * Jeton cüzdanının hareketleri (GAME_DESIGN › İddia ve kara market). Bakiye = hareketlerin
 * toplamı. Kulüp kasasından tamamen ayrıdır; jeton satın alınamaz, kulüp bütçesine aktarılamaz.
 * `dedupeKey` aynı hareketin iki kez yazılmasını engeller (ör. `match:<fixtureId>:<userId>`,
 * `payout:<couponId>`).
 */
export const walletTransactions = pgTable(
  "wallet_transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<WalletTx["kind"]>().notNull(),
    amount: integer("amount").notNull(),
    /** Maç, kupon ya da kara market eşyası. */
    refId: text("ref_id"),
    dedupeKey: text("dedupe_key").notNull().unique(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("wallet_transactions_user_idx").on(t.userId, t.at)],
);

/** Kuponda sabitlenen seçim. `status` yalnızca kupon sonuçlanınca yazılır. */
export type StoredSelection = Omit<CouponSelection, "status"> & {
  status?: CouponSelection["status"];
};

/** Maç öncesi kuponlar: oranlar oynandığı anda sabitlenir, jeton hemen düşer. */
export const coupons = pgTable(
  "coupons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
    stake: integer("stake").notNull(),
    selections: jsonb("selections").$type<StoredSelection[]>().notNull(),
    status: text("status").$type<Coupon["status"]>().notNull().default("open"),
    /** Sonuçlanınca ödenen (yandıysa 0). */
    payout: integer("payout"),
    settledAt: timestamp("settled_at", { withTimezone: true }),
  },
  (t) => [
    index("coupons_user_idx").on(t.userId, t.placedAt),
    index("coupons_status_idx").on(t.status),
  ],
);

/** Maç ödülleri (galibiyet / beraberlik jetonu) dağıtılmış maçlar: her maç bir kez işlenir. */
export const bettingSettledFixtures = pgTable("betting_settled_fixtures", {
  fixtureId: uuid("fixture_id")
    .primaryKey()
    .references(() => fixtures.id, { onDelete: "cascade" }),
  settledAt: timestamp("settled_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Kara market kozmetik sahipliği (GAME_DESIGN › Kara market: kozmetik): bir kez alınır, kalıcıdır.
 * `itemId` shared `COSMETICS` kataloğundaki id (katalog sunucuda tutulmaz).
 */
export const cosmeticOwnership = pgTable(
  "cosmetic_ownership",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull(),
    boughtAt: timestamp("bought_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.itemId] })],
);

/** Menajerin takılı kozmetikleri ve pankart yazısı (satır yoksa boş görünüm). */
export const managerLooks = pgTable("manager_looks", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  look: jsonb("look").$type<ManagerLook>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

/**
 * Stadyum süsleri (GAME_DESIGN › Kara market: stadyum süsleri): kulübün seçimi (yer → süs) ve
 * yüklenen özel pankart görseli (1024×256 PNG ya da JPEG). Satır yoksa süs yok. Seviye düşünce
 * seçim silinmez; hakkı aşan yerler maça kopyalanmaz. `imageVersion` görsel adresinin sürümü.
 */
export const clubStadiumDecor = pgTable("club_stadium_decor", {
  clubId: uuid("club_id")
    .primaryKey()
    .references(() => clubs.id, { onDelete: "cascade" }),
  decor: jsonb("decor").$type<StadiumDecor>().notNull().default({}),
  image: bytea("image"),
  imageMime: text("image_mime"),
  imageVersion: integer("image_version").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Maçın donmuş süsleri: maç girdisi dondurulurken iki kulübün o anki süsleri kopyalanır. */
export const matchDecor = pgTable("match_decor", {
  fixtureId: uuid("fixture_id")
    .primaryKey()
    .references(() => fixtures.id, { onDelete: "cascade" }),
  decor: jsonb("decor").$type<MatchDecor>().notNull(),
  frozenAt: timestamp("frozen_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Kara market trolleri (GAME_DESIGN › Kara market: trol): başka bir kulübe süreli şaka, yalnızca
 * görünüş. `authorId` trol sürerken hiçbir yanıtta görünmez (bkz. `social/trolls.ts`). Yalan
 * haberde `newsId` haber akışındaki kayıttır; `endsAt` açıklanma anıdır.
 */
export const trolls = pgTable(
  "trolls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind").$type<TrollKind>().notNull(),
    authorId: uuid("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    targetClubId: uuid("target_club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    playerId: uuid("player_id").references(() => players.id, { onDelete: "set null" }),
    /** Lakap, stadyum adı ya da haber başlığı. */
    text: text("text").notNull(),
    extra: text("extra"),
    anonymous: boolean("anonymous").notNull(),
    /** Ayna yüzünden yapana döndü (yazar hemen açıklanır). */
    reflected: boolean("reflected").notNull().default(false),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    newsId: uuid("news_id").references(() => news.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    index("trolls_target_idx").on(t.targetClubId, t.endsAt),
    index("trolls_author_idx").on(t.authorId, t.createdAt),
    index("trolls_news_idx").on(t.newsId),
  ],
);

/** Kulüp savunması: aynanın bitiş anı (ayna kullanılınca boşalır). Kalkan kaldırıldı (2026-12-05). */
export const clubDefenses = pgTable("club_defenses", {
  clubId: uuid("club_id")
    .primaryKey()
    .references(() => clubs.id, { onDelete: "cascade" }),
  mirrorUntil: timestamp("mirror_until", { withTimezone: true }),
});

/**
 * Canlı bahisler (GAME_DESIGN › Canlı iddia): tekli, oran bahis anında sabitlenir, jeton hemen
 * düşer. `afterSeconds` fiyatın dayandığı maç saniyesi (lookahead dahil; "sıradaki gol" bundan
 * sonraki ilk gole bakar). Maç bitince `settleBetting` sonuçlandırır.
 */
export const liveBets = pgTable(
  "live_bets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    fixtureId: uuid("fixture_id")
      .notNull()
      .references(() => fixtures.id, { onDelete: "cascade" }),
    market: text("market").$type<LiveMarket>().notNull(),
    pick: text("pick").notNull(),
    odds: doublePrecision("odds").notNull(),
    stake: integer("stake").notNull(),
    placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
    minute: integer("minute").notNull(),
    scoreHome: integer("score_home").notNull(),
    scoreAway: integer("score_away").notNull(),
    afterSeconds: integer("after_seconds").notNull(),
    status: text("status").$type<LiveBet["status"]>().notNull().default("open"),
    payout: integer("payout"),
    settledAt: timestamp("settled_at", { withTimezone: true }),
  },
  (t) => [
    index("live_bets_user_idx").on(t.userId, t.placedAt),
    index("live_bets_open_idx").on(t.status, t.fixtureId),
  ],
);

/**
 * Troll bota yazılan cevaplar (GAME_DESIGN › Yapay zeka spiker › Troll bot; shared `inbox.ts`).
 * Her troll mesajına bir cevap. `publish`: cevap yazılırken `trollBot.replyPublishChance`
 * olasılığıyla belirlenir; true ise bot cevabı alıntılayan bir "Troll köşesi" haberi yazar (iş
 * kaydı `ai_news`'te `trollReply:<mesaj>` anahtarıyla). Mesaj silinince cevap da silinir.
 */
export const trollReplies = pgTable("troll_replies", {
  inboxMessageId: bigint("inbox_message_id", { mode: "number" })
    .primaryKey()
    .references(() => inboxMessages.id, { onDelete: "cascade" }),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  clubId: uuid("club_id").references(() => clubs.id, { onDelete: "set null" }),
  text: text("text").notNull(),
  publish: boolean("publish").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Şike tespiti: lig maçı bitince her menajerli kulübe verilen şüphe puanı (GAME_DESIGN › Admin
 * paneli ve güven › Şike tespiti; `social/match-fixing.ts`). Yalnızca admin uçları okur. Dizilimler
 * ve taktik özeti puan anındaki hâliyle saklanır (detaylı tarama ekranı için).
 */
export const matchFixingScores = pgTable(
  "match_fixing_scores",
  {
    fixtureId: uuid("fixture_id")
      .notNull()
      .references(() => fixtures.id, { onDelete: "cascade" }),
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    season: integer("season").notNull(),
    points: integer("points").notNull(),
    flagged: boolean("flagged").notNull(),
    signals: jsonb("signals").$type<MatchFixingSignal[]>().notNull(),
    exceptions: jsonb("exceptions").$type<MatchFixingException[]>().notNull(),
    played: jsonb("played").$type<MatchFixingLineupEntry[]>().notNull(),
    best: jsonb("best").$type<MatchFixingLineupEntry[]>().notNull(),
    tactic: jsonb("tactic").$type<MatchFixingSuspectDetail["tactic"]>().notNull(),
    status: text("status").$type<MatchFixingStatus>().notNull().default("open"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.fixtureId, t.clubId] }),
    index("match_fixing_scores_points").on(t.points),
  ],
);

/**
 * Bahisli dostluk maçı (GAME_DESIGN › Bahisli dostluk maçı; `social/friendly-wagers.ts`). Jeton
 * menajerin cüzdanından düşer ve geri döner (`wallet_transactions`); bu satır kimin ne koyduğunu ve
 * sonucu tutar. `week` maçın lig saat dilimindeki haftasının Pazartesi'si (sınırlar için).
 * `outcome`: `win` / `draw` maç oynandı; `void` iptal, hükmen ya da oynanamadı; `declined` teklif
 * reddedildi, geri çekildi ya da süresi doldu. Sonuçlanmamış bahiste `null`.
 */
export const friendlyWagers = pgTable(
  "friendly_wagers",
  {
    friendlyId: uuid("friendly_id")
      .primaryKey()
      .references(() => friendlies.id, { onDelete: "cascade" }),
    amount: integer("amount").notNull(),
    week: text("week").notNull(),
    proposerUserId: uuid("proposer_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Kabulde karşı tarafın menajeri; bekleyen teklifte `null`. */
    receiverUserId: uuid("receiver_user_id").references(() => users.id, { onDelete: "cascade" }),
    outcome: text("outcome").$type<"win" | "draw" | "void" | "declined">(),
    winnerClubId: uuid("winner_club_id").references(() => clubs.id, { onDelete: "set null" }),
    settledAt: timestamp("settled_at", { withTimezone: true }),
  },
  (t) => [
    index("friendly_wagers_week_idx").on(t.week),
    index("friendly_wagers_open_idx").on(t.settledAt),
  ],
);

/**
 * Şike cezaları (GAME_DESIGN › Şike tespiti › Cezalar; `social/match-fixing-penalty.ts`). Puan
 * silme `point_deductions`'a, para cezası bütçe hareketine yazılır; bu satır kararın kendisidir
 * (moral cezası buradan okunur: `morale` ise kulübün sonraki lig maçlarında moral düşer).
 */
export const matchFixingPenalties = pgTable(
  "match_fixing_penalties",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fixtureId: uuid("fixture_id")
      .notNull()
      .references(() => fixtures.id, { onDelete: "cascade" }),
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    season: integer("season").notNull(),
    points: integer("points").notNull(),
    fine: bigint("fine", { mode: "number" }).notNull(),
    cancelBets: boolean("cancel_bets").notNull(),
    morale: boolean("morale").notNull(),
    /** Moral cezası kaç lig maçı sürer (ceza anındaki ayar). */
    moraleMatches: integer("morale_matches").notNull().default(0),
    moraleAmount: doublePrecision("morale_amount").notNull().default(0),
    /** Taraftarsız oynanacak iç saha lig maçı sayısı (ceza anındaki ayar; 0 = ceza yok). */
    closedDoorMatches: integer("closed_door_matches").notNull().default(0),
    announced: boolean("announced").notNull(),
    reason: text("reason").notNull(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("match_fixing_penalties_club").on(t.clubId, t.createdAt)],
);

/**
 * Kuponları iptal edilen maçlar: bu maçın seçimleri her zaman geçersiz (void) sayılır
 * (`social/betting.ts` › `selectionStatuses`). Maç başına bir kez.
 */
export const matchFixingBetCancels = pgTable("match_fixing_bet_cancels", {
  fixtureId: uuid("fixture_id")
    .primaryKey()
    .references(() => fixtures.id, { onDelete: "cascade" }),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Şike iddiaları (GAME_DESIGN › Şike tespiti › Şike iddiası; `social/match-fixing-claims.ts`).
 * Menajer başına sezonda `matchFixing.claimsPerSeason`, aynı maç için bir kez. `season` iddianın
 * yapıldığı sezondur (hak sayımı için).
 */
export const matchFixingClaims = pgTable(
  "match_fixing_claims",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fixtureId: uuid("fixture_id")
      .notNull()
      .references(() => fixtures.id, { onDelete: "cascade" }),
    claimantUserId: uuid("claimant_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** İddia anındaki kulübü (menajer kulüp değiştirse de iddia o kulübün adıyla görünür). */
    claimantClubId: uuid("claimant_club_id").references(() => clubs.id, { onDelete: "set null" }),
    season: integer("season").notNull(),
    reason: text("reason").notNull(),
    status: text("status").$type<MatchFixingClaimStatus>().notNull().default("open"),
    decisionNote: text("decision_note"),
    deciderUserId: uuid("decider_user_id").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("match_fixing_claims_once").on(t.fixtureId, t.claimantUserId),
    index("match_fixing_claims_claimant").on(t.claimantUserId, t.season),
  ],
);

/**
 * Karşı-olgu simülasyonu (GAME_DESIGN › Şike tespiti › Detaylı tarama;
 * `social/match-fixing-simulation.ts`). Admin isteyince `pending` yazılır, maç günü işi dakikada bir
 * maçı hesaplar ve `done` yapar. `clubs`: her menajerli kulüp için oynatılan ve en iyi dizilimle
 * kazanma, beraberlik, kaybetme oranları.
 */
export const matchFixingSimulations = pgTable(
  "match_fixing_simulations",
  {
    fixtureId: uuid("fixture_id")
      .primaryKey()
      .references(() => fixtures.id, { onDelete: "cascade" }),
    status: text("status").$type<"pending" | "done">().notNull(),
    runs: integer("runs").notNull(),
    clubs: jsonb("clubs").$type<MatchFixingSimulation["clubs"]>().notNull().default([]),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("match_fixing_simulations_status").on(t.status, t.requestedAt)],
);

/**
 * Haftanın 11'i (GAME_DESIGN › Haftanın 11'i ve ayın menajeri): seçilen her oyuncu bir satır.
 * `weekKey` = `<season>:<division|->:<round>`; aynı hafta iki kez yazılmaz (benzersiz indeks).
 * Lig sıfırlanınca oyuncu, kulüp ve maç silindiği için satırlar da silinir.
 */
export const teamOfWeekPicks = pgTable(
  "team_of_week_picks",
  {
    weekKey: text("week_key").notNull(),
    season: integer("season").notNull(),
    round: integer("round").notNull(),
    division: text("division").$type<Division>(),
    /** Hat sırası + hat içi sıra (0–10): ekranda dizilişi korur. */
    slot: integer("slot").notNull(),
    line: text("line").$type<TeamOfWeekLine>().notNull(),
    position: text("position").$type<Position>().notNull(),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    fixtureId: uuid("fixture_id")
      .notNull()
      .references(() => fixtures.id, { onDelete: "cascade" }),
    playerName: text("player_name").notNull(),
    clubName: text("club_name").notNull(),
    rating: doublePrecision("rating").notNull(),
    goals: integer("goals").notNull(),
    assists: integer("assists").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.weekKey, t.slot] }),
    index("team_of_week_picks_player").on(t.playerId),
    index("team_of_week_picks_club").on(t.clubId),
    index("team_of_week_picks_season").on(t.season),
  ],
);

/**
 * Ayın menajeri (GAME_DESIGN › Haftanın 11'i ve ayın menajeri): her 4 lig haftasında bir satır.
 * `block` 1 = 1–4. haftalar. Kazananın o anki kullanıcısı yazılır (kulüp sonradan el değiştirse de).
 */
export const managerOfMonth = pgTable(
  "manager_of_month",
  {
    season: integer("season").notNull(),
    block: integer("block").notNull(),
    fromRound: integer("from_round").notNull(),
    toRound: integer("to_round").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    clubName: text("club_name").notNull(),
    points: integer("points").notNull(),
    goalDiff: integer("goal_diff").notNull(),
    goalsFor: integer("goals_for").notNull(),
    reward: integer("reward").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.season, t.block] }),
    index("manager_of_month_user").on(t.userId),
  ],
);

/**
 * Lig rekorlarının son bilinen değerleri (GAME_DESIGN › Lig rekorları). Rekorlar veriden hesaplanır;
 * bu tablo yalnızca kırılan rekoru fark etmek için (`social/league-records.ts`). `__lastMatchAt`
 * satırı son hesaptaki en yeni maçın zamanını (ms) tutar.
 */
export const leagueRecords = pgTable("league_records", {
  key: text("key").primaryKey(),
  value: doublePrecision("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Maç ekranından gelen hata bildirimleri ("Hata bildir" düğmesi); yalnızca adminler okur. */
export const bugReports = pgTable(
  "bug_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    fixtureId: uuid("fixture_id")
      .notNull()
      .references(() => fixtures.id, { onDelete: "cascade" }),
    second: doublePrecision("second").notNull(),
    kind: text("kind").$type<BugKind>().notNull(),
    note: text("note").notNull().default(""),
    view: text("view").$type<"3d" | "2d">().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    doneAt: timestamp("done_at", { withTimezone: true }),
  },
  (t) => [index("bug_reports_user_created_idx").on(t.userId, t.createdAt)],
);
