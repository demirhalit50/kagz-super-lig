import { simulateMatch, type EngineConfig, type EngineTeam } from "@kagz/engine";
import { liveEndMs, liveSpeedAt, shootoutDurationMs, type MatchInput } from "@kagz/shared";
import { and, asc, eq, gt, inArray, lt, lte, notInArray, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  clubs,
  fixtures,
  matchEvents,
  matchInputs,
  matches,
  players,
  tactics,
  type MatchAftermathData,
} from "../db/schema";
import { verifySeed } from "../domain/commit-reveal";
import {
  entryCondition,
  recoveryRules,
  restedCondition,
  type RecoveryRules,
} from "../domain/condition";
import { dayForm } from "../domain/day-form";
import { autoFormationOf } from "../league/auto-formation";
import { runDueAwards } from "../league/awards";
import { cupMatchSetup, recordCupResult } from "../league/cup";
import { isExhibition, official } from "../league/competition";
import { playoffMatchConfig, scheduleDuePlayoff } from "../league/divisions";
import { brawlConfig, recordTension, tensionOf } from "../league/derby";
import { wornKits } from "../league/kits";
import { pressMoraleBonus } from "../league/press";
import {
  addYellow,
  applyAftermath,
  injuryUntil,
  matchAftermath,
  matchSquad,
  type DisciplineRules,
} from "../domain/discipline";
import { hashMatchInput } from "../domain/match-input";
import { moraleLevelOf } from "../domain/morale";
import { rowToInternal, toEnginePlayer } from "../domain/players";
import { resolveMatchTactic } from "../domain/tactics";
import {
  runDueAuctions,
  settleAuctions,
  type ClosedAuction,
  type OpenedAuction,
} from "../league/auction";
import { clubRecoveryFactor, teamStaff } from "../league/coach-effects";
import { completeConstructions } from "../league/facilities";
import { topUpOpenPools, type PoolTopUp } from "../league/transfer-window";
import { playYouthMatch } from "../league/youth-league";
import { recordBigMoments, type FinishedMatch } from "../league/big-moments";
import { analystCounterBonus } from "../league/analyst-effects";
import { ensureBotAnalysts } from "../league/analyst-shortlist";
import { ensureBotCoaches } from "../league/coach-shortlist";
import { runDueDevelopment } from "../league/development";
import { runYouthWeek } from "../league/youth-weekly";
import { recordMatchFinance } from "../league/finance";
import { settleLoansAfterFixture } from "../league/loans";
import { fixtureManagers } from "../league/managers";
import { updateMorale } from "../league/morale";
import { updatePlayingTime } from "../league/playing-time";
import { initialSpeedChanges } from "../live/matchday-speed";
import { runDueSeasonEnd } from "../league/season-end";
import {
  recordTournamentResult,
  runDueTournaments,
  tournamentMatchConfig,
  type TournamentRun,
} from "../league/tournament";
import { queueMatchReports, queueTrainingReports } from "../mail/reports";
import { assignDueSponsors } from "../league/sponsor";
import { getSetting } from "../settings/service";
import { settleBetting } from "../social/betting";
import { settleFriendlyWagers } from "../social/friendly-wagers";
import { runDuePulse } from "../health/league-pulse";
import { closeDueGoalOfWeeks } from "../social/goal-of-week";
import { runDueTeamsOfWeek } from "../social/team-of-week";
import { runDueManagerOfMonth } from "../social/manager-of-month";
import { runLeagueRecords } from "../social/league-records";
import { scoreMatchFixing } from "../social/match-fixing";
import { isClosedDoorFixture, matchFixingMorale } from "../social/match-fixing-penalty";
import { runDueMatchFixingSimulation } from "../social/match-fixing-simulation";
import { freezeMatchDecor } from "../social/stadium-decor";
import type { VoiceBackend } from "../voice/livekit";
import { closeEndedMatchRooms } from "../voice/rooms";

export interface MatchdayOptions {
  /** Bu ana göre kilit ve maç saati gelmiş maçlar işlenir. */
  now?: Date;
  /** Geliştirme için: tarihe bakmadan bu hafta ve öncesini kilitle ve oynat. */
  upToRound?: number;
  /**
   * Canlı yayın (GAME_DESIGN › Maç izleme kuralları): saati gelen maç simüle edilir ve `live`
   * olur; sonuç ve oyunculara etkisi yayın bitince işlenir. Kapalıyken (testler, `seed`,
   * `upToRound`) maç hemen `played` olur.
   */
  broadcast?: boolean;
  /**
   * Ses sunucusu: verilirse kapanmış maç odaları orada da silinir (`voice/rooms.ts` ›
   * `closeEndedMatchRooms`). Yalnızca dakikalık iş verir; testlerde ve `seed`'de yoktur.
   */
  voice?: VoiceBackend | null;
}

export interface MatchdaySummary {
  /** Bu çalışmada kilitlenen (girdisi dondurulan) maçlar. */
  locked: string[];
  /** Yayını başlayan maçlar (`live`); skor yayın bitene kadar hiçbir yere yazılmaz. */
  started: string[];
  /** Sonucu kesinleşen maçlar (`played`). */
  played: { fixtureId: string; score: string }[];
  /** Günlük gelişimi işlenen gün (YYYY-MM-DD; günde bir kez). */
  developed: string[];
  /** Bu çalışmada kapanan sezon (yaşlanma ve emeklilik işlendi); yoksa null. */
  seasonEnded: number | null;
  /** İki ligde kurulan play-off maçı (bu çalışmada); yoksa null. */
  playoffScheduled: string | null;
  /** Sezon ödülleri: oylaması açılan ve kazananları açıklanan sezonlar. */
  awards: { opened: number[]; revealed: number[] };
  /** Bu çalışmada açılan transfer dönemleri (havuzu üretildi). */
  auctionsOpened: OpenedAuction[];
  /** Bu çalışmada kapanan transfer dönemleri (bütün oyuncuları kesinleşti). */
  auctionsClosed: ClosedAuction[];
  /** Açılmamış dalgaları mevki sayısına tamamlanan açık dönemler. */
  auctionPoolsToppedUp: PoolTopUp[];
  /** Bu çalışmada biten tesis inşaatı sayısı. */
  constructionsCompleted: number;
  /** Antrenörsüz kaldığı için kendiliğinden antrenör tutan bot kulüp sayısı. */
  botCoachesHired: number;
  /** Analistsiz kaldığı için kendiliğinden analist tutan bot kulüp sayısı. */
  botAnalystsHired: number;
  /** Seçim süresi dolduğu için kendiliğinden sabit sponsor teklifi verilen kulüp sayısı. */
  sponsorsAssigned: number;
  /** PAF'ın haftalık gelişi yapılan kulüp sayısı. */
  youthWeekly: number;
  /** Salı Turnuvası: bu çalışmada kaydı açılan, kurası çekilen ve iptal edilen turnuvalar. */
  tournaments: TournamentRun;
  /** Kapandığı için ses sunucusunda silinen maç odaları. */
  voiceRoomsClosed: string[];
  /** Başka bir işçi aynı anda işlediği için atlananlar. */
  skipped: number;
  /** Hata veren maçlar: diğer maçları durdurmaz, sonraki çalışmada yeniden denenir. */
  failed: {
    fixtureId: string;
    step:
      | "lock"
      | "play"
      | "finish"
      | "develop"
      | "awards"
      | "playoff"
      | "youthWeek"
      | "seasonEnd"
      | "auction"
      | "facilities"
      | "botCoaches"
      | "botAnalysts"
      | "goalOfWeek"
      | "teamOfWeek"
      | "managerOfMonth"
      | "leagueRecords"
      | "betting"
      | "friendlyWagers"
      | "matchFixingSimulation"
      | "pulse"
      | "sponsor"
      | "tournament"
      | "voice";
    error: string;
  }[];
}

