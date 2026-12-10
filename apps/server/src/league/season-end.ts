import {
  Rng,
  SQUAD_TEMPLATE,
  agePlayer,
  agingAge,
  playerOfAbility,
  retirementChance,
  type AgingRules,
  type GeneratedPlayer,
} from "@kagz/engine";
import type { Position } from "@kagz/shared";
import { and, asc, eq, isNotNull, isNull, max, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { activeClub, inActiveClub } from "../db/active-clubs";
import { auctionLots, clubs, fixtures, playerHistory, players, seasons } from "../db/schema";
import { initialAttributeProgress } from "../domain/players";
import { secretSeed } from "../domain/secret-seed";
import { dropFromLineup } from "../domain/youth";
import { getSetting } from "../settings/service";
import { resetMorale } from "./morale";
import { developCoaches, type CoachGrowthSummary } from "./coach-growth";
import { expireCoachContracts, retireFreeCoaches } from "./coaches";
import { expireContracts } from "./contracts";
import { ageAnalysts, expireAnalystContracts, retireFreeAnalysts } from "./analysts";
import { ageScouts, expireScoutContracts, retireFreeScouts } from "./scouts";
import { processAgeOuts, type AgeOutSummary } from "./youth";
import { returnLoanedPlayers } from "./player-loans";
import { runRemainingDevelopment } from "./development";
import { settleSeasonGoals } from "./season-goals";
import { dropFromTactic } from "./squad-tactic";
import { unfinished } from "./fixture-status";
import { payLeaguePrizes, settleSponsors } from "./sponsor";
import { official, realSeason } from "./competition";

/** Şemadaki en büyük yaş: bu yaşa gelen oyuncu sezon sonunda mutlaka emekli olur. */
const MAX_AGE = 45;
/** Emekli olan bot oyuncusunun yerine gelen oyuncunun yaşı. */
const REPLACEMENT_AGE: [number, number] = [19, 22];
/** Kadro eksiği için üretilen oyuncunun yaşı ve gelişim payı (MY üstüne en çok bu kadar PO). */
const FILL_AGE: [number, number] = [18, 20];
const FILL_GROWTH_ROOM = 8;

/** Yaşlanma ve emeklilik sayıları (`settings` › `aging.*`, `retirement.*`). */
export async function agingRules(db: Db): Promise<AgingRules> {
  return {
    slow: await getSetting(db, "aging.slow"),
    medium: await getSetting(db, "aging.medium"),
    fast: await getSetting(db, "aging.fast"),
    mentalGain: await getSetting(db, "aging.mentalGain"),
    profileShift: await getSetting(db, "aging.profileShift"),
    keeperDelay: await getSetting(db, "aging.keeperDelay"),
    retirement: {
      fromAge: await getSetting(db, "retirement.fromAge"),
      baseChance: await getSetting(db, "retirement.baseChance"),
      stepChance: await getSetting(db, "retirement.stepChance"),
      maxChance: await getSetting(db, "retirement.maxChance"),
    },
  };
}

const generatedRow = (g: GeneratedPlayer) => ({
  firstName: g.firstName,
  lastName: g.lastName,
  age: g.age,
  position: g.position,
  attributes: g.attributes,
  attributeProgress: initialAttributeProgress(g),
  currentAbility: g.currentAbility,
  personality: g.personality,
  potential: g.potential,
  growthRate: g.growthRate,
  agingProfile: g.agingProfile,
});

export interface SeasonEndSummary {
  season: number;
  /** Emekli olanlar: "Ad Soyad (Kulüp)". */
  retired: string[];
  /** Gelecek sezonun sonunda bırakacağını açıklayanlar. */
  announced: string[];
  /** Emekli olan bot oyuncularının yerine üretilen oyuncu sayısı. */
  replaced: number;
  /** Sözleşmesi bitip yenilenmediği için serbest kalanlar (yaz havuzuna düşer). */
  contractsExpired: string[];
  /** Bot kulüplerin kendiliğinden yenilediği sözleşme sayısı. */
  contractsRenewedByBots: number;
  /** Sözleşmesi bitip serbest kalan antrenörler: "Ad Soyad (Kulüp)". */
  coachContractsExpired: string[];
  /** Bütün bir sezon kimsenin imzalamadığı için ligden ayrılan serbest antrenörler. */
  freeCoachesLeft: string[];
  /** Antrenörlerin gelişimi, yaşla gerilemesi ve emekliliği. */
  coaches: CoachGrowthSummary;
  /** 21 yaş kuralı: A takıma alınan, havuza konan ve serbest kalan PAF oyuncuları. */
  youthAgedOut: AgeOutSummary;
  /** Sözleşmesi bitip serbest kalan ve emekli olan genç yetenek avcıları. */
  scoutContractsExpired: string[];
  /** Bütün bir sezon kimsenin imzalamadığı için ligden ayrılan serbest avcılar. */
  freeScoutsLeft: string[];
  scoutsRetired: string[];
  analystContractsExpired: string[];
  freeAnalystsLeft: string[];
  analystsRetired: string[];
  /** Kulübüne dönen kiralık oyuncular: "Ad Soyad (Kiralayan → Sahibi)". */
  loansReturned: string[];
}

/** Aynı sezon iki kez kapanmasın (transaction boyunca tutulan danışma kilidi). */
export const SEASON_END_LOCK = 7_210_004;

/**
 * Sezon sonu işi (GAME_DESIGN › Sezon döngüsü, Yaşlanma ve emeklilik). Sezonun bütün maçları
 * bitince bir kez çalışır:
 *
 * 1. Geçen sezon sonunda bırakacağını açıklayan oyuncular emekli olur. Gerçek kulüpte yeri boş
 *    kalır (transfer ve PAF ile dolar); bot kulüpte yerine aynı mevkide, en iyi dönemindeki
 *    gücünde genç bir oyuncu gelir (bot ne zayıflar ne güçlenir).
 * 2. Kalan herkes o sezondaki yaşına göre yaşlanır (özellik bazında; motor `agePlayer`) ve bir yaş
 *    büyür.
 * 3. Emeklilik bir sezon önceden duyurulur: gelecek sezonki yaşına göre zar atılır; tutarsa oyuncu
 *    o sezonun sonunda bırakacağını açıklar (herkese açık).
 *
 * Zarlar sezon + oyuncudan türeyen tohumla atılır (aynı girdi her zaman aynı sonucu verir).
 * Yalnızca `seasons` kaydı olan (startSeason ile başlamış) sezonlar için çalışır.
 *
 * @returns Özet; sezon kapanmışsa, kaydı yoksa ya da maçları bitmediyse null.
 */
export async function seasonEndInTx(
  tx: Db,
  season: number,
  now: Date,
): Promise<SeasonEndSummary | null> {
  const [row] = await tx.select().from(seasons).where(eq(seasons.season, season));
  if (!row || row.endedAt) return null;
  const [open] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), unfinished(), official()));
  if ((open?.n ?? 0) > 0) return null;

  // Sıra önemli: önce kalan gelişim (son gün işlenmediyse), sonra yaşlanma.
  await runRemainingDevelopment(tx, season, now);
  // Antrenörler: oyuncuların yaşı artmadan (genç payı sezondaki yaşlarla) ve sözleşmeler bitmeden.
  const coachGrowth = await developCoaches(tx, season);
  const scoutsRetired = await ageScouts(tx);
  const analystsRetired = await ageAnalysts(tx);
  // Sezon hedefleri: oyuncular yaş almadan önce (Gençlik hedefi sezondaki yaşlara bakar).
  const seasonGoals = await settleSeasonGoals(tx, season, now);
  // Kiralık oyuncular kulüplerine döner (GAME_DESIGN › Kiralık oyuncu): gelişimden sonra, yaşlanma,
  // 21 yaş kuralı ve sözleşme işlemlerinden önce (hepsi sahibinde, kendi sözleşmesiyle işlenir).
  const loansReturned = await returnLoanedPlayers(tx, season, now);

  const rules = await agingRules(tx);
  const clubOf = new Map(
    (await tx.select({ id: clubs.id, name: clubs.name, isBot: clubs.isBot }).from(clubs)).map(
      (c) => [c.id, c],
    ),
  );
  // Açık transfer havuzundaki oyuncular henüz ligde değildir (kulüpleri yok): yaşlanmaz, emeklilik
  // açıklamaz. Olağan takvimde havuz sezon sonundan çok önce kapanır; bu yalnızca bir güvencedir.
  const inPool = new Set(
    (
      await tx
        .select({ playerId: auctionLots.playerId })
        .from(auctionLots)
        .where(eq(auctionLots.status, "open"))
    ).map((l) => l.playerId),
  );
  // Çöp kutusundaki kulübün oyuncuları donar: yaşlanmaz, emeklilik açıklamaz.
  const trashed = new Set(
    (await tx.select({ id: clubs.id }).from(clubs).where(isNotNull(clubs.deletedAt))).map(
      (c) => c.id,
    ),
  );
  const all = (
    await tx.select().from(players).where(isNull(players.retiredSeason)).orderBy(asc(players.id))
  ).filter((p) => (p.clubId === null ? !inPool.has(p.id) : !trashed.has(p.clubId)));
  const summary: SeasonEndSummary = {
    season,
    retired: [],
    announced: [],
    replaced: 0,
    contractsExpired: [],
    contractsRenewedByBots: 0,
    coachContractsExpired: [],
    freeCoachesLeft: [],
    coaches: coachGrowth,
    youthAgedOut: { promoted: [], pooled: [], released: [] },
    scoutContractsExpired: [],
    freeScoutsLeft: [],
    scoutsRetired,
    analystContractsExpired: [],
    freeAnalystsLeft: [],
    analystsRetired,
    loansReturned,
  };
  const label = (p: (typeof all)[number]) =>
    `${p.firstName} ${p.lastName} (${p.clubId ? (clubOf.get(p.clubId)?.name ?? "?") : "Serbest"})`;

  for (const p of all) {
    // --- 1. Emeklilik ---
    const due = p.retiresAfterSeason !== null && p.retiresAfterSeason <= season;
    if (due || p.age >= MAX_AGE) {
      await tx
        .update(players)
        .set({ clubId: null, shirtNumber: null, retiredSeason: season, updatedAt: now })
        .where(eq(players.id, p.id));
      summary.retired.push(label(p));
      if (p.clubId) {
        await dropFromTactic(tx, p.clubId, p.id);
        if (clubOf.get(p.clubId)?.isBot) {
          // Botun yerine gelen oyuncu: emekli olanın kayıtlardaki en iyi dönemindeki gücünde.
          const [best] = await tx
            .select({ peak: max(playerHistory.currentAbility) })
            .from(playerHistory)
            .where(eq(playerHistory.playerId, p.id));
          const rng = new Rng(secretSeed(`kagz-replacement:${season}:${p.id}`));
          const replacement = playerOfAbility(rng, {
            position: p.position,
            age: rng.int(...REPLACEMENT_AGE),
            ability: Math.max(p.currentAbility, best?.peak ?? 0),
          });
          await tx.insert(players).values({
            ...generatedRow(replacement),
            clubId: p.clubId,
            squad: p.squad,
            shirtNumber: p.shirtNumber,
          });
          summary.replaced++;
        }
      }
      continue;
    }

    // --- 2. Yaşlanma ve yaş ---
    const rng = new Rng(secretSeed(`kagz-season-end:${season}:${p.id}`));
    const aged = agePlayer(
      {
        age: p.age,
        position: p.position,
        attributes: p.attributes,
        progress: p.attributeProgress,
        agingProfile: p.agingProfile,
        potential: p.potential,
      },
      rules,
      rng,
    );
    const age = p.age + 1;

    // --- 3. Emeklilik duyurusu (bir sezon önceden) ---
    let retiresAfterSeason = p.retiresAfterSeason;
    if (retiresAfterSeason === null) {
      const chance =
        age >= MAX_AGE
          ? 1
          : retirementChance(agingAge(age, p.position, p.agingProfile, rules), rules);
      if (chance > 0 && rng.chance(chance)) {
        retiresAfterSeason = season + 1;
        summary.announced.push(label(p));
      }
    }
    await tx
      .update(players)
      .set({
        attributes: aged.attributes,
        attributeProgress: aged.progress,
        currentAbility: aged.currentAbility,
        age,
        retiresAfterSeason,
        updatedAt: now,
      })
      .where(eq(players.id, p.id));
  }

  // --- 4. 21 yaş kuralı: yaşı artan PAF oyuncuları (A takım / havuz / serbest) ---
  const ageOuts = await processAgeOuts(tx, season, now);
  summary.youthAgedOut = ageOuts;

  // --- 5. Sözleşme bitişleri (yaşlanmadan sonra: yenileme yeni yaş ve MY ile) ---
  const contracts = await expireContracts(tx, season, now);
  summary.contractsExpired = contracts.expired;
  summary.contractsRenewedByBots = contracts.renewedByBots;
  summary.coachContractsExpired = await expireCoachContracts(tx, season);
  summary.freeCoachesLeft = await retireFreeCoaches(tx, season);
  summary.scoutContractsExpired = await expireScoutContracts(tx, season);
  summary.freeScoutsLeft = await retireFreeScouts(tx, season);
  summary.analystContractsExpired = await expireAnalystContracts(tx, season);
  summary.freeAnalystsLeft = await retireFreeAnalysts(tx, season);

  // --- 6. Sponsor primleri: hedef tuttuysa (iptal edilen sezonda yok) ---
  const sponsorBonuses = await settleSponsors(tx, season, now);
  // --- 7. Sıralama ödülü: her ligin ilk sıraları (iptal edilen sezonda yok) ---
  const leaguePrizes = await payLeaguePrizes(tx, season, now);
  // --- 8. Oyuncu morali normale döner (GAME_DESIGN › Oyuncu morali; yeni sezon, yeni başlangıç) ---
  await resetMorale(tx);

  await tx.update(seasons).set({ endedAt: now }).where(eq(seasons.season, season));
  await writeAudit(tx, {
    actor: null,
    action: "season.end",
    target: String(season),
    after: {
      season,
      retired: summary.retired,
      announced: summary.announced,
      ...(summary.replaced ? { replaced: summary.replaced } : {}),
      ...(contracts.expired.length ? { contractsExpired: contracts.expired } : {}),
      ...(contracts.renewedByBots ? { contractsRenewedByBots: contracts.renewedByBots } : {}),
      ...(summary.coachContractsExpired.length
        ? { coachContractsExpired: summary.coachContractsExpired }
        : {}),
      ...(summary.freeCoachesLeft.length ? { freeCoachesLeft: summary.freeCoachesLeft } : {}),
      ...(coachGrowth.improved.length ? { coachesImproved: coachGrowth.improved } : {}),
      ...(coachGrowth.declined.length ? { coachesDeclined: coachGrowth.declined } : {}),
      ...(coachGrowth.retired.length ? { coachesRetired: coachGrowth.retired } : {}),
      ...(ageOuts.promoted.length ? { youthPromoted: ageOuts.promoted } : {}),
      ...(ageOuts.pooled.length ? { youthPooled: ageOuts.pooled } : {}),
      ...(ageOuts.released.length ? { youthReleased: ageOuts.released } : {}),
      ...(summary.scoutContractsExpired.length
        ? { scoutContractsExpired: summary.scoutContractsExpired }
        : {}),
      ...(summary.freeScoutsLeft.length ? { freeScoutsLeft: summary.freeScoutsLeft } : {}),
      ...(scoutsRetired.length ? { scoutsRetired } : {}),
      ...(summary.analystContractsExpired.length
        ? { analystContractsExpired: summary.analystContractsExpired }
        : {}),
      ...(summary.freeAnalystsLeft.length ? { freeAnalystsLeft: summary.freeAnalystsLeft } : {}),
      ...(analystsRetired.length ? { analystsRetired } : {}),
      ...(loansReturned.length ? { loansReturned } : {}),
      ...(sponsorBonuses ? { sponsorBonuses } : {}),
      ...(leaguePrizes.length ? { leaguePrizes } : {}),
      ...(seasonGoals.length ? { seasonGoals } : {}),
    },
  });
  return summary;
}

