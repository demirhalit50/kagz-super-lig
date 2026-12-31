import { leaguePortraits } from "../domain/portraits";
import { randomBytes } from "node:crypto";
import { Rng, generateYouthIntake, type GeneratedPlayer } from "@kagz/engine";
import {
  YOUTH_MAX_AGE,
  YOUTH_SQUAD_MAX,
  type AgeOutDecision,
  type MOVE_SQUAD_ERROR_CODES,
  type YouthLineup,
  type YouthSquad,
} from "@kagz/shared";
import { and, asc, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { activeClub } from "../db/active-clubs";
import { clubs, facilities, players, scouts, youthProspects } from "../db/schema";
import { isOnLoan } from "../domain/player-loans";
import { initialAttributeProgress, rowToPublic } from "../domain/players";
import type { PotentialView } from "../domain/potential";
import { contractSeasons, seasonSalary } from "../domain/pricing";
import {
  ageOutDecision,
  dropFromLineup,
  intakePlan,
  intakeQuality,
  isLockedWeekly,
  readyChance,
  repairLineup,
  weekIndex,
} from "../domain/youth";
import { HttpError, notFound } from "../http/errors";
import { getSetting } from "../settings/service";
import { freeShirtNumber, pricingRules } from "./auction";
import { freePlayer, seasonState } from "./contracts";
import { shortlistWeek } from "./shortlist";
import { dropFromTactic } from "./squad-tactic";

type PlayerRow = typeof players.$inferSelect;

const nameOf = (p: Pick<PlayerRow, "firstName" | "lastName">) => `${p.firstName} ${p.lastName}`;

/** Üretilen genç → `players` satırı (PAF kadrosunda; maaşsız ve sözleşmesiz). */
export const youthRow = (
  clubId: string,
  g: GeneratedPlayer,
  intakeSeason: number | null,
  kind: "scouted" | "filler" | "weekly" = "scouted",
) => ({
  clubId,
  squad: "paf" as const,
  firstName: g.firstName,
  lastName: g.lastName,
  age: g.age,
  position: g.position,
  shirtNumber: null,
  attributes: g.attributes,
  attributeProgress: initialAttributeProgress(g),
  currentAbility: g.currentAbility,
  personality: g.personality,
  potential: g.potential,
  growthRate: g.growthRate,
  agingProfile: g.agingProfile,
  youthIntakeSeason: intakeSeason,
  youthFiller: kind === "filler",
  youthWeekly: kind === "weekly",
});

/** Gençleri kulübün öneri listesine ekler (`league/youth-weekly.ts`; sezonlukta sığmayanlar da). */
export async function addProspects(
  tx: Db,
  clubId: string,
  found: readonly GeneratedPlayer[],
  from: { week: string; weekly: boolean },
): Promise<void> {
  if (found.length === 0) return;
  await tx.insert(youthProspects).values(
    found.map((g, slot) => ({
      clubId,
      ...from,
      slot,
      data: { ...g, attributeProgress: initialAttributeProgress(g) },
    })),
  );
}

export interface YouthArrivals {
  /** Genç gelen kulüp sayısı ve gelen oyuncu sayısı. */
  clubs: number;
  players: number;
  /** Gelenlerin kaçı dolgu genç (yalnızca sezonluk alımda). */
  fillers?: number;
  /** Avcının gençlerine yer açmak için ayrılan dolgu genç sayısı. */
  fillersLeft?: number;
}

/** Kulüplerin PAF'taki mevkileri (yeni gençler eksik mevkilere öncelik verir). */
export async function youthPositions(tx: Db) {
  const youth = await tx
    .select({ clubId: players.clubId, position: players.position })
    .from(players)
    .where(and(isNotNull(players.clubId), eq(players.squad, "paf")));
  return (clubId: string) => youth.filter((p) => p.clubId === clubId).map((p) => p.position);
}

/**
 * Başlangıç PAF kadrosu (Hamıbıra kararı, 2026-12-02): henüz kurulmamış her kulübün PAF'ı
 * `youth.initialSquad` kadar oyuncuya tamamlanır (16–20 yaş). Sezon başlatılırken çağrılır; kulüp
 * başına bir kez yapılır ve o sezon ayrıca yeni genç gelmez.
 */
export async function seedYouthSquads(tx: Db, season: number): Promise<YouthArrivals> {
  const initial = await getSetting(tx, "youth.initialSquad");
  const potentialSd = await getSetting(tx, "youth.potentialSd");
  const ready = await getSetting(tx, "youth.readyChance");
  const maturity = await getSetting(tx, "youth.readyMaturity");
  const rows = await tx
    .select({ id: clubs.id })
    .from(clubs)
    .where(and(isNull(clubs.youthSeededSeason), activeClub()))
    .orderBy(asc(clubs.id));
  const out: YouthArrivals = { clubs: 0, players: 0 };
  if (rows.length === 0) return out;
  const have = await youthPositions(tx);
  // Gençlerin gizli değerleri rastgele tohumla üretilir ve tohum saklanmaz.
  const rng = new Rng(randomBytes(16).toString("hex"));
  for (const club of rows) {
    const positions = have(club.id);
    const generated = generateYouthIntake(rng, {
      count: Math.max(0, Math.min(YOUTH_SQUAD_MAX, initial.size) - positions.length),
      averagePotential: initial.averagePotential,
      wonderkidChance: initial.wonderkidChance,
      ageMin: initial.ageMin,
      ageMax: initial.ageMax,
      potentialSd,
      have: positions,
      // Başlangıç kadrosunda avcı yok: en zayıf seviyedeki hazır genç ihtimali.
      readyChance: readyChance(null, ready),
      readyMaturity: [maturity.min, maturity.max],
    });
    if (generated.length > 0) {
      await tx.insert(players).values(generated.map((g) => youthRow(club.id, g, null)));
    }
    await tx
      .update(clubs)
      .set({
        youthSeededSeason: season,
        youthIntakeSeason: season,
        // Haftalık geliş ilk haftadan sonra başlar (kadro az önce kuruldu).
        youthWeek: `${season}:0`,
        youthWeekAt: new Date(),
      })
      .where(eq(clubs.id, club.id));
    out.clubs++;
    out.players += generated.length;
  }
  return out;
}

/**
 * Altyapıdan gelen yeni gençler (GAME_DESIGN › PAF takım ve altyapı; Hamıbıra kararı, 2026-12-02):
 * sezonda bir kez, başlangıç kadrosu daha önce kurulmuş her kulübe 16–17 yaşında gençler gelir.
 *
 * - **Avcının gençleri:** sayı altyapı seviyesine (`youth.intakeCount`), kalite kulübün genç
 *   yetenek avcısının yeteneğine bağlıdır (`youth.intakeQuality`; avcısız kulüp en zayıf seviyede).
 * - **Dolgu gençler (Hamıbıra isteği, 2026-12-09):** kadro hâlâ eksikse `youth.fill.size` kişiye
 *   (15) tamamlanır; dolgular daha zayıf gelir ve işaretlenir (`youthFiller`). Dolgu genç avcının
 *   gençlerine yer kaplamaz: kadro dolarsa PAF'taki en zayıf dolgular ligden ayrılır.
 *
 * PAF en fazla 15 kişidir: dolgu olmayan oyunculardan yer kalmadıysa avcının genci kaybolmaz,
 * kulübün öneri listesine düşer (Halit kararı, 2026-12-24; bot kulüpte gelmez).
 *
 * Yaz transfer dönemi kapanınca çağrılır (o dönemde tutulan avcı da sayılsın diye); transfer
 * dönemleri kapalıysa sezon başlatılırken.
 */
export async function youthIntake(tx: Db, season: number, now: Date): Promise<YouthArrivals> {
  const counts = await getSetting(tx, "youth.intakeCount");
  const ages = await getSetting(tx, "youth.intakeAges");
  const quality = await getSetting(tx, "youth.intakeQuality");
  const fill = await getSetting(tx, "youth.fill");
  const potentialSd = await getSetting(tx, "youth.potentialSd");
  const ready = await getSetting(tx, "youth.readyChance");
  const maturity = await getSetting(tx, "youth.readyMaturity");
  const rows = (
    await tx
      .select({
        id: clubs.id,
        isBot: clubs.isBot,
        seeded: clubs.youthSeededSeason,
        intake: clubs.youthIntakeSeason,
      })
      .from(clubs)
      .where(activeClub())
      .orderBy(asc(clubs.id))
  ).filter((c) => c.seeded !== null && (c.intake === null || c.intake < season));
  const out: YouthArrivals = { clubs: 0, players: 0, fillers: 0, fillersLeft: 0 };
  if (rows.length === 0) return out;

  const academy = new Map(
    (
      await tx
        .select({ clubId: facilities.clubId, level: facilities.level })
        .from(facilities)
        .where(eq(facilities.type, "academy"))
    ).map((f) => [f.clubId, f.level]),
  );
  const scoutAbility = new Map(
    (
      await tx
        .select({ clubId: scouts.clubId, ability: scouts.ability })
        .from(scouts)
        .where(isNotNull(scouts.clubId))
    ).map((sc) => [sc.clubId!, sc.ability]),
  );
  // Zayıftan güçlüye: yer gerekirse dolguların en zayıfı ayrılır (görünen MY'ye göre; gizli
  // potansiyele bakılmaz ki kimin gittiğinden potansiyel okunmasın).
  const youth = await tx
    .select()
    .from(players)
    .where(and(isNotNull(players.clubId), eq(players.squad, "paf")))
    .orderBy(asc(players.currentAbility), asc(players.id));
  const rng = new Rng(randomBytes(16).toString("hex"));
  const { generation } = await shortlistWeek(tx);
  const common = {
    ageMin: ages.min,
    ageMax: ages.max,
    potentialSd,
    readyMaturity: [maturity.min, maturity.max] as const,
  };
  for (const club of rows) {
    const squad = youth.filter((p) => p.clubId === club.id);
    const fillers = squad.filter((p) => p.youthFiller);
    const level = Math.min(counts.length, Math.max(1, academy.get(club.id) ?? 1));
    const plan = intakePlan({
      real: squad.length - fillers.length,
      fillers: fillers.length,
      scoutCount: counts[level - 1] ?? 0,
      fillSize: fill.size,
      max: YOUTH_SQUAD_MAX,
    });
    const leaving = fillers.slice(0, plan.dropped);
    for (const player of leaving) {
      await freePlayer(tx, player, now);
      await tx
        .update(players)
        .set({ squad: "first", ageOutDecision: null, retiredSeason: season })
        .where(eq(players.id, player.id));
    }
    const gone = new Set(leaving.map((p) => p.id));
    const positions = squad.filter((p) => !gone.has(p.id)).map((p) => p.position);
    const ability = scoutAbility.get(club.id) ?? null;
    const scoutCount = counts[level - 1] ?? 0;
    const found = generateYouthIntake(rng, {
      ...common,
      count: club.isBot ? plan.scouted : scoutCount,
      ...intakeQuality(ability, quality),
      have: positions,
      readyChance: readyChance(ability, ready),
    });
    const scouted = found.slice(0, plan.scouted);
    await addProspects(tx, club.id, found.slice(plan.scouted), { week: generation, weekly: false });
    const filled = generateYouthIntake(rng, {
      ...common,
      count: plan.filled,
      averagePotential: fill.averagePotential,
      wonderkidChance: fill.wonderkidChance,
      have: [...positions, ...scouted.map((g) => g.position)],
      readyChance: fill.readyChance,
    });
    const arrived = [
      ...scouted.map((g) => youthRow(club.id, g, season)),
      ...filled.map((g) => youthRow(club.id, g, season, "filler")),
    ];
    if (arrived.length > 0) {
      await tx.insert(players).values(arrived);
      out.clubs++;
      out.players += arrived.length;
      out.fillers! += filled.length;
    }
    out.fillersLeft! += leaving.length;
    await tx.update(clubs).set({ youthIntakeSeason: season }).where(eq(clubs.id, club.id));
  }
  return out;
}

/** Kulübün PAF oyuncuları: mevki sırasında değil, güçlüden zayıfa (ekran kendisi sıralar). */
async function youthPlayers(db: Db, clubId: string): Promise<PlayerRow[]> {
  return db
    .select()
    .from(players)
    .where(and(eq(players.clubId, clubId), eq(players.squad, "paf")))
    .orderBy(sql`${players.currentAbility} desc`, asc(players.lastName), asc(players.id));
}

/**
 * PAF kadrosu (shared `YouthSquad`). Kadro herkese açıktır; maç kadrosu ve 21 yaş kararları
 * yalnızca kulübün sahibine döner. Kayıtlı maç kadrosunda artık PAF'ta olmayan oyuncu varsa
 * (satıldı, bırakıldı) kadro onarılmış haliyle gösterilir.
 */
export async function youthSquad(
  db: Db,
  clubId: string,
  viewer: { isOwner: boolean; view: PotentialView; now: Date },
): Promise<YouthSquad> {
  const [club] = await db
    .select({ lineup: clubs.youthLineup })
    .from(clubs)
    .where(eq(clubs.id, clubId));
  if (!club) throw notFound("Kulüp");
  const { season } = await seasonState(db);
  const timezone = await getSetting(db, "league.timezone");
  const week = weekIndex(viewer.now, timezone);
  const rows = await youthPlayers(db, clubId);
  const photos = await leaguePortraits(db);
  const ids = new Set(rows.map((p) => p.id));
  return {
    clubId,
    season,
    players: rows.map((p) => ({
      player: { ...rowToPublic(p, viewer.view), portraitSlot: photos.get(p.id) ?? null },
      isNew: p.youthIntakeSeason === season,
      agesOut: p.age >= YOUTH_MAX_AGE,
      movedThisWeek: p.squadMovedAt !== null && weekIndex(p.squadMovedAt, timezone) === week,
      isFiller: p.youthFiller,
      isWeekly: isLockedWeekly(p),
    })),
    lineup: viewer.isOwner ? repairLineup(club.lineup, ids) : null,
    decisions: viewer.isOwner
      ? Object.fromEntries(
          rows.flatMap((p) =>
            p.ageOutDecision && p.age >= YOUTH_MAX_AGE ? [[p.id, p.ageOutDecision]] : [],
          ),
        )
      : null,
  };
}

/** PAF maç kadrosunu kaydeder (null: otomatik seçime dön). Oyuncular PAF kadrosunda olmalıdır. */
export async function saveYouthLineup(
  db: Db,
  clubId: string,
  lineup: YouthLineup | null,
): Promise<void> {
  if (lineup) {
    const ids = new Set((await youthPlayers(db, clubId)).map((p) => p.id));
    if (![...lineup.starters, ...lineup.bench].every((id) => ids.has(id))) {
      throw new HttpError(400, "invalid_lineup", "Seçilen oyuncular PAF kadrosunda değil");
    }
  }
  await db.update(clubs).set({ youthLineup: lineup }).where(eq(clubs.id, clubId));
}

const moveError = (code: (typeof MOVE_SQUAD_ERROR_CODES)[number], message: string) =>
  new HttpError(409, code, message);

/**
 * Oyuncuyu A takıma alır ya da PAF'a gönderir (GAME_DESIGN › Yukarı alma). Kurallar:
 * - oyuncu başına haftada bir taşıma (hafta pazartesi 00:00'da döner);
 * - A takım en fazla `league.squadMax`, PAF en fazla 15 kişi; PAF'a yalnızca 21 yaş ve altı;
 * - A takıma alınan sözleşmesiz genç formülle sözleşme imzalar ve boş bir forma numarası alır;
 *   PAF'a gönderilen oyuncunun sözleşmesi sürer, forma numarası boşalır, kayıtlı taktikten çıkar.
 */
export async function moveSquadPlayer(
  db: Db,
  move: { clubId: string; playerId: string; to: "first" | "youth"; now: Date },
): Promise<void> {
  const { clubId, playerId, to, now } = move;
  const timezone = await getSetting(db, "league.timezone");
  await db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx.execute(sql`select id from clubs where id = ${clubId} for update`);
    const [player] = await tx
      .select()
      .from(players)
      .where(and(eq(players.id, playerId), eq(players.clubId, clubId)));
    if (!player) throw notFound("Oyuncu");
    if ((to === "first") === (player.squad === "first")) {
      throw moveError("already_there", "Oyuncu zaten orada");
    }
    if (
      player.squadMovedAt !== null &&
      weekIndex(player.squadMovedAt, timezone) === weekIndex(now, timezone)
    ) {
      throw moveError("moved_this_week", "Bu oyuncu bu hafta zaten taşındı");
    }
    const squad = await tx
      .select({ squad: players.squad })
      .from(players)
      .where(eq(players.clubId, clubId));
    const count = (kind: "first" | "paf") => squad.filter((p) => p.squad === kind).length;

    if (to === "first") {
      if (count("first") >= (await getSetting(tx, "league.squadMax"))) {
        throw moveError("first_squad_full", "A takım dolu");
      }
      const state = await seasonState(tx);
      const rules = await pricingRules(tx);
      // Sözleşme: sezon bittiyse sıradaki sezondan başlar.
      const from = state.ended ? state.season + 1 : state.season;
      await tx
        .update(players)
        .set({
          squad: "first",
          shirtNumber: await freeShirtNumber(tx, clubId),
          squadMovedAt: now,
          ageOutDecision: null,
          ...(player.contractUntilSeason === null
            ? {
                salary: seasonSalary(player.currentAbility, player.age, rules),
                contractUntilSeason: from + contractSeasons(player.age, rules) - 1,
              }
            : {}),
          updatedAt: now,
        })
        .where(eq(players.id, playerId));
      const [club] = await tx
        .select({ lineup: clubs.youthLineup })
        .from(clubs)
        .where(eq(clubs.id, clubId));
      await tx
        .update(clubs)
        .set({ youthLineup: dropFromLineup(club?.lineup ?? null, playerId) })
        .where(eq(clubs.id, clubId));
      return;
    }

    // Kiralık oyuncu kiralayanın A takımında oynar (GAME_DESIGN › Kiralık oyuncu): PAF'a gönderilemez.
    if (isOnLoan(player)) {
      throw moveError("player_on_loan", "Kiralık oynayan oyuncu PAF'a gönderilemez");
    }
    if (player.age > YOUTH_MAX_AGE) throw moveError("too_old", "PAF'a yalnızca 21 yaş ve altı");
    if (count("paf") >= YOUTH_SQUAD_MAX) throw moveError("youth_full", "PAF kadrosu dolu");
    await tx
      .update(players)
      .set({ squad: "paf", shirtNumber: null, squadMovedAt: now, updatedAt: now })
      .where(eq(players.id, playerId));
    await dropFromTactic(tx, clubId, playerId);
  });
}

