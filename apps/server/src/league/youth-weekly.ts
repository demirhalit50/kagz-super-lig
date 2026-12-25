import { randomBytes } from "node:crypto";
import { Rng, generateYouthIntake, type GeneratedPlayer } from "@kagz/engine";
import {
  YOUTH_SQUAD_MAX,
  type ACCEPT_PROSPECT_ERROR_CODES,
  type YouthProspects,
} from "@kagz/shared";
import { and, asc, eq, isNotNull, ne, or, sql } from "drizzle-orm";
import { activeClub } from "../db/active-clubs";
import type { Db } from "../db/client";
import { clubs, players, scouts, youthProspects } from "../db/schema";
import { rowToPublic } from "../domain/players";
import type { PotentialView } from "../domain/potential";
import { intakeQuality, readyChance, weeklyProspectCount } from "../domain/youth";
import { HttpError, notFound } from "../http/errors";
import { getSetting } from "../settings/service";
import { releasePlayer, seasonState } from "./contracts";
import { shortlistWeek, type ShortlistWeek } from "./shortlist";
import { addProspects, youthPositions, youthRow } from "./youth";

/**
 * PAF'ın haftalık gelişi (GAME_DESIGN › PAF takım ve altyapı › Haftalık geliş; Halit kararı,
 * 2026-12-24). Hafta, aday listeleriyle aynı takvimdedir (`league/shortlist.ts`): lig haftasının
 * bütün maçları bitince, sezon dışında 7 günde bir.
 *
 * - **Kadro dolar:** PAF 15 kişinin (`youth.fill.size`) altındaysa dolgu gençlerle tamamlanır; bot
 *   kulüpler dahil.
 * - **Avcının önerileri:** avcısı olan kulübe yeteneğine göre 2–4 genç önerilir (kadro doluyken
 *   de). Menajer istediği kadarını alır; almadıkları liste yenilenince düşer.
 *
 * Sezonluk toplu geliş (`youthIntake`) ayrıdır ve daha kalitelidir.
 */

const OFF_SEASON_MS = 7 * 86_400_000;

type ClubWeek = Pick<typeof clubs.$inferSelect, "youthWeek" | "youthWeekAt">;

/** Kulübün haftalık gelişi zamanı geldi mi (hafta değişti ya da sezon dışında 7 gün geçti)? */
function isDue(club: ClubWeek, week: ShortlistWeek, now: Date): boolean {
  if (club.youthWeek !== week.generation || club.youthWeekAt === null) return true;
  return week.weekEndsAt === null && now.getTime() >= club.youthWeekAt.getTime() + OFF_SEASON_MS;
}

/**
 * Zamanı gelen her kulübün haftalık gelişini yapar; yapılan kulüp sayısını döner. Kulüp başına ayrı
 * işlem ve kilit altında yeniden denetim: iş iki kez (ya da aynı anda) çalışsa da haftada bir kez
 * yapılır. Başlangıç PAF kadrosu henüz kurulmamış kulüp atlanır.
 */
export async function runYouthWeek(db: Db, now: Date): Promise<number> {
  const rows = await db
    .select({ id: clubs.id, youthWeek: clubs.youthWeek, youthWeekAt: clubs.youthWeekAt })
    .from(clubs)
    .where(and(activeClub(), isNotNull(clubs.youthSeededSeason)))
    .orderBy(asc(clubs.id));
  if (rows.length === 0) return 0;
  const week = await shortlistWeek(db);
  let done = 0;
  for (const row of rows) {
    if (!isDue(row, week, now)) continue;
    const ran = await db.transaction(async (transaction) =>
      clubWeek(transaction as unknown as Db, row.id, week, now),
    );
    if (ran) done++;
  }
  return done;
}

async function clubWeek(tx: Db, clubId: string, week: ShortlistWeek, now: Date): Promise<boolean> {
  const [club] = await tx.select().from(clubs).where(eq(clubs.id, clubId)).for("update");
  if (!club || club.deletedAt !== null || !isDue(club, week, now)) return false;

  const { season } = await seasonState(tx);
  const ages = await getSetting(tx, "youth.intakeAges");
  const maturity = await getSetting(tx, "youth.readyMaturity");
  const common = {
    ageMin: ages.min,
    ageMax: ages.max,
    potentialSd: await getSetting(tx, "youth.potentialSd"),
    readyMaturity: [maturity.min, maturity.max] as [number, number],
  };
  // Gençlerin gizli değerleri rastgele tohumla üretilir ve tohum saklanmaz.
  const rng = new Rng(randomBytes(16).toString("hex"));

  // --- Kadro dolar ---
  const fill = await getSetting(tx, "youth.fill");
  const maxPotential = await getSetting(tx, "youth.weeklyFillMaxPotential");
  const positions = (await youthPositions(tx))(clubId);
  const fillers: GeneratedPlayer[] = [];
  const missing = Math.min(YOUTH_SQUAD_MAX, fill.size) - positions.length;
  for (let i = 0; i < missing; i++) {
    const filler = cappedYouth(rng, maxPotential, {
      ...common,
      averagePotential: fill.averagePotential,
      wonderkidChance: 0,
      readyChance: fill.readyChance,
      have: positions,
    });
    fillers.push(filler);
    positions.push(filler.position);
  }
  if (fillers.length > 0) {
    await tx.insert(players).values(fillers.map((g) => youthRow(clubId, g, season, "filler")));
  }

  // --- Avcının önerileri --- Sezonluk gelişte sığmayan gençler geldikleri hafta boyunca kalır.
  await tx
    .delete(youthProspects)
    .where(
      and(
        eq(youthProspects.clubId, clubId),
        or(eq(youthProspects.weekly, true), ne(youthProspects.week, week.generation)),
      ),
    );
  const [scout] = await tx
    .select({ ability: scouts.ability })
    .from(scouts)
    .where(eq(scouts.clubId, clubId));
  const ability = club.isBot ? null : (scout?.ability ?? null);
  const found = generateYouthIntake(rng, {
    ...common,
    count: weeklyProspectCount(ability, await getSetting(tx, "youth.weeklyCount")),
    ...intakeQuality(ability, await getSetting(tx, "youth.weeklyQuality")),
    readyChance: readyChance(ability, await getSetting(tx, "youth.readyChance")),
    have: positions,
  });
  await addProspects(tx, clubId, found, { week: week.generation, weekly: true });

  await tx
    .update(clubs)
    .set({ youthWeek: week.generation, youthWeekAt: now })
    .where(eq(clubs.id, clubId));
  return true;
}