export async function runSeasonEnd(
  db: Db,
  season: number,
  now = new Date(),
): Promise<SeasonEndSummary | null> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx.execute(sql`select pg_advisory_xact_lock(${SEASON_END_LOCK})`);
    return seasonEndInTx(tx, season, now);
  });
}

/**
 * İçinde bulunulan sezonun bütün maçları bittiyse sezonu kapatır (maç günü işi her çalışmada
 * çağırır). İptal edilen sezonu kapatmaz (onu `startSeason` kapatır). Kapanan sezonun numarasını döner; yapılacak iş yoksa null.
 */
export async function runDueSeasonEnd(db: Db, now = new Date()): Promise<number | null> {
  const [last] = await db
    .select({ season: max(fixtures.season) })
    .from(fixtures)
    .where(realSeason());
  if (last?.season == null) return null;
  // Ucuz ön denetim: kapanmamış sezon kaydı yoksa transaction açılmaz.
  const [pending] = await db
    .select({ season: seasons.season })
    .from(seasons)
    // İptal edilen sezon burada kapanmaz: yeni sezon başlatılınca kapanır, numarası yeniden
    // kullanılırsa hiç kapanmaz (GAME_DESIGN › Yeni sezonun numarası).
    .where(
      and(eq(seasons.season, last.season), isNull(seasons.endedAt), isNull(seasons.cancelledAt)),
    );
  if (!pending) return null;
  return (await runSeasonEnd(db, last.season, now)) ? last.season : null;
}