/** 21'i geçecek genç için sezon sonu kararını kaydeder (null: kararı geri al). */
export async function saveAgeOutDecision(
  db: Db,
  clubId: string,
  playerId: string,
  decision: AgeOutDecision | null,
): Promise<void> {
  const [player] = await db
    .select({ age: players.age })
    .from(players)
    .where(and(eq(players.id, playerId), eq(players.clubId, clubId), eq(players.squad, "paf")));
  if (!player) throw notFound("Oyuncu");
  if (player.age < YOUTH_MAX_AGE) {
    throw new HttpError(409, "not_aging_out", "Bu oyuncu sezon sonunda PAF'ta kalabilir");
  }
  await db.update(players).set({ ageOutDecision: decision }).where(eq(players.id, playerId));
}

export interface AgeOutSummary {
  /** "Ad Soyad (Kulüp)". */
  promoted: string[];
  pooled: string[];
  released: string[];
}

/**
 * 21 yaş kuralı (sezon sonunda, yaşlar arttıktan SONRA çağrılır): 21'i geçen PAF oyuncusu
 * menajerin kararına göre A takıma alınır, havuza konur ya da serbest kalır. Karar verilmediyse A
 * takımda yer varsa oraya, yoksa havuza (Halit kararı).
 * - **A takım:** formülle sözleşme imzalar (sıradaki sezondan başlar).
 * - **Havuz:** oyuncu kulüpten ayrılır ve sıradaki transfer döneminin havuzuna kulübü adına çıkar:
 *   satılırsa bedeli (kesintiden sonra) kulübe yatar, teklif almazsa ligden ayrılır.
 * - **Serbest:** kulüpten ayrılır; sıradaki havuza serbest oyuncu olarak girer.
 * Bot kulüp: A takımda yer varsa ve genç, kadrosunun en zayıfından iyiyse alır; değilse genç
 * ligden ayrılır (havuzu doldurmasın).
 */
