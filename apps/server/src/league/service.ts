import { randomBytes } from "node:crypto";
import {
  squadOfStrength,
  startingElevenStrength,
  type GeneratedPlayer,
  type GeneratorConfig,
} from "@kagz/engine";
import {
  divisionMapProblem,
  generateDoubleRoundRobin,
  type Division,
  type DivisionMap,
  type KitPattern,
  type User,
} from "@kagz/shared";
import { and, eq, gt, inArray, max, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { activeClub, inActiveClub } from "../db/active-clubs";
import {
  auctions,
  budgetTransactions,
  clubs,
  facilities,
  fixtures,
  players,
  seasonDivisions,
  seasons,
} from "../db/schema";
import { leagueSize, pickBotIdentities, type BotClubIdentity } from "../domain/bot-clubs";
import { generateMatchSeed, hashSeed } from "../domain/commit-reveal";
import { drawOrder, drawSeed, genesisDigest, seasonDigest } from "../domain/fixture-draw";
import { matchdayDates } from "../domain/matchdays";
import { squadRows } from "../domain/players";
import { HttpError } from "../http/errors";
import { getSetting } from "../settings/service";
import { ensureContracts, scheduleAuctions } from "./auction";
import { scheduleCup } from "./cup";
import { carryOverTension } from "./derby";
import { ensureOpeningBudgets, payLeagueShare } from "./finance";
import { ensureSquads, seasonEndInTx } from "./season-end";
import { seedYouthSquads, youthIntake } from "./youth";
import { leagueOnly, official, realSeason } from "./competition";
import { unfinished } from "./fixture-status";
import { reusableFrom, reuseSeasonNumber } from "./season-reuse";
import { endInterim } from "./interim";
import { createSponsorOffers } from "./sponsor";

/** İçinde bulunulan sezon: fikstürdeki en büyük sezon (fikstür yoksa 1). */
export async function currentSeason(db: Db): Promise<number> {
  const [row] = await db
    .select({ season: max(fixtures.season) })
    .from(fixtures)
    .where(realSeason());
  return row?.season ?? 1;
}

/**
 * Kulübün lige katılacağı sezon; kulüp zaten ligde oynuyorsa (ya da henüz hiç sezon yoksa)
 * `undefined`. Sezon sürerken oluşturulan kulüp fikstürü bozmamak için sonraki sezon katılır:
 * `startSeason` o an var olan bütün kulüpleri alır.
 */
export async function joinsSeasonOf(db: Db): Promise<(clubId: string) => number | undefined> {
  const [row] = await db
    .select({ season: max(fixtures.season) })
    .from(fixtures)
    .where(realSeason());
  if (row?.season == null) return () => undefined;
  const playing = new Set(await seasonClubIds(db, row.season));
  const next = row.season + 1;
  return (clubId) => (playing.has(clubId) ? undefined : next);
}

/** Sezonun kulüpleri: o sezonun lig fikstüründe yer alanlar (fikstür yoksa boş). */
export async function seasonClubIds(db: Db, season: number): Promise<string[]> {
  const rows = await db
    .select({ home: fixtures.homeClubId, away: fixtures.awayClubId })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), leagueOnly()));
  return [...new Set(rows.flatMap((r) => [r.home, r.away]))];
}

/**
 * Kulüplerin sezonun kura sırasına göre dizilişi (puan tablosunda son eşitlik ölçütü). Kura
 * tohumu olmayan eski sezonlarda (seasons satırı yok) sezon numarasından türetilen sabit bir
 * tohum kullanılır: sıra yine deterministik ve kulüp adından/id sırasından bağımsızdır.
 */
export async function seasonLotOrder(
  db: Db,
  season: number,
  clubIds: readonly string[],
): Promise<string[]> {
  const [row] = await db
    .select({ drawSeed: seasons.drawSeed })
    .from(seasons)
    .where(eq(seasons.season, season));
  return drawOrder(clubIds, row?.drawSeed ?? `legacy:${season}`);
}