const EVENT_BATCH = 500;

type FixtureRow = typeof fixtures.$inferSelect;

/**
 * Takımın maç girdisi. Her oyuncuya o maçtaki günün formu (maçın seed'inden, domain/day-form.ts)
 * ve maç saatindeki giriş kondisyonu (domain/condition.ts) yazılır; ikisi de girdiyle birlikte
 * dondurulur ve taahhüt edilir.
 */
async function loadTeam(
  db: Db,
  clubId: string,
  fixture: Pick<
    FixtureRow,
    "id" | "seed" | "scheduledAt" | "homeClubId" | "awayClubId" | "competition"
  >,
  recovery: RecoveryRules,
  friendly = false,
): Promise<EngineTeam> {
  const [club] = await db.select().from(clubs).where(eq(clubs.id, clubId));
  if (!club) throw new Error(`Kulüp yok: ${clubId}`);
  // Maç kadrosu: sakat ve cezalı olmayan A takım oyuncuları; 11 çıkmıyorsa PAF'tan tamamlanır
  // (GAME_DESIGN › Sakatlık ve kart cezaları).
  const rows = await db
    .select()
    .from(players)
    .where(eq(players.clubId, clubId))
    .orderBy(asc(players.shirtNumber), asc(players.id));
  const chosen = matchSquad(
    await withPendingAftermath(db, clubId, fixture, rows),
    fixture.scheduledAt,
    // Kiralık oyuncu sahibi olan kulübe karşı oynayamaz (GAME_DESIGN › Kiralık oyuncu); dostlukta oynar.
    friendly ? null : fixture.homeClubId === clubId ? fixture.awayClubId : fixture.homeClubId,
  );
  const squad = chosen.map(rowToInternal);
  if (squad.length < 11) throw new Error(`Kulübün 11 oyuncusu yok: ${club.name}`);
  const [saved] = await db.select().from(tactics).where(eq(tactics.clubId, clubId));
  // Kondisyoner: antrenörün toparlanmaya etkisi (antrenörsüz 1).
  const coachRecovery = await clubRecoveryFactor(db, clubId);
  // Maç saatindeki giriş kondisyonu: girdiye yazılır; taktiği olmayan kulübün otomatik dizilimi de
  // yorgun oyuncuyu bununla dinlendirir (GAME_DESIGN › Maça giriş kondisyonu › Otomatik doldur).
  const conditions = chosen.map((row) =>
    entryCondition(
      {
        condition: row.condition,
        conditionAt: row.conditionAt,
        age: row.age,
        stamina: row.attributes.physical.stamina,
      },
      fixture.scheduledAt,
      recovery,
      coachRecovery,
    ),
  );
  const conditionById = new Map(chosen.map((row, i) => [row.id, conditions[i]!]));
  // Taktiği olmayan bot kendi sabit formasyonunu oynar (GAME_DESIGN › Bot formasyonu).
  const tactic = resolveMatchTactic(
    saved?.tactic,
    squad,
    (id) => conditionById.get(id),
    await autoFormationOf(db, clubId),
  );
  // Kondisyonerin sakatlık riski ve formasyona (senaryo formasyonları dahil) alışma kaybı
  // (etkisizse alan yazılmaz).
  const scenarioFormations = Object.fromEntries(
    Object.entries(tactic.scenarioShapes ?? {}).flatMap(([k, shape]) =>
      shape ? [[k, shape.formation]] : [],
    ),
  );
  const coachStaff = await teamStaff(db, clubId, fixture, tactic.formation, scenarioFormations);
  // Analistin karşı taktik etkisi (GAME_DESIGN › Analist › Maça küçük etki; yoksa alan yazılmaz).
  const counterBonus = await analystCounterBonus(
    db,
    clubId,
    fixture.homeClubId === clubId ? fixture.awayClubId : fixture.homeClubId,
    tactic.instructions,
    fixture.scheduledAt,
  );
  const withCounter = counterBonus > 0 ? { ...coachStaff, counterBonus } : coachStaff;
  // Dostluk maçında sakatlık olmaz (GAME_DESIGN › Dostluk maçı).
  const staff = friendly ? { ...withCounter, injuryRisk: 0 } : withCounter;
  // Basın toplantısı morali (GAME_DESIGN › Basın toplantısı); moral normalse alan yazılmaz.
  // Şike moral cezası (GAME_DESIGN › Şike tespiti › Cezalar) da buraya eklenir (−2…2 arası).
  const moraleBonus = Math.max(
    -2,
    Math.min(
      2,
      (await pressMoraleBonus(db, fixture.id, clubId)) +
        (await matchFixingMorale(db, clubId, fixture)),
    ),
  );
  // Oyuncu morali (GAME_DESIGN › Oyuncu morali): kilit anındaki seviye; normalse alan yazılmaz.
  const moraleLevels = await getSetting(db, "morale.levels");
  const morale = chosen.map((row) => moraleLevelOf(row.morale, moraleLevels));
  return {
    meta: { id: club.id, name: club.name },
    players: chosen.map((row, i) => ({
      ...toEnginePlayer(squad[i]!),
      form: dayForm(fixture.seed, row.id),
      ...(morale[i] ? { morale: morale[i] } : {}),
      condition: conditions[i]!,
    })),
    tactic,
    ...(staff ? { staff } : {}),
    ...(moraleBonus !== 0 ? { moraleBonus } : {}),
  };
}