export interface SquadFill {
  club: string;
  /** PAF'tan A takıma alınan oyuncu sayısı. */
  promoted: number;
  /** Üretilen oyuncu sayısı. */
  generated: number;
}

/**
 * Kadro güvenlik ağı (GAME_DESIGN › Emekli olanın yeri): sezon başında A takımı
 * `squad.minFirst` (18) kişinin altında kalan kulüpte önce PAF'ın en iyileri A takıma alınır;
 * yetmezse eksik kadar zayıf oyuncu üretilir (lig A takım ortalaması + `squad.fillAbilityOffset`).
 * Kadrosunu kendisi tamamlayan kulüpte hiçbir şey yapmaz.
 */
export async function ensureSquads(tx: Db, season: number): Promise<SquadFill[]> {
  const min = await getSetting(tx, "squad.minFirst");
  const rows = await tx
    .select()
    .from(players)
    .where(and(isNotNull(players.clubId), inActiveClub(tx)))
    .orderBy(asc(players.id));
  const firstTeam = rows.filter((p) => p.squad === "first");
  if (firstTeam.length === 0) return [];
  const leagueAverage = firstTeam.reduce((s, p) => s + p.currentAbility, 0) / firstTeam.length;
  const ability = leagueAverage + (await getSetting(tx, "squad.fillAbilityOffset"));
  const template = new Map<Position, number>();
  for (const position of SQUAD_TEMPLATE) template.set(position, (template.get(position) ?? 0) + 1);

  const out: SquadFill[] = [];
  const clubRows = await tx
    .select({ id: clubs.id, name: clubs.name, youthLineup: clubs.youthLineup })
    .from(clubs)
    .where(activeClub())
    .orderBy(asc(clubs.id));
  for (const club of clubRows) {
    const squad = rows.filter((p) => p.clubId === club.id);
    const first = squad.filter((p) => p.squad === "first");
    let need = min - first.length;
    if (need <= 0) continue;
    const fill: SquadFill = { club: club.name, promoted: 0, generated: 0 };
    const usedNumbers = new Set(squad.map((p) => p.shirtNumber));
    const nextNumber = () => {
      let n = 1;
      while (usedNumbers.has(n)) n++;
      usedNumbers.add(n);
      return n;
    };

    // 1. PAF'ın en iyileri: menajerin A takıma alması gibi forma numarası alır, PAF kadrosundan
    // düşer (sözleşmeyi sezon başı `ensureContracts` yazar).
    const youth = squad
      .filter((p) => p.squad === "paf")
      .sort((a, b) => b.currentAbility - a.currentAbility || (a.id < b.id ? -1 : 1));
    let youthLineup = club.youthLineup;
    for (const p of youth.slice(0, need)) {
      await tx
        .update(players)
        .set({ squad: "first", shirtNumber: p.shirtNumber ?? nextNumber() })
        .where(eq(players.id, p.id));
      youthLineup = dropFromLineup(youthLineup, p.id);
      first.push(p);
      fill.promoted++;
    }
    if (fill.promoted > 0 && youthLineup !== club.youthLineup) {
      await tx.update(clubs).set({ youthLineup }).where(eq(clubs.id, club.id));
    }
    need = min - first.length;

    // 2. Üretim: şablona göre en çok eksik olan mevkiden başlanır.
    const have = new Map<Position, number>();
    for (const p of first) have.set(p.position, (have.get(p.position) ?? 0) + 1);
    for (let i = 0; i < need; i++) {
      let position: Position = "CM";
      let deficit = -Infinity;
      for (const [candidate, wanted] of template) {
        const d = wanted - (have.get(candidate) ?? 0);
        if (d > deficit) {
          deficit = d;
          position = candidate;
        }
      }
      have.set(position, (have.get(position) ?? 0) + 1);
      const shirtNumber = nextNumber();
      const rng = new Rng(secretSeed(`kagz-squad-fill:${season}:${club.id}:${i}`));
      const generated = playerOfAbility(rng, {
        position,
        age: rng.int(...FILL_AGE),
        ability,
        growthRoom: FILL_GROWTH_ROOM,
      });
      await tx
        .insert(players)
        .values({ ...generatedRow(generated), clubId: club.id, squad: "first", shirtNumber });
      fill.generated++;
    }
    out.push(fill);
  }
  return out;
}