/** Kulüplerin A takım ilk 11 gücü (otomatik dizilimle; motorun denge ölçüsü). */
export async function clubStrengths(db: Db): Promise<Map<string, number>> {
  const rows = await db
    .select({
      clubId: players.clubId,
      position: players.position,
      currentAbility: players.currentAbility,
    })
    .from(players)
    .where(and(eq(players.squad, "first"), inActiveClub(db)));
  const squads = new Map<
    string,
    { position: (typeof rows)[number]["position"]; currentAbility: number }[]
  >();
  for (const r of rows) {
    if (!r.clubId) continue;
    const list = squads.get(r.clubId) ?? [];
    list.push({ position: r.position, currentAbility: r.currentAbility });
    squads.set(r.clubId, list);
  }
  const out = new Map<string, number>();
  for (const [clubId, squad] of squads) {
    if (squad.length >= 11) out.set(clubId, startingElevenStrength(squad));
  }
  return out;
}

const mean = (values: readonly number[]) => values.reduce((s, v) => s + v, 0) / values.length;

/**
 * A takım üretim kuralları (GAME_DESIGN › Başlangıç A takımı, Bot takımlar; `settings` ›
 * `generator.*`).
 */
export interface SquadRules {
  generator: Pick<GeneratorConfig, "potentialMean" | "potentialSd">;
  /** Başlangıç A takımında 20 oyuncunun MY ortalaması. */
  average: number;
  /** MY tabanı. */
  minAbility: number;
  /** İlk 11 hedefi tabana bundan yakın olan (zayıf) botta taban `hedef − floorGap`'e kayar. */
  floorGap: number;
}

export async function squadRules(db: Db): Promise<SquadRules> {
  return {
    generator: {
      potentialMean: await getSetting(db, "generator.potentialMean"),
      potentialSd: await getSetting(db, "generator.potentialSd"),
    },
    average: await getSetting(db, "generator.squadAverage"),
    minAbility: await getSetting(db, "generator.squadMinAbility"),
    floorGap: await getSetting(db, "generator.squadFloorGap"),
  };
}

/**
 * İlk 11 gücü `target` olan A takım. Bot takımda (`"potential"`) PO ortalaması aranır; sonradan
 * kurulan kulüpte (`"maturity"`) PO ortalaması ayardaki değerde kalır, başlangıç A takımı gibi
 * oyuncular potansiyellerine yaklaştırılır. MY tabanı uygulanır; "çok zayıf" botta taban güce göre
 * aşağı kayar.
 */
export function squadForStrength(
  target: number,
  rules: SquadRules,
  tune: "potential" | "maturity" = "potential",
): GeneratedPlayer[] {
  return squadOfStrength(randomBytes(16).toString("hex"), target, rules.generator, {
    tune,
    minAbility: Math.min(rules.minAbility, target - rules.floorGap),
  });
}

/** Başlangıç A takımı (lig yokken kurulan kulüp): kadro MY ortalaması ve tabanı ayardan. */
export function startingSquad(rules: SquadRules): GeneratedPlayer[] {
  return squadOfStrength(randomBytes(16).toString("hex"), rules.average, rules.generator, {
    measure: "squad",
    tune: "maturity",
    minAbility: rules.minAbility,
  });
}

/**
 * Bot kulüp: kulüp satırı, verilen kadro (gizli değerleriyle; bkz. `squadForStrength`,
 * `startingSquad`) ve başlangıç tesisleri. Sezon başındaki dolgu botları, adminin oluşturduğu botlar
 * ve menajerin kurduğu kulüp aynı yolu izler.
 */