/**
 * Bir dakikadan yakın başlayan maçlar aynı anda sayılır (aynı haftanın maçları); bir kulübün
 * "önceki" maçı en az bu kadar önce başlamış olandır.
 */
const SAME_TIME_MS = 60_000;
const sameTimeBefore = (at: Date) => new Date(at.getTime() - SAME_TIME_MS);

async function disciplineRules(db: Db): Promise<DisciplineRules> {
  return {
    directRedBan: await getSetting(db, "discipline.directRedBan"),
    secondYellowBan: await getSetting(db, "discipline.secondYellowBan"),
    yellowLimit: await getSetting(db, "discipline.yellowLimit"),
    yellowBan: await getSetting(db, "discipline.yellowBan"),
  };
}

type PlayerRow = typeof players.$inferSelect;

/**
 * Kulübün yayını sürdüğü için henüz kesinleşmemiş (`live`) önceki maçlarının sonucu, oyuncu
 * satırlarına bellekte uygulanır: sakatlık, kart cezası, sarı kart birikimi ve maçı bıraktığı
 * kondisyon. Yayın sürerken sakatlanan ya da kırmızı gören oyuncu sonraki maçın kadrosuna girmez,
 * yorulan oyuncu yorgun başlar. Veritabanına yine maç kesinleşince `finalizeFixture` yazar (aynı
 * hesap; kesinleşme sırası `finishLiveFixture`'da korunur).
 */
async function withPendingAftermath(
  db: Db,
  clubId: string,
  fixture: Pick<FixtureRow, "id" | "scheduledAt">,
  rows: PlayerRow[],
): Promise<PlayerRow[]> {
  const pending = await db
    .select({
      id: fixtures.id,
      homeClubId: fixtures.homeClubId,
      scheduledAt: fixtures.scheduledAt,
      aftermath: matches.aftermath,
      input: matchInputs.input,
    })
    .from(fixtures)
    .innerJoin(matches, eq(matches.fixtureId, fixtures.id))
    .innerJoin(matchInputs, eq(matchInputs.fixtureId, fixtures.id))
    .where(
      and(
        eq(fixtures.status, "live"),
        or(eq(fixtures.homeClubId, clubId), eq(fixtures.awayClubId, clubId)),
        lt(fixtures.scheduledAt, sameTimeBefore(fixture.scheduledAt)),
        // Dostluk maçı oyunculara iz bırakmaz.
        official(),
      ),
    )
    .orderBy(asc(fixtures.scheduledAt), asc(fixtures.id));
  if (pending.length === 0) return rows;
  const rules = await disciplineRules(db);
  const injuryDays = await getSetting(db, "injury.days");
  const recovery = await recoveryRules(db);
  const coach = await clubRecoveryFactor(db, clubId);
  let out = rows;
  for (const p of pending) {
    if (!p.aftermath) continue;
    const cards = await db
      .select({ type: matchEvents.type, playerId: matchEvents.playerId })
      .from(matchEvents)
      .where(
        and(eq(matchEvents.fixtureId, p.id), inArray(matchEvents.type, ["yellowCard", "redCard"])),
      )
      .orderBy(asc(matchEvents.seq));
    const played = new Set([...p.input.home.players, ...p.input.away.players].map((x) => x.id));
    out = applyAftermath(
      out,
      played,
      matchAftermath(cards as Parameters<typeof matchAftermath>[0], p.aftermath.injuries, rules),
      rules,
      { matchAt: p.scheduledAt, days: injuryDays },
    );
    const final =
      p.homeClubId === clubId ? p.aftermath.finalCondition.home : p.aftermath.finalCondition.away;
    out = out.map((row) => {
      if (final[row.id] !== undefined) {
        return { ...row, condition: final[row.id]!, conditionAt: p.scheduledAt };
      }
      // Oynamayan dinlenme bonusu alır (`recordCondition` ile aynı kural).
      const rested = restedCondition(
        {
          condition: row.condition,
          conditionAt: row.conditionAt,
          age: row.age,
          stamina: row.attributes.physical.stamina,
        },
        p.scheduledAt,
        recovery,
        coach,
      );
      return rested === null ? row : { ...row, condition: rested, conditionAt: p.scheduledAt };
    });
  }
  return out;
}

/**
 * Motor ayarları (`settings` › `engine.*`): kilit anındaki değerler girdiyle birlikte dondurulur.
 * `bigMatch`: derbi, kupa finali ya da play-off maçı (GAME_DESIGN › Kişilik maçta); hırslı
 * oyuncunun artısı yalnızca bu maçlarda yazılır.
 */
async function engineConfig(db: Db, bigMatch: boolean): Promise<Partial<EngineConfig>> {
  return {
    homeAdvantage: await getSetting(db, "engine.homeAdvantage"),
    xgMultiplier: await getSetting(db, "engine.xgMultiplier"),
    tacticStrength: await getSetting(db, "engine.tacticStrength"),
    aerialShots: await getSetting(db, "engine.aerialShots"),
    captainMaxRelief: await getSetting(db, "engine.captain.maxRelief"),
    personality: {
      ambitiousBonus: bigMatch ? await getSetting(db, "engine.personality.ambitiousBigMatch") : 0,
      lazyLateDrain: await getSetting(db, "engine.personality.lazyLateDrain"),
    },
    // Oyuncu morali (GAME_DESIGN › Oyuncu morali): seviye başına etki.
    moraleEffect: await getSetting(db, "morale.effect"),
    // Oyuncu değişikliği gerçek maçlarda açık.
    substitutions: true,
    // `tacticalMovement` bilerek kapalı: açıkken maç başına gol 2,77'den 1,85'e düşüyordu (600'er
    // maç, 2026-12-28). Gol dengesi testleri bu yolu da ölçmeden açılmaz.
  };
}

/**
 * Maçı kilitler (transaction içinde çağrılır): iki takımın o anki kadrosu ve taktiği ile motor
 * ayarları dondurulur, özeti fikstürde yayımlanır, durum `locked` olur. Maç tam bu girdiyle
 * oynanır; kilitten sonraki hiçbir değişiklik (taktik, kadro, ayar) maçı etkilemez.
 */