export async function processAgeOuts(tx: Db, season: number, now: Date): Promise<AgeOutSummary> {
  const summary: AgeOutSummary = { promoted: [], pooled: [], released: [] };
  const rows = await tx
    .select({ player: players, club: clubs.name, isBot: clubs.isBot })
    .from(players)
    .innerJoin(clubs, eq(clubs.id, players.clubId))
    .where(and(eq(players.squad, "paf"), gt(players.age, YOUTH_MAX_AGE), activeClub()))
    .orderBy(asc(players.clubId), sql`${players.currentAbility} desc`, asc(players.id));
  if (rows.length === 0) return summary;

  const squadMax = await getSetting(tx, "league.squadMax");
  const rules = await pricingRules(tx);
  const firstTeams = new Map<string, number[]>();
  for (const p of await tx
    .select({ clubId: players.clubId, ability: players.currentAbility })
    .from(players)
    .where(and(isNotNull(players.clubId), eq(players.squad, "first")))) {
    firstTeams.set(p.clubId!, [...(firstTeams.get(p.clubId!) ?? []), p.ability]);
  }
  const lineups = new Map(
    (await tx.select({ id: clubs.id, lineup: clubs.youthLineup }).from(clubs)).map((c) => [
      c.id,
      c.lineup,
    ]),
  );

  const changed = new Set<string>();
  for (const { player, club, isBot } of rows) {
    const clubId = player.clubId!;
    const first = firstTeams.get(clubId) ?? [];
    const hasRoom = first.length < squadMax;
    const label = `${nameOf(player)} (${club})`;
    const decision = isBot
      ? hasRoom && (first.length === 0 || player.currentAbility > Math.min(...first))
        ? "promote"
        : "leave"
      : ageOutDecision(player.ageOutDecision, hasRoom);

    lineups.set(clubId, dropFromLineup(lineups.get(clubId) ?? null, player.id));
    changed.add(clubId);
    if (decision === "promote") {
      await tx
        .update(players)
        .set({
          squad: "first",
          shirtNumber: await freeShirtNumber(tx, clubId),
          ageOutDecision: null,
          ...(player.contractUntilSeason === null
            ? {
                salary: seasonSalary(player.currentAbility, player.age, rules),
                contractUntilSeason: season + contractSeasons(player.age, rules),
              }
            : {}),
          updatedAt: now,
        })
        .where(eq(players.id, player.id));
      first.push(player.currentAbility);
      firstTeams.set(clubId, first);
      summary.promoted.push(label);
      continue;
    }
    await freePlayer(tx, player, now);
    await tx
      .update(players)
      .set({
        squad: "first",
        ageOutDecision: null,
        pooledByClubId: decision === "pool" ? clubId : null,
        // Bot kulübün almadığı genç ligden ayrılır.
        ...(decision === "leave" ? { retiredSeason: season } : {}),
      })
      .where(eq(players.id, player.id));
    (decision === "pool" ? summary.pooled : summary.released).push(label);
  }
  for (const clubId of changed) {
    await tx
      .update(clubs)
      .set({ youthLineup: lineups.get(clubId) ?? null })
      .where(eq(clubs.id, clubId));
  }
  return summary;
}