export async function insertBotClub(
  tx: Db,
  identity: BotClubIdentity & {
    stadiumName: string;
    /** Menajerin kurduğu kulüpte sahibi ve forma tipi; bot kulüpte yok. */
    ownerUserId?: string;
    kitPattern?: KitPattern;
  },
  squad: readonly GeneratedPlayer[],
): Promise<{ id: string; startingElevenAbility: number; playerCount: number }> {
  const [club] = await tx
    .insert(clubs)
    .values({
      ...identity,
      ownerUserId: identity.ownerUserId ?? null,
      isBot: identity.ownerUserId === undefined,
      kitPattern: identity.kitPattern ?? null,
    })
    .returning({ id: clubs.id });
  await tx.insert(players).values(squadRows(club!.id, [...squad]));
  await tx.insert(facilities).values([
    { clubId: club!.id, type: "stadium" as const, level: 1 },
    { clubId: club!.id, type: "academy" as const, level: 1 },
  ]);
  return {
    id: club!.id,
    startingElevenAbility: startingElevenStrength(squad),
    playerCount: squad.length,
  };
}

export interface StartSeasonResult {
  season: number;
  fixtureCount: number;
  /** Eksik yerleri doldurmak için oluşturulan bot takımların adları. */
  botsCreated: string[];
  drawSeed: string;
}

/** Aynı anda iki sezon başlatılmasın (transaction boyunca tutulan danışma kilidi). */
export const SEASON_LOCK = 7_210_001;

interface DrawPlan {
  seed: string;
  previousDigest: string;
  pairings: { round: number; home: string; away: string; division: Division | null }[];
  rounds: number;
  dates: Date[];
}

/**
 * Sezonun kurası (yazmadan): doğrulanabilir tohum, çift devreli eşleşmeler (iki ligde her lig kendi
 * kulüpleriyle; haftalar aynı maç günlerine düşer) ve maç günleri. `divisionOf` yoksa tek lig.
 */
export async function planDraw(
  tx: Db,
  season: number,
  clubIds: readonly string[],
  divisionOf: ((clubId: string) => Division | null) | null,
  startsOn: string,
  /** 1. sezonun kura tuzu (`seasons.drawSalt`); sonraki sezonlarda kullanılmaz. */
  salt: string | null = null,
): Promise<DrawPlan> {
  const previousDigest =
    season <= 1
      ? genesisDigest(salt)
      : seasonDigest(
          (
            await tx
              .select({ seed: fixtures.seed })
              .from(fixtures)
              .where(and(eq(fixtures.season, season - 1), official()))
          ).map((f) => f.seed),
        );
  const seed = drawSeed(season, clubIds, previousDigest);
  const groups: (Division | null)[] = divisionOf ? ["super", "first"] : [null];
  const pairings = groups.flatMap((division) =>
    generateDoubleRoundRobin(
      drawOrder(
        clubIds.filter((id) => (divisionOf ? divisionOf(id) : null) === division),
        seed,
      ),
    ).map((p) => ({ ...p, division })),
  );
  const rounds = pairings.reduce((m, p) => Math.max(m, p.round), 0);
  // Devre arası: ikinci yarı, ilk yarının son maçından en az `league.midSeasonBreakDays` gün sonra
  // başlar (kış transfer dönemi bu boşluktadır).
  const dates = matchdayDates(
    startsOn,
    await getSetting(tx, "league.matchdayCron"),
    await getSetting(tx, "league.timezone"),
    rounds,
    { afterRound: rounds / 2, days: await getSetting(tx, "league.midSeasonBreakDays") },
  );
  return { seed, previousDigest, pairings, rounds, dates };
}

/** Kuradaki lig maçlarını yazar; her maça commit-reveal tohumu üretilir. */
export async function insertLeagueFixtures(
  tx: Db,
  season: number,
  pairings: DrawPlan["pairings"],
  dates: readonly Date[],
): Promise<void> {
  if (pairings.length === 0) return;
  await tx.insert(fixtures).values(
    pairings.map((p) => {
      const matchSeed = generateMatchSeed();
      return {
        season,
        round: p.round,
        division: p.division,
        homeClubId: p.home,
        awayClubId: p.away,
        scheduledAt: dates[p.round - 1]!,
        seed: matchSeed,
        seedHash: hashSeed(matchSeed),
      };
    }),
  );
}