async function lockFixture(tx: Db, fixture: FixtureRow): Promise<MatchInput> {
  // jsonb'ye yazılıp okunacak: özet de aynı (JSON'dan geçmiş) değer üzerinden hesaplanır.
  const recovery = await recoveryRules(tx);
  // Dostluk ve Salı Turnuvası maçı (GAME_DESIGN › Dostluk maçı, Salı Turnuvası): derbi, kavga ve
  // sakatlık yok.
  const friendly = isExhibition(fixture.competition);
  // Derbi (GAME_DESIGN › Derbiler): gerginlik kilit anında eşiğe ulaştıysa kart olasılığı artar.
  const tension = friendly
    ? 0
    : await tensionOf(tx, fixture.homeClubId, fixture.awayClubId, fixture.season);
  const derby = !friendly && tension >= (await getSetting(tx, "derby.threshold"));
  const cardMultiplier = derby ? await getSetting(tx, "derby.cardMultiplier") : 1;
  // Kavga (GAME_DESIGN › Derbiler › Kavga): gerginliğe bağlı olasılık; düşükse ayar yazılmaz.
  const brawl = friendly ? null : await brawlConfig(tx, tension);
  // Kupa (GAME_DESIGN › Lig kupası): uzatma ve penaltı, finalde tarafsız saha, kupa ateşi.
  const cup = fixture.competition === "cup" ? await cupMatchSetup(tx, fixture) : null;
  // Play-off (iki lig): tarafsız saha, uzatma ve penaltı.
  const playoff = fixture.competition === "playoff" ? await playoffMatchConfig(tx) : null;
  const underdog = (clubId: string) =>
    cup && cup.underdogClubId === clubId ? { underdogBonus: cup.underdogBonus } : {};
  // Büyük maç (GAME_DESIGN › Kişilik maçta): derbi, kupa finali ve play-off.
  const bigMatch = derby || cup?.final === true || playoff !== null;
  const input = JSON.parse(
    JSON.stringify({
      config: {
        ...(await engineConfig(tx, bigMatch)),
        ...(cardMultiplier !== 1 ? { cardMultiplier } : {}),
        ...(brawl ? { brawl } : {}),
        ...(cup?.config ?? {}),
        ...(playoff ?? {}),
        // Salı Turnuvası: tarafsız saha; berabere biterse uzatmasız penaltılar.
        ...(fixture.competition === "tournament" ? tournamentMatchConfig() : {}),
        // Şike cezası: taraftarsız maçta ev sahibi avantajı yok.
        ...((await isClosedDoorFixture(tx, fixture)) ? { homeAdvantage: 0 } : {}),
      },
      home: {
        ...(await loadTeam(tx, fixture.homeClubId, fixture, recovery, friendly)),
        ...underdog(fixture.homeClubId),
      },
      away: {
        ...(await loadTeam(tx, fixture.awayClubId, fixture, recovery, friendly)),
        ...underdog(fixture.awayClubId),
      },
      // Formalar (GAME_DESIGN › Forma tasarımı): motor kullanmaz; maç ekranı ve 3D tekrar için.
      kits: await wornKits(tx, fixture.homeClubId, fixture.awayClubId),
    }),
  ) as MatchInput;
  await tx.insert(matchInputs).values({ fixtureId: fixture.id, input });
  await freezeMatchDecor(tx, fixture); // Stadyum süsleri (Halit, social/stadium-decor.ts)
  await tx
    .update(fixtures)
    .set({ status: "locked", inputHash: hashMatchInput(fixture.seed, input), derby })
    .where(eq(fixtures.id, fixture.id));
  return input;
}

/**
 * İki kulüpten birinin bu maçtan önce başlayan, verilen durumdaki bir maçı var mı. Dostluk ve Salı
 * Turnuvası maçı oyunculara iz bırakmadığı için sıra beklemez ve resmi maçlara da sıra bekletmez.
 */
async function hasEarlierFixture(
  tx: Db,
  fixture: FixtureRow,
  statuses: ("scheduled" | "locked" | "live")[],
): Promise<boolean> {
  if (isExhibition(fixture.competition)) return false;
  const clubIds = [fixture.homeClubId, fixture.awayClubId];
  const [row] = await tx
    .select({ id: fixtures.id })
    .from(fixtures)
    .where(
      and(
        inArray(fixtures.status, statuses),
        or(inArray(fixtures.homeClubId, clubIds), inArray(fixtures.awayClubId, clubIds)),
        lt(fixtures.scheduledAt, sameTimeBefore(fixture.scheduledAt)),
        official(),
      ),
    )
    .limit(1);
  return row !== undefined;
}

/** Satırı bu transaction için kilitler; başka işçi tutuyorsa ya da durum değiştiyse null. */
async function claim(
  tx: Db,
  id: string,
  statuses: readonly ("scheduled" | "locked" | "live")[],
): Promise<FixtureRow | null> {
  const held = await tx.execute<{ id: string }>(
    sql`select id from fixtures where id = ${id} and status in ${sql.raw(
      `(${statuses.map((s) => `'${s}'`).join(",")})`,
    )} for update skip locked`,
  );
  if (held.length === 0) return null;
  const [fixture] = await tx.select().from(fixtures).where(eq(fixtures.id, id));
  return fixture ?? null;
}

/**
 * Maçtan sonra oyuncuların durumu (GAME_DESIGN › Sakatlık ve kart cezaları), maçla aynı
 * transaction'da:
 * 1. Bu maçta kadro dışı kalan (girdide olmayan) sakat ve cezalı oyuncular bir maçını tamamlar.
 * 2. Maçtaki sakatlıklar, kırmızı kart cezaları ve sarı kart birikimi yazılır.
 */