/** Potansiyeli sınırı aşmayan bir genç: aşan yeniden çekilir (değerleri birbiriyle tutarlı kalsın). */
function cappedYouth(
  rng: Rng,
  maxPotential: number,
  options: Omit<Parameters<typeof generateYouthIntake>[1], "count">,
): GeneratedPlayer {
  let lowest: GeneratedPlayer | null = null;
  for (let attempt = 0; attempt < 50; attempt++) {
    const [youth] = generateYouthIntake(rng, { ...options, count: 1 });
    if (youth!.potential <= maxPotential) return youth!;
    if (!lowest || youth!.potential < lowest.potential) lowest = youth!;
  }
  return lowest!;
}

/** Kulübün genç önerileri (shared `YouthProspects`; yalnızca sahibine, denetim rotada). */
export async function listProspects(
  db: Db,
  clubId: string,
  view: PotentialView,
  now: Date,
): Promise<YouthProspects> {
  const [club] = await db
    .select({ youthWeekAt: clubs.youthWeekAt })
    .from(clubs)
    .where(eq(clubs.id, clubId));
  if (!club) throw notFound("Kulüp");
  const week = await shortlistWeek(db);
  const [scout] = await db.select({ id: scouts.id }).from(scouts).where(eq(scouts.clubId, clubId));
  const rows = await db
    .select()
    .from(youthProspects)
    .where(eq(youthProspects.clubId, clubId))
    .orderBy(asc(youthProspects.weekly), asc(youthProspects.slot));
  return {
    clubId,
    prospects: rows.map((row) => ({
      player: rowToPublic(
        {
          ...row.data,
          id: row.id,
          clubId: null,
          rangeSeed: row.rangeSeed,
          shirtNumber: null,
          loanFromClubId: null,
          loanUntilSeason: null,
          injuredMatches: 0,
          injuredUntil: null,
          suspendedMatches: 0,
          yellowCards: 0,
          retiresAfterSeason: null,
          retiredSeason: null,
          bigMomentsUsed: 0,
        },
        view,
      ),
      fromSeasonIntake: !row.weekly,
    })),
    hasScout: scout !== undefined,
    refreshesAt: (
      week.weekEndsAt ?? new Date((club.youthWeekAt ?? now).getTime() + OFF_SEASON_MS)
    ).toISOString(),
  };
}

const youthFull = (message: string) =>
  new HttpError(409, "youth_full" satisfies (typeof ACCEPT_PROSPECT_ERROR_CODES)[number], message);

/**
 * Öneriyi PAF'a alır (haftalık sınır yok; Halit kararı, 2026-12-24). Kadro doluysa seçilen PAF
 * oyuncusu serbest bırakma kuralıyla (`releasePlayer`) ayrılır; yer varsa kimse bırakılmaz. Oyuncu
 * önerideki id ve aralık tohumuyla açılır: ekranda görülen potansiyel aralığı değişmez.
 */
export async function acceptProspect(
  db: Db,
  accept: { clubId: string; prospectId: string; releasePlayerId: string | null; now: Date },
): Promise<void> {
  const { clubId, prospectId, releasePlayerId, now } = accept;
  await db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx.execute(sql`select id from clubs where id = ${clubId} for update`);
    const [prospect] = await tx
      .delete(youthProspects)
      .where(and(eq(youthProspects.id, prospectId), eq(youthProspects.clubId, clubId)))
      .returning();
    if (!prospect) {
      throw new HttpError(404, "prospect_not_found", "Öneri artık yok; liste yenilenmiş olabilir");
    }
    const squad = await tx
      .select({ id: players.id })
      .from(players)
      .where(and(eq(players.clubId, clubId), eq(players.squad, "paf")));
    if (squad.length >= YOUTH_SQUAD_MAX) {
      if (releasePlayerId === null) throw youthFull("PAF kadrosu dolu; yerine gidecek genci seç");
      if (!squad.some((p) => p.id === releasePlayerId)) throw notFound("Oyuncu");
      await releasePlayer(tx, clubId, releasePlayerId, now);
    }
    const { season } = await seasonState(tx);
    const { data } = prospect;
    await tx.insert(players).values({
      ...youthRow(clubId, data, season, prospect.weekly ? "weekly" : "scouted"),
      id: prospect.id,
      attributeProgress: data.attributeProgress,
      rangeSeed: prospect.rangeSeed,
    });
  });
}