/** Bu sezonun lig ortak gelirini almış kulüpler. */
async function leagueSharePaid(tx: Db, season: number): Promise<Set<string>> {
  const rows = await tx
    .select({ clubId: budgetTransactions.clubId })
    .from(budgetTransactions)
    .where(
      and(
        eq(budgetTransactions.kind, "leagueShare"),
        eq(budgetTransactions.reference, `season:${season}`),
      ),
    );
  return new Set(rows.map((r) => r.clubId));
}

/**
 * Yeni sezonu başlatır (GAME_DESIGN › Lig ve sezon yapısı):
 * 1. Önceki sezon bitmiş olmalı (bütün maçlar oynanmış); değilse 409 `season_in_progress`.
 * 2. `bots` verilirse tam o kadar bot eklenir. Verilmezse kulüp sayısı `league.teams`'in
 *    altındaysa ya da tekse eksikler bot takımla tamamlanır; botların
 *    ilk 11 gücü kullanıcı takımlarının ortalaması + `league.fillBotOffset` (varsayılan −5 MY).
 * 3. Doğrulanabilir kura (domain/fixture-draw.ts) ile çift devreli fikstür kurulur; her hafta
 *    `league.matchdayCron`'un bir sonraki maç gününe düşer; her maça commit-reveal seed'i üretilir.
 * 4. İşlem `audit_log`'a yazılır (kura tohumu dahil; maç seed'leri ASLA yazılmaz).
 *
 * @param startsOn İlk maç gününün aranacağı gün, YYYY-MM-DD (lig saat diliminde; o gün dahil).
 */