async function recordAvailability(
  tx: Db,
  fixture: FixtureRow,
  input: MatchInput,
  result: {
    events: readonly { type: string; playerId: string | null }[];
    injuries: readonly { playerId: string; matches: number }[];
  },
): Promise<void> {
  const rules = await disciplineRules(tx);

  // 1. Kadro dışı kalanlar bir maç eksiltir (son çare olarak oynatılan oyuncu eksiltmez).
  const played = [...input.home.players, ...input.away.players].map((p) => p.id);
  await tx
    .update(players)
    .set({
      injuredMatches: sql`greatest(${players.injuredMatches} - 1, 0)`,
      suspendedMatches: sql`greatest(${players.suspendedMatches} - 1, 0)`,
    })
    .where(
      and(
        inArray(players.clubId, [fixture.homeClubId, fixture.awayClubId]),
        or(gt(players.injuredMatches, 0), gt(players.suspendedMatches, 0)),
        notInArray(players.id, played),
      ),
    );

  // 2. Bu maçın sonuçları.
  const aftermath = matchAftermath(
    result.events as Parameters<typeof matchAftermath>[0],
    result.injuries,
    rules,
  );
  // Sakatlık zamanla: maç saati + süre × gün (daha uzun bir sakatlık varsa o kalır).
  const injuryDays = await getSetting(tx, "injury.days");
  for (const [playerId, matchCount] of aftermath.injuries) {
    const [row] = await tx
      .select({ injuredUntil: players.injuredUntil })
      .from(players)
      .where(eq(players.id, playerId));
    if (!row) continue;
    await tx
      .update(players)
      .set({
        injuredUntil: injuryUntil(row.injuredUntil, fixture.scheduledAt, matchCount, injuryDays),
      })
      .where(eq(players.id, playerId));
  }
  for (const [playerId, ban] of aftermath.bans) {
    await tx
      .update(players)
      .set({ suspendedMatches: sql`${players.suspendedMatches} + ${ban}` })
      .where(eq(players.id, playerId));
  }
  if (aftermath.countedYellows.length > 0) {
    const booked = await tx
      .select({ id: players.id, yellowCards: players.yellowCards })
      .from(players)
      .where(inArray(players.id, aftermath.countedYellows));
    for (const p of booked) {
      const next = addYellow(p.yellowCards, rules);
      await tx
        .update(players)
        .set({
          yellowCards: next.yellowCards,
          suspendedMatches: sql`${players.suspendedMatches} + ${next.ban}`,
        })
        .where(eq(players.id, p.id));
    }
  }
}

/**
 * Oynayan oyuncuların maçı bıraktıkları andaki kondisyonu kaydedilir; sonraki maça giriş
 * kondisyonu bundan toparlanarak hesaplanır. İki kulübün oynamayan oyuncuları dinlenme bonusu alır
 * (`restedCondition`; GAME_DESIGN › Maça giriş kondisyonu › Dinlenme bonusu).
 */
async function recordCondition(
  tx: Db,
  fixture: Pick<FixtureRow, "homeClubId" | "awayClubId">,
  finalCondition: { home: Record<string, number>; away: Record<string, number> },
  at: Date,
): Promise<void> {
  const entries = [...Object.entries(finalCondition.home), ...Object.entries(finalCondition.away)];
  for (const [playerId, condition] of entries) {
    await tx.update(players).set({ condition, conditionAt: at }).where(eq(players.id, playerId));
  }
  const rules = await recoveryRules(tx);
  if (!rules.restBonus) return;
  const played = new Set(entries.map(([id]) => id));
  for (const clubId of [fixture.homeClubId, fixture.awayClubId]) {
    const coach = await clubRecoveryFactor(tx, clubId);
    const rows = await tx
      .select({
        id: players.id,
        condition: players.condition,
        conditionAt: players.conditionAt,
        age: players.age,
        attributes: players.attributes,
      })
      .from(players)
      .where(eq(players.clubId, clubId));
    for (const row of rows) {
      if (played.has(row.id)) continue;
      const rested = restedCondition(
        {
          condition: row.condition,
          conditionAt: row.conditionAt,
          age: row.age,
          stamina: row.attributes.physical.stamina,
        },
        at,
        rules,
        coach,
      );
      if (rested === null) continue;
      await tx
        .update(players)
        .set({ condition: rested, conditionAt: at })
        .where(eq(players.id, row.id));
    }
  }
}

/**
 * Maçı kesinleştirir: oyunculara etkisi (kadro dışı sayaçları, sakatlık, kart, kondisyon) işlenir
 * ve durum `played` olur. Bundan sonra skor, olaylar, seed ve girdi API'de görünür (reveal).
 * Sonuç herkese açıldığı için büyük anlar ve maçın parası (bilet, prim, haftalık maaş) da burada
 * işlenir: haber ve bütçe hareketi yayın bitmeden düşmez.
 */
async function finalizeFixture(
  tx: Db,
  fixture: FixtureRow,
  input: MatchInput,
  match: FinishedMatch,
  aftermath: MatchAftermathData,
  at: Date,
): Promise<void> {
  if (isExhibition(fixture.competition)) {
    // Dostluk maçı (GAME_DESIGN › Dostluk maçı): sonuç açılır, başka hiçbir şey işlenmez.
    await tx.update(fixtures).set({ status: "played" }).where(eq(fixtures.id, fixture.id));
    await tx.update(matches).set({ finishedAt: at }).where(eq(matches.fixtureId, fixture.id));
    // Salı Turnuvası: yalnızca turnuva ilerler (sonraki tur; finalde jeton ödülü ve haber).
    if (fixture.competition === "tournament") await recordTournamentResult(tx, fixture, at);
    return;
  }
  // Şike tespiti (GAME_DESIGN › Şike tespiti): oyuncuların maç sonrası durumu yazılmadan önce.
  await scoreMatchFixing(tx, fixture, input, at);
  await recordAvailability(tx, fixture, input, {
    events: match.events,
    injuries: aftermath.injuries,
  });
  await recordCondition(tx, fixture, aftermath.finalCondition, at);
  await tx.update(fixtures).set({ status: "played" }).where(eq(fixtures.id, fixture.id));
  await tx.update(matches).set({ finishedAt: at }).where(eq(matches.fixtureId, fixture.id));
  await queueMatchReports(tx, fixture);
  await recordBigMoments(tx, fixture, input, match, at);
  await recordTension(tx, fixture, match, at);
  if (fixture.competition === "league") {
    await recordMatchFinance(tx, fixture, match.score, at);
    // PAF maçı A takım maçıyla aynı gün oynanır (basit hesap; sonucu da birlikte açılır).
    await playYouthMatch(tx, fixture, input, at);
  } else if (fixture.competition === "cup") {
    // Kupa: kazanan, ödül; tur bittiyse sonraki turun kurası (GAME_DESIGN › Lig kupası).
    await recordCupResult(tx, fixture, at);
  }
  // Kredi taksiti, vade ve puan cezası (GAME_DESIGN › Kredi; resmî maçlar sayılır).
  await settleLoansAfterFixture(tx, fixture, at);
  // "Süre istiyor" etiketleri (GAME_DESIGN › Süre isteyen oyuncu; lig maçında verilir ve kalkar).
  await updatePlayingTime(tx, fixture, at);
  // Oyuncu morali (GAME_DESIGN › Oyuncu morali): sonuç, ilk 11, süre isteme, maç puanı, sözleşme.
  await updateMorale(tx, fixture);
}