export async function startSeason(
  db: Db,
  opts: {
    startsOn: string;
    actor: Pick<User, "id" | "email"> | null;
    /**
     * İki lig (GAME_DESIGN › Lig yapısı): her kulüp bir lige. Verilirse eksik yerler botla
     * doldurulmaz (dağılımı admin seçer); geçersizse 400 `invalid_divisions`.
     */
    divisions?: DivisionMap;
    /**
     * Sezon numarası (GAME_DESIGN › Yeni sezonun numarası). Verilmezse bir sonraki. Daha küçükse
     * iptal edilen son sezonların numarası yeniden kullanılır (`league/season-reuse.ts`); o
     * numaradan sonuncuya kadar her sezon iptal edilmiş olmalı, aksi 409 `season_not_reusable`.
     */
    season?: number;
    /**
     * Eklenecek bot sayısı (GAME_DESIGN › Eksikleri dolduran botlar). Verilirse tam bu kadar bot
     * kurulur (toplam `league.maxClubs`ı aşarsa 409 `league_full`); verilmezse eksikler
     * `league.teams`e kadar botla dolar.
     */
    bots?: number;
  },
): Promise<StartSeasonResult> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx.execute(sql`select pg_advisory_xact_lock(${SEASON_LOCK})`);

    const [last] = await tx
      .select({ season: max(fixtures.season) })
      .from(fixtures)
      .where(realSeason());
    const previous = last?.season ?? null;
    const next = (previous ?? 0) + 1;
    const season = opts.season ?? next;
    if (season > next) {
      throw new HttpError(400, "invalid_season", `Yeni sezon en fazla ${next}. sezon olabilir`);
    }
    const reuse = season < next;
    if (reuse) {
      const from = await reusableFrom(tx);
      if (from === null || season < from) {
        throw new HttpError(
          409,
          "season_not_reusable",
          from === null
            ? "Son sezon iptal edilmedi; numarası yeniden kullanılamaz"
            : `En küçük ${from}. sezon seçilebilir`,
        );
      }
    } else if (previous !== null) {
      const [open] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(fixtures)
        .where(and(eq(fixtures.season, previous), unfinished(), official()));
      if ((open?.n ?? 0) > 0) {
        throw new HttpError(409, "season_in_progress", "Sezon bitmeden yeni sezon başlatılamaz");
      }
    }
    // Numara yeniden kullanılıyorsa geri dönülen sezonlar silinir ve son sezon kapanmaz (yaşlanma,
    // emeklilik, sözleşme bitişi çalışmaz). Yoksa önceki sezon kapanmamışsa (maç günü işi henüz
    // çalışmadıysa ya da sezon iptal edildiyse) önce o kapanır: emeklilik, yaşlanma ve yaş yeni
    // sezondan önce işlenmiş olmalı.
    const reused = reuse ? await reuseSeasonNumber(tx, season, previous!, new Date()) : null;
    if (!reuse && previous !== null) await seasonEndInTx(tx, previous, new Date());
    // Derbi gerginliğinin yarısı yeni sezona devreder (GAME_DESIGN › Derbiler).
    if (season > 1) await carryOverTension(tx, season, new Date());

    // --- Kulüpler: eksikler bot ---
    const existing = await tx
      .select({ id: clubs.id, name: clubs.name, isBot: clubs.isBot })
      .from(clubs)
      .where(activeClub());
    if (existing.length === 0) throw new HttpError(409, "no_clubs", "Lige katılacak kulüp yok");
    if (opts.divisions) {
      const problem = divisionMapProblem(
        opts.divisions,
        existing.map((c) => c.id),
      );
      if (problem) throw new HttpError(400, "invalid_divisions", problem);
    }
    if (opts.bots !== undefined) {
      if (opts.divisions && opts.bots > 0) {
        throw new HttpError(400, "invalid_divisions", "İki ligle başlarken bot eklenmez");
      }
      const maxClubs = await getSetting(tx, "league.maxClubs");
      if (existing.length + opts.bots > maxClubs) {
        throw new HttpError(409, "league_full", `Ligde en fazla ${maxClubs} kulüp olabilir`);
      }
    }
    const size =
      opts.bots !== undefined
        ? existing.length + opts.bots
        : opts.divisions
          ? existing.length
          : leagueSize(existing.length, await getSetting(tx, "league.teams"));
    const botsCreated: string[] = [];
    if (size > existing.length) {
      const strengths = await clubStrengths(tx);
      const of = (list: typeof existing) =>
        list.map((c) => strengths.get(c.id)).filter((v): v is number => v !== undefined);
      const humans = of(existing.filter((c) => !c.isBot));
      const reference = humans.length ? humans : of(existing);
      if (reference.length === 0) {
        throw new HttpError(409, "no_squads", "Kulüplerin kadrosu yok; bot gücü belirlenemiyor");
      }
      const target = mean(reference) + (await getSetting(tx, "league.fillBotOffset"));
      const rules = await squadRules(tx);
      const identities = pickBotIdentities(
        existing.map((c) => c.name),
        size - existing.length,
      );
      for (const identity of identities) {
        await insertBotClub(
          tx,
          { ...identity, stadiumName: `${identity.name.split(" ")[0]} Arena` },
          squadForStrength(target, rules),
        );
        botsCreated.push(identity.name);
      }
    }

    // --- Kadro güvenlik ağı: A takımı eksik kalan kulüp tamamlanır (PAF, sonra üretim) ---
    const squadFill = await ensureSquads(tx, season);
    // --- PAF: başlangıç kadrosu (kulüp başına bir kez) ---
    const youthSeeded = await seedYouthSquads(tx, season);

    // --- Kura ve fikstür ---
    const clubIds = (await tx.select({ id: clubs.id }).from(clubs).where(activeClub())).map(
      (c) => c.id,
    );
    const divisionOf = (id: string) => opts.divisions?.[id] ?? null;
    // 1. sezonda rastgele kura tuzu: sıfırlamadan sonra aynı kulüplerle de kura farklı çıkar.
    const drawSalt = season <= 1 ? randomBytes(16).toString("hex") : null;
    const { seed, previousDigest, pairings, rounds, dates } = await planDraw(
      tx,
      season,
      clubIds,
      opts.divisions ? divisionOf : null,
      opts.startsOn,
      drawSalt,
    );

    // Sarı kart birikimi sezonla birlikte sıfırlanır (sakatlık ve ceza süreleri devreder).
    await tx.update(players).set({ yellowCards: 0 }).where(gt(players.yellowCards, 0));

    await tx.insert(seasons).values({ season, startsOn: opts.startsOn, drawSeed: seed, drawSalt });
    if (opts.divisions) {
      await tx
        .insert(seasonDivisions)
        .values(clubIds.map((clubId) => ({ season, clubId, division: divisionOf(clubId)! })));
    }
    await insertLeagueFixtures(tx, season, pairings, dates);

    // --- Lig kupası: turların takvimi ve 1. turun kurası (GAME_DESIGN › Lig kupası) ---
    const cup = await scheduleCup(tx, season, clubIds, dates, new Date());

    // --- Sözleşmeler, açılış bakiyesi ve transfer dönemleri ---
    await ensureContracts(tx, season);
    await ensureOpeningBudgets(tx, season, new Date());
    // 1. Lig'de lig ortak geliri (yayın) Süper Lig'in `league.firstDivisionIncomeFactor` oranı.
    const firstFactor = await getSetting(tx, "league.firstDivisionIncomeFactor");
    // Numara yeniden kullanılıyorsa son sezonun ortak geliri bu sezona sayılır (yeniden ödenmez).
    const paid = reused ? await leagueSharePaid(tx, season) : new Set<string>();
    const unpaid = clubIds.filter((id) => !paid.has(id));
    await payLeagueShare(tx, season, unpaid, new Date(), (id) =>
      divisionOf(id) === "first" ? firstFactor : 1,
    );
    // Sponsor teklifleri (GAME_DESIGN › Sponsor): hedef, sezon başı ilk 11 gücü sırasından.
    await createSponsorOffers(tx, season, clubIds, divisionOf, await clubStrengths(tx));
    const kept = reused?.keptWindows ?? [];
    // Ligi sıfırladıktan sonraki ara dönem biter: o dönemin açık yaz dönemi şimdi kapanır ve 1.
    // sezonun yaz dönemi sayılır (yeniden kurulmaz).
    const interimSummer = await endInterim(tx, new Date());
    // Admin'in takvim dışında açtığı dönem (sezonlar arasında açılan yaz gibi) yeniden kurulmaz.
    const held = await tx
      .select({ kind: auctions.kind, status: auctions.status })
      .from(auctions)
      .where(and(eq(auctions.season, season), inArray(auctions.status, ["open", "closed"])));
    const windows = await scheduleAuctions(tx, season, dates, new Date(), [
      ...kept.map((w) => w.kind),
      ...(interimSummer ? (["summer"] as const) : []),
      ...held.map((w) => w.kind),
    ]);
    // Yeni gençler yaz dönemi kapanınca gelir (o dönemde tutulan avcı sayılsın diye); transfer
    // dönemleri kapalıysa hemen.
    const summerPending =
      interimSummer ||
      windows.some((w) => w.kind === "summer") ||
      [...kept, ...held].some((w) => w.kind === "summer" && w.status === "open");
    const youthArrived = summerPending ? null : await youthIntake(tx, season, new Date());

    await writeAudit(tx, {
      actor: opts.actor,
      action: "season.start",
      target: String(season),
      after: {
        season,
        clubs: clubIds.length,
        rounds,
        fixtures: pairings.length,
        startsOn: opts.startsOn,
        firstMatchAt: dates[0]?.toISOString() ?? null,
        lastMatchAt: dates[rounds - 1]?.toISOString() ?? null,
        ...(botsCreated.length ? { botsCreated } : {}),
        ...(reused ? { reusedSeasons: reused.reusedSeasons } : {}),
        ...(cup ? { cup } : {}),
        ...(opts.divisions ? { divisions: opts.divisions } : {}),
        ...(squadFill.length ? { squadFill } : {}),
        ...(youthSeeded.players ? { youthSeeded } : {}),
        ...(youthArrived?.players ? { youthIntake: youthArrived } : {}),
        ...(windows.length
          ? {
              transferWindows: windows.map((w) => ({
                kind: w.kind,
                startsAt: w.startsAt.toISOString(),
                endsAt: w.endsAt.toISOString(),
              })),
            }
          : {}),
        drawSeed: seed,
        previousSeasonDigest: previousDigest,
      },
    });

    return { season, fixtureCount: pairings.length, botsCreated, drawSeed: seed };
  });
}