/**
 * Yayını biten canlı maçı kesinleştirir. Ortak saat (başlangıç + hız değişiklikleri + gol
 * duraklamaları, shared `liveEndMs`; varsa penaltı atışları) maçın sonuna vardıysa `played` yapar ve skoru döner;
 * yayın sürüyorsa `"not_due"`, maç canlı değilse ya da başka bir işçi tutuyorsa `null`.
 * Hem maç günü işi hem canlı oda çağırır; iki kez çağrılması zararsızdır.
 */
export async function finishLiveFixture(
  db: Db,
  fixtureId: string,
  now: Date,
): Promise<string | "not_due" | null> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const fixture = await claim(tx, fixtureId, ["live"]);
    if (!fixture) return null;
    // Aynı kulübün daha önce başlayan canlı maçı önce kesinleşir: oyunculara etkiler maç sırasıyla
    // işlenir (`withPendingAftermath` ile aynı sıra).
    if (await hasEarlierFixture(tx, fixture, ["live"])) return "not_due";
    const [match] = await tx.select().from(matches).where(eq(matches.fixtureId, fixtureId));
    const [locked] = await tx
      .select()
      .from(matchInputs)
      .where(eq(matchInputs.fixtureId, fixtureId));
    if (!match || !match.aftermath || !locked) {
      throw new Error(`Canlı maçın kaydı eksik: ${fixtureId}`);
    }
    const events = await tx
      .select({
        t: matchEvents.t,
        minute: matchEvents.minute,
        type: matchEvents.type,
        side: matchEvents.side,
        playerId: matchEvents.playerId,
      })
      .from(matchEvents)
      .where(eq(matchEvents.fixtureId, fixtureId))
      .orderBy(asc(matchEvents.seq));
    const startedAt = match.liveStartedAt ?? fixture.scheduledAt;
    // Penaltı atışları da yayınlanır: son atış gösterilmeden sonuç kesinleşmez.
    const endMs = liveEndMs(
      { speedChanges: match.liveSpeedChanges, endMatchSeconds: events.at(-1)?.t ?? 0 },
      events.filter((e) => e.type === "goal").map((e) => e.t),
    );
    const kicksMs = shootoutDurationMs(
      match.shootout?.length ?? 0,
      liveSpeedAt(match.liveSpeedChanges, endMs),
    );
    if (now.getTime() - startedAt.getTime() < endMs + kicksMs) return "not_due";
    await finalizeFixture(
      tx,
      fixture,
      locked.input,
      {
        score: { home: match.homeScore, away: match.awayScore },
        events: events as FinishedMatch["events"],
        ratings: match.ratings,
        playerOfTheMatchId: match.playerOfTheMatchId,
      },
      match.aftermath,
      now,
    );
    return `${match.homeScore}-${match.awayScore}`;
  });
}

/** Maçlar saatinden bu kadar önce simüle edilir: oda hazır olur, yayın tam saatinde başlar. */
const BROADCAST_LEAD_MS = 75_000;

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Maç günü işi (her dakika çalışır):
 * 1. **Kilit:** maç saatine `league.tacticLockMinutes` kalan maçların girdisi dondurulur
 *    (`lockFixture`), durum `locked` olur.
 * 2. **Oynatma:** saati gelen maçlar dondurulan girdiyle motorda oynatılır; sonuç ve olaylar
 *    kaydedilir. Yayınsız kipte durum hemen `played` olur (seed ve girdi artık açıklanabilir);
 *    yayında `live` olur ve sonuç gizli kalır.
 * 3. **Yayın sonu:** ortak saati maçın sonuna varan canlı maçlar kesinleşir (`played`).
 * 4. **Günlük gelişim:** saati geldiyse bugünün antrenmanı (oyuncu gelişimi) işlenir (günde bir kez).
 * 5. **Sezon sonu:** sezonun bütün maçları bitince emeklilik ve yaşlanma işlenir (bir kez).
 * 6. **Transfer dönemleri:** takvimdeki saati gelen dönem açılır, havuzu üretilir; süresi dolan
 *    oyuncular kesinleşir (kazanan oyuncuyu alır ve öder), biten dönem kapanır.
 *
 * Her maç kendi transaction'ında işlenir; `FOR UPDATE SKIP LOCKED` ile aynı maç iki kez işlenmez.
 * Bir maçtaki hata diğerlerini durdurmaz: maç `failed` listesine girer ve sonraki çalışmada
 * yeniden denenir. Sunucu kapalı kaldıysa geciken maçlar ilk çalışmada kilitlenip oynatılır.
 */
export async function runMatchday(db: Db, options: MatchdayOptions = {}): Promise<MatchdaySummary> {
  const now = options.now ?? new Date();
  const summary: MatchdaySummary = {
    locked: [],
    started: [],
    played: [],
    developed: [],
    seasonEnded: null,
    awards: { opened: [], revealed: [] },
    playoffScheduled: null,
    auctionsOpened: [],
    auctionsClosed: [],
    auctionPoolsToppedUp: [],
    constructionsCompleted: 0,
    botCoachesHired: 0,
    botAnalystsHired: 0,
    sponsorsAssigned: 0,
    youthWeekly: 0,
    tournaments: { opened: null, drawn: [], cancelled: [] },
    voiceRoomsClosed: [],
    skipped: 0,
    failed: [],
  };
  const broadcast = options.broadcast === true && options.upToRound === undefined;
  const lockMinutes = await getSetting(db, "league.tacticLockMinutes");
  const due = (cutoff: Date) =>
    options.upToRound !== undefined
      ? and(lte(fixtures.round, options.upToRound), official())
      : lte(fixtures.scheduledAt, cutoff);

  // --- 1. Kilit ---
  const toLock = await db
    .select({ id: fixtures.id })
    .from(fixtures)
    .where(
      and(eq(fixtures.status, "scheduled"), due(new Date(now.getTime() + lockMinutes * 60_000))),
    )
    .orderBy(asc(fixtures.scheduledAt), asc(fixtures.round));
  for (const { id } of toLock) {
    try {
      const locked = await db.transaction(async (transaction) => {
        const tx = transaction as unknown as Db;
        const fixture = await claim(tx, id, ["scheduled"]);
        if (!fixture) return false;
        // Kulübün önceki maçı henüz oynatılmadıysa girdi dondurulmaz: o maçtaki sakatlık, kart ve
        // yorgunluk bilinmeden kadro kurulmaz. Maç sırası gelince (en geç oynatma adımında) kilitlenir.
        if (await hasEarlierFixture(tx, fixture, ["scheduled", "locked"])) return "deferred";
        await lockFixture(tx, fixture);
        return true;
      });
      if (locked === true) summary.locked.push(id);
      else if (!locked) summary.skipped++;
    } catch (err) {
      summary.failed.push({ fixtureId: id, step: "lock", error: message(err) });
    }
  }

  // --- 2. Oynatma ---
  const toPlay = await db
    .select({ id: fixtures.id })
    .from(fixtures)
    .where(
      and(
        inArray(fixtures.status, ["scheduled", "locked"]),
        // Yayında maç biraz önce simüle edilir; oda saatinde açılır (`waiting` → `live`).
        due(broadcast ? new Date(now.getTime() + BROADCAST_LEAD_MS) : now),
      ),
    )
    .orderBy(asc(fixtures.scheduledAt), asc(fixtures.round));
  for (const { id } of toPlay) {
    // Kilidi az önce hata veren maç aynı çalışmada yeniden denenmez (tek hata kaydı).
    if (summary.failed.some((f) => f.fixtureId === id)) continue;
    try {
      const played = await db.transaction(async (transaction) => {
        const tx = transaction as unknown as Db;
        const fixture = await claim(tx, id, ["scheduled", "locked"]);
        if (!fixture) return null;
        if (!verifySeed(fixture.seed, fixture.seedHash)) {
          throw new Error(`Seed hash uyuşmuyor: ${id}`);
        }

        // Kilitlenmemişse (kilit adımı hata verdiyse) şimdi kilitlenir.
        let input: MatchInput;
        let inputHash = fixture.inputHash;
        if (fixture.status === "scheduled") {
          input = await lockFixture(tx, fixture);
          inputHash = hashMatchInput(fixture.seed, input);
        } else {
          const [row] = await tx.select().from(matchInputs).where(eq(matchInputs.fixtureId, id));
          if (!row) throw new Error(`Kilitli maçın girdisi yok: ${id}`);
          input = row.input;
        }
        // Taahhüt: oynatılan girdi, kilit anında özeti yayımlanan girdiyle aynı olmalı.
        if (hashMatchInput(fixture.seed, input) !== inputHash) {
          throw new Error(`Girdi özeti uyuşmuyor: ${id}`);
        }

        const result = simulateMatch(input.home, input.away, fixture.seed, input.config);
        const aftermath: MatchAftermathData = {
          injuries: result.injuries.map((i) => ({ playerId: i.playerId, matches: i.matches })),
          finalCondition: result.finalCondition,
        };

        await tx.insert(matches).values({
          fixtureId: id,
          homeScore: result.score.home,
          awayScore: result.score.away,
          stats: result.stats,
          lineups: result.lineups,
          engineInput: { ...input, seed: fixture.seed },
          positions: result.frames,
          condition: result.condition,
          engineVersion: result.meta.engineVersion,
          ratings: result.ratings,
          playerOfTheMatchId: result.playerOfTheMatchId,
          // Kupa: uzatma ve penaltı atışları (lig maçında hiç oynanmaz).
          extraTime: result.extraTime,
          penaltiesHome: result.penalties?.home ?? null,
          penaltiesAway: result.penalties?.away ?? null,
          shootout: result.shootout.length > 0 ? result.shootout : null,
          // Maçı yöneten menajerler (kulüp sonradan el değiştirse de kayıt menajerle kalır).
          ...(await fixtureManagers(tx, fixture)),
          ...(broadcast
            ? {
                // Geç kalan iş (sunucu kapalıydı) maçı şimdi başlatır; kimse ortasından izlemez.
                liveStartedAt: new Date(Math.max(fixture.scheduledAt.getTime(), now.getTime())),
                // Adminin maç günü hızı 1x dışındaysa (ya da Salı Turnuvası'nın sabit hızıyla) saat
                // baştan o hızla işler.
                liveSpeedChanges: await initialSpeedChanges(tx, fixture),
                aftermath,
              }
            : {}),
        });
        for (let i = 0; i < result.events.length; i += EVENT_BATCH) {
          await tx.insert(matchEvents).values(
            result.events.slice(i, i + EVENT_BATCH).map((e) => ({
              fixtureId: id,
              seq: e.seq,
              t: e.t,
              minute: e.minute,
              added: e.added ?? null,
              type: e.type,
              side: e.side,
              playerId: e.playerId,
              targetPlayerId: e.targetPlayerId,
              zone: e.zone,
              xg: e.xg,
              difficulty: e.difficulty ?? null,
              shotKind: e.shotKind ?? null,
              woodwork: e.woodwork ?? null,
              snapshot: e.snapshot,
            })),
          );
        }
        if (broadcast) {
          // Sonuç kayıtlı ama gizli: yayın bitene kadar yalnızca canlı akıştan, ortak saatle açılır.
          await tx.update(fixtures).set({ status: "live" }).where(eq(fixtures.id, id));
          return "live" as const;
        }
        await finalizeFixture(tx, fixture, input, result, aftermath, now);
        return `${result.score.home}-${result.score.away}`;
      });
      if (played === "live") summary.started.push(id);
      else if (played) summary.played.push({ fixtureId: id, score: played });
      else summary.skipped++;
    } catch (err) {
      summary.failed.push({ fixtureId: id, step: "play", error: message(err) });
    }
  }

  // --- 3. Yayını biten maçlar ---
  // Canlı oda izleyici varken maçı bittiği an kesinleştirir; izleyen yoksa ya da sunucu yeniden
  // başladıysa bu adım tamamlar.
  if (options.upToRound === undefined) {
    const live = await db
      .select({ id: fixtures.id })
      .from(fixtures)
      .where(eq(fixtures.status, "live"))
      .orderBy(asc(fixtures.scheduledAt));
    for (const { id } of live) {
      try {
        const score = await finishLiveFixture(db, id, now);
        if (score && score !== "not_due") summary.played.push({ fixtureId: id, score });
      } catch (err) {
        summary.failed.push({ fixtureId: id, step: "finish", error: message(err) });
      }
    }
  }
  // --- 4. Günlük gelişim ---
  // Saati gelince günün gelişimi bir kez hesaplanır (GAME_DESIGN › Günlük gelişim).
  try {
    summary.developed = await runDueDevelopment(db, now);
    for (const day of summary.developed) await queueTrainingReports(db, day);
  } catch (err) {
    summary.failed.push({ fixtureId: "", step: "develop", error: message(err) });
  }

  // --- 4b. Haftanın golü: oylaması kapanan hafta dondurulur, kazanan haberi yazılır ---
  try {
    await closeDueGoalOfWeeks(db, now);
  } catch (err) {
    summary.failed.push({ fixtureId: "", step: "goalOfWeek", error: message(err) });
  }
  try {
    await runDueTeamsOfWeek(db, now);
  } catch (err) {
    summary.failed.push({ fixtureId: "", step: "teamOfWeek", error: message(err) });
  }
  try {
    await runDueManagerOfMonth(db, now);
  } catch (err) {
    summary.failed.push({ fixtureId: "", step: "managerOfMonth", error: message(err) });
  }
  try {
    await runLeagueRecords(db, now);
  } catch (err) {
    summary.failed.push({ fixtureId: "", step: "leagueRecords", error: message(err) });
  }

  // --- 4c. İddia: biten maçların jeton ödülleri ve kuponların sonuçlanması ---
  try {
    await settleBetting(db, now);
  } catch (err) {
    summary.failed.push({ fixtureId: "", step: "betting", error: message(err) });
  }
  // Otomatik denetim: ligin nabzı; beklenmedik büyük sıçramada adminlere mesaj.
  try {
    await runDuePulse(db, now);
  } catch (err) {
    summary.failed.push({ fixtureId: "", step: "pulse", error: message(err) });
  }
  // Şike taraması: sıradaki karşı-olgu simülasyonu (dakikada bir maç).
  try {
    await runDueMatchFixingSimulation(db, now);
  } catch (err) {
    summary.failed.push({ fixtureId: "", step: "matchFixingSimulation", error: message(err) });
  }
  // Bahisli dostluk maçı (GAME_DESIGN › Bahisli dostluk maçı): biten, iptal ya da süresi dolan.
  try {
    await settleFriendlyWagers(db, now);
  } catch (err) {
    summary.failed.push({ fixtureId: "", step: "friendlyWagers", error: message(err) });
  }

  // --- 4d. Sponsor: sezonun ilk lig maçı başlayınca seçmeyen kulübe ve botlara sabit teklif ---
  // (GAME_DESIGN › Stadyum ve ekonomi › Sponsor). Sezon sonundan önce: primler seçime bakar.
  try {
    summary.sponsorsAssigned = await assignDueSponsors(db, now);
  } catch (err) {
    summary.failed.push({ fixtureId: "", step: "sponsor", error: message(err) });
  }

  // --- 4e. Salı Turnuvası: kaydı dolan turnuvanın kurası çekilir, sıradaki turnuva açılır ---
  // (GAME_DESIGN › Salı Turnuvası). Turlar maç kesinleşince ilerler (`finalizeFixture`).
  try {
    summary.tournaments = await runDueTournaments(db, now);
  } catch (err) {
    summary.failed.push({ fixtureId: "", step: "tournament", error: message(err) });
  }

  // --- Play-off (iki lig): lig maçları bitince Süper Lig – 1. Lig play-off maçı kurulur. Sezon
  // sonundan önce: sezon, play-off oynanmadan kapanmaz.
  try {
    summary.playoffScheduled = await scheduleDuePlayoff(db, now);
  } catch (err) {
    summary.failed.push({ fixtureId: "", step: "playoff", error: message(err) });
  }

  // --- Sezon ödülleri: ligin son maçı bitince oylama açılır, süresi dolunca açıklanır. Sezon
  // sonundan önce: adaylar sezonun yaşlarıyla ve kulüpleriyle seçilir.
  try {
    summary.awards = await runDueAwards(db, now);
  } catch (err) {
    summary.failed.push({ fixtureId: "", step: "awards", error: message(err) });
  }

  // --- 5. Sezon sonu ---
  // Sezonun son maçı da bittiyse sezon kapanır: emeklilik, yaşlanma, yaş (GAME_DESIGN › Sezon döngüsü).
  try {
    summary.seasonEnded = await runDueSeasonEnd(db, now);
  } catch (err) {
    summary.failed.push({ fixtureId: "", step: "seasonEnd", error: message(err) });
  }

  // --- 6. Tesis inşaatları: süresi dolan inşaat biter, tesis bir üst seviyeye çıkar ---
  try {
    summary.constructionsCompleted = await completeConstructions(db, now);
  } catch (err) {
    summary.failed.push({ fixtureId: "", step: "facilities", error: message(err) });
  }

  // --- 6b. Bot kulüplerin antrenörü: antrenörsüz bot kendi gücünde birini tutar ---
  // (GAME_DESIGN › Antrenör › Doğrudan anlaşma: "Bot kulüpler antrenörünü kendiliğinden tutar".)
  try {
    summary.botCoachesHired = await ensureBotCoaches(db);
  } catch (err) {
    summary.failed.push({ fixtureId: "", step: "botCoaches", error: message(err) });
  }
  // Bot kulüplerin analisti (GAME_DESIGN › Analist › Kiralama: "Bot kulüpler analistini kendiliğinden tutar").
  try {
    summary.botAnalystsHired = await ensureBotAnalysts(db);
  } catch (err) {
    summary.failed.push({ fixtureId: "", step: "botAnalysts", error: message(err) });
  }

  // --- 6c. PAF'ın haftalık gençleri: eksik kadro dolar, avcı yeni gençler önerir ---
  // (GAME_DESIGN › PAF takım ve altyapı › Haftalık geliş). Transfer dönemlerinden önce: yaz dönemi
  // kapanınca gelen sezonluk gençler bu haftanın dolgularının yerine geçebilsin.
  try {
    summary.youthWeekly = await runYouthWeek(db, now);
  } catch (err) {
    summary.failed.push({ fixtureId: "", step: "youthWeek", error: message(err) });
  }

  // --- 7. Transfer dönemleri ---
  // Takvimdeki saati gelen dönem açılır: havuz üretilir; süresi dolan oyuncular kesinleşir ve biten
  // dönem kapanır (GAME_DESIGN › Transfer: açık artırma). Açık dönemin açılmamış dalgaları mevki
  // sayısına tamamlanır (GAME_DESIGN › Dalgalı havuz).
  try {
    summary.auctionsOpened = await runDueAuctions(db, now);
    summary.auctionPoolsToppedUp = await topUpOpenPools(db, now);
    summary.auctionsClosed = await settleAuctions(db, now);
  } catch (err) {
    summary.failed.push({ fixtureId: "", step: "auction", error: message(err) });
  }

  // --- 8. Ses odaları ---
  // Kapanmış maç odası ses sunucusunda da silinir: içeride kalanların bağlantısı kesilir. En sonda:
  // ses sunucusu yavaşlarsa maçları bekletmesin.
  if (options.voice) {
    try {
      summary.voiceRoomsClosed = await closeEndedMatchRooms(db, options.voice, now);
    } catch (err) {
      summary.failed.push({ fixtureId: "", step: "voice", error: message(err) });
    }
  }

  return summary;
}
