import { randomBytes } from "node:crypto";
import { Rng } from "@kagz/engine";
import type { ClubCoach, CoachShortlist, SIGN_COACH_ERROR_CODES } from "@kagz/shared";
import { and, asc, eq, isNotNull, isNull, ne, notExists, or, sql } from "drizzle-orm";
import { activeClub } from "../db/active-clubs";
import type { Db } from "../db/client";
import { clubs, coaches, staffCandidates, staffShortlists } from "../db/schema";
import {
  coachAverage,
  coachBaseAverage,
  coachBasePrice,
  coachLevel,
  coachSalary,
  generateCoachAtLevel,
  shortlistLevel,
} from "../domain/coaches";
import { HttpError } from "../http/errors";
import { getSetting } from "../settings/service";
import { clubCoach, coachName, releaseCoach, toCoachPublic, type CoachRow } from "./coaches";
import { seasonState } from "./contracts";
import { scoutNetworkEffect } from "./facilities";
import { addTransaction, auctionFinance } from "./finance";
import { clubStrengths } from "./service";
import {
  SHORTLIST_LOCK,
  shortlistRefreshesAt,
  shortlistStale,
  shortlistWeek,
  type ShortlistWeek,
} from "./shortlist";

/**
 * Antrenörle doğrudan anlaşma (Halit kararı, 2026-12-04; GAME_DESIGN › Antrenör › Doğrudan anlaşma
 * ve antrenör scout'u). Açık artırma yok: kulübün scout'u her hafta yalnızca o kulübe özel bir
 * aday listesi getirir, menajer beğendiğiyle sabit maaş ve imza ücretiyle anlaşır.
 *
 * - Adayların genel seviyesi kulübün ilk 11 gücünün lig ortalamasına göre farkından gelir, scout ağı
 *   tesisi aday sayısını ve kaymasını belirler (`coach.shortlist`, `facility.scoutNetwork`).
 * - Serbest antrenörler (kovulan, yerine yenisi gelen, sözleşmesi biten; Hamıbıra kararı,
 *   2026-12-04) seviyesi uyan kulübün listesine yeni aday yerine çıkar: aynı anda tek listede,
 *   ayrıldığı kulübünkinde değil.
 * - Liste haftada bir yenilenir (`league/shortlist.ts`); haftada en fazla bir imza.
 * - Bot kulüpler antrenörsüz kalınca maç günü işi aynı yolla kendi gücünde bir antrenör tutar.
 */

type CandidateRow = typeof staffCandidates.$inferSelect;
type ShortlistRow = typeof staffShortlists.$inferSelect;

const mean = (values: readonly number[]) => values.reduce((s, v) => s + v, 0) / values.length;
const lockClub = (tx: Db, clubId: string) =>
  tx.execute(sql`select id from clubs where id = ${clubId} for update`);
const isCoachList = (clubId: string) =>
  and(eq(staffCandidates.clubId, clubId), eq(staffCandidates.kind, "coach"));

/**
 * Kulübe `count` antrenör adayı seçer: her aday için seviye (ilk 11 gücü + scout ağı kayması + şans
 * payı) belirlenir; özellik ortalaması o seviyeye yakın bir serbest antrenör varsa o, yoksa o
 * seviyede yeni bir antrenör (kulüpsüz) gelir. `SHORTLIST_LOCK` altında çağrılır.
 */
async function draftCoaches(
  tx: Db,
  clubId: string,
  count: number,
  shift: number,
  rng: Rng,
): Promise<CoachRow[]> {
  if (count <= 0) return [];
  const rules = await getSetting(tx, "coach.shortlist");
  const generator = await getSetting(tx, "coach.generator");
  const strengths = await clubStrengths(tx);
  const average = strengths.size > 0 ? mean([...strengths.values()]) : null;
  const base = shortlistLevel(strengths.get(clubId) ?? null, average, rules, shift);
  const baseAverage = coachBaseAverage(generator);
  const free = await tx
    .select()
    .from(coaches)
    .where(
      and(
        isNull(coaches.clubId),
        isNotNull(coaches.freeSinceSeason),
        or(isNull(coaches.lastClubId), ne(coaches.lastClubId, clubId)),
        notExists(
          tx
            .select({ id: staffCandidates.id })
            .from(staffCandidates)
            .where(eq(staffCandidates.coachId, coaches.id)),
        ),
      ),
    )
    .orderBy(asc(coaches.id));

  const out: CoachRow[] = [];
  for (let i = 0; i < count; i++) {
    const level = base + coachLevel(rng, rules.jitter);
    const target = baseAverage + level;
    const fits = free.filter(
      (c) => Math.abs(coachAverage(c.attributes) - target) <= rules.freeAgentTolerance,
    );
    if (fits.length > 0) {
      const pick = fits[rng.int(0, fits.length - 1)]!;
      free.splice(free.indexOf(pick), 1);
      out.push(pick);
      continue;
    }
    const [created] = await tx
      .insert(coaches)
      .values(generateCoachAtLevel(rng, generator, level))
      .returning();
    out.push(created!);
  }
  return out;
}

/**
 * Kulübün bu haftaki listesi; yoksa ya da eskidiyse yenisini üretir (eski adaylar listeyle gider:
 * yeni üretilmiş olanların kaydı silinir, serbest antrenörler serbest kalır). Kulüp satırı
 * kilitliyken çağrılır.
 */
async function ensureShortlist(
  tx: Db,
  clubId: string,
  now: Date,
): Promise<{ row: ShortlistRow; week: ShortlistWeek }> {
  const week = await shortlistWeek(tx);
  const [current] = await tx
    .select()
    .from(staffShortlists)
    .where(and(eq(staffShortlists.clubId, clubId), eq(staffShortlists.kind, "coach")));
  if (current && !shortlistStale(current, week, now)) return { row: current, week };

  await tx.execute(sql`select pg_advisory_xact_lock(${SHORTLIST_LOCK})`);
  await tx.delete(staffCandidates).where(isCoachList(clubId));
  // Hiçbir listede kalmayan, hiç imzalanmamış adaylar ligden ayrılır.
  await tx
    .delete(coaches)
    .where(
      and(
        isNull(coaches.clubId),
        isNull(coaches.freeSinceSeason),
        notExists(
          tx
            .select({ id: staffCandidates.id })
            .from(staffCandidates)
            .where(eq(staffCandidates.coachId, coaches.id)),
        ),
      ),
    );

  const network = await scoutNetworkEffect(tx, clubId);
  const rng = new Rng(randomBytes(16).toString("hex"));
  const drafted = await draftCoaches(tx, clubId, network.candidates, network.levelShift, rng);
  const salaryRule = await getSetting(tx, "coach.salary");
  const multiple = await getSetting(tx, "coach.basePriceMultiple");
  if (drafted.length > 0) {
    await tx.insert(staffCandidates).values(
      drafted.map((coach, slot) => {
        const salary = coachSalary(coach.attributes, salaryRule);
        return {
          clubId,
          kind: "coach" as const,
          slot,
          coachId: coach.id,
          salary,
          signingFee: coachBasePrice(salary, multiple),
        };
      }),
    );
  }
  const fresh = { generation: week.generation, generatedAt: now, signedAt: null };
  const [row] = await tx
    .insert(staffShortlists)
    .values({ clubId, kind: "coach", ...fresh })
    .onConflictDoUpdate({ target: [staffShortlists.clubId, staffShortlists.kind], set: fresh })
    .returning();
  return { row: row!, week };
}

async function candidatesOf(
  tx: Db,
  clubId: string,
): Promise<{ candidate: CandidateRow; coach: CoachRow }[]> {
  return tx
    .select({ candidate: staffCandidates, coach: coaches })
    .from(staffCandidates)
    .innerJoin(coaches, eq(coaches.id, staffCandidates.coachId))
    .where(isCoachList(clubId))
    .orderBy(asc(staffCandidates.slot));
}

/** Mevcut antrenörün tazminatı (kovma kuralı); antrenör yoksa null. */
const replaceCostOf = (club: ClubCoach) => (club.coach ? (club.contract?.fireCost ?? 0) : null);

/**
 * Kulübün haftalık antrenör aday listesi (shared `CoachShortlist`; yalnızca sahibine, denetim
 * rotada). Liste yoksa ya da eskidiyse şimdi üretilir.
 */
export async function coachShortlist(db: Db, clubId: string, now: Date): Promise<CoachShortlist> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await lockClub(tx, clubId);
    const { row, week } = await ensureShortlist(tx, clubId, now);
    const rows = await candidatesOf(tx, clubId);
    return {
      clubId,
      candidates: rows.map(({ candidate, coach }) => ({
        id: candidate.id,
        coach: toCoachPublic(coach),
        salary: candidate.salary,
        signingFee: candidate.signingFee,
      })),
      refreshesAt: shortlistRefreshesAt(row, week).toISOString(),
      signedThisWeek: row.signedAt !== null,
      replaceCost: replaceCostOf(await clubCoach(tx, clubId)),
      available: (await auctionFinance(tx, clubId)).available,
      serverTime: now.toISOString(),
    };
  });
}

const signError = (code: (typeof SIGN_COACH_ERROR_CODES)[number], message: string) =>
  new HttpError(409, code, message);

/** Sözleşmenin ilk sezonu: sezon sürüyorsa bu sezon, bittiyse (sezonlar arası) sıradaki. */
const firstSeason = (state: { season: number; ended: boolean }) =>
  state.ended ? state.season + 1 : state.season;

/**
 * Listeden bir adayla anlaş (GAME_DESIGN › Antrenör › Doğrudan anlaşma): imza ücreti
 * (`transferPurchase`) ve varsa eski antrenörün tazminatı (`releaseCompensation`) kullanılabilir
 * bütçeden hemen düşer; eski antrenör serbest kalır. Maaş, oyuncu maaşlarıyla (ve açık artırmada
 * önde olunan oyuncuların maaşlarıyla) birlikte maaş tavanını geçemez. Haftada en fazla bir imza.
 * İşlem kaydı yok (oyun işlemi; sözleşme `SignCoachBodySchema`).
 */
export async function signCoach(
  db: Db,
  signing: { clubId: string; candidateId: string; contractSeasons: number; now: Date },
): Promise<ClubCoach> {
  const { clubId, candidateId, contractSeasons, now } = signing;
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await lockClub(tx, clubId);
    const { row } = await ensureShortlist(tx, clubId, now);
    const found = (await candidatesOf(tx, clubId)).find((r) => r.candidate.id === candidateId);
    if (!found) {
      throw new HttpError(
        404,
        "candidate_not_found",
        "Aday listede yok; liste yenilenmiş olabilir",
      );
    }
    if (row.signedAt) {
      throw signError("already_signed_this_week", "Bu hafta zaten bir antrenör imzaladın");
    }
    const { candidate, coach } = found;
    const current = await clubCoach(tx, clubId);
    const replaceCost = replaceCostOf(current) ?? 0;
    const finance = await auctionFinance(tx, clubId);
    if (candidate.signingFee + replaceCost > finance.available) {
      throw signError(
        "insufficient_funds",
        replaceCost > 0
          ? "Kullanılabilir bütçe imza ücretine ve mevcut antrenörün tazminatına yetmiyor"
          : "Kullanılabilir bütçe imza ücretine yetmiyor",
      );
    }
    if (finance.wageTotal + finance.leadingWages + candidate.salary > finance.wageCap) {
      throw signError("wage_cap_exceeded", "Antrenörün maaşıyla maaş tavanı aşılıyor");
    }

    const state = await seasonState(tx);
    if (current.coach) {
      const [old] = await tx.select().from(coaches).where(eq(coaches.id, current.coach.id));
      await releaseCoach(tx, old!, { cost: replaceCost, season: state.season, now });
    }
    await tx
      .update(coaches)
      .set({
        clubId,
        salary: candidate.salary,
        contractUntilSeason: firstSeason(state) + contractSeasons - 1,
        freeSinceSeason: null,
        lastClubId: null,
      })
      .where(eq(coaches.id, coach.id));
    await addTransaction(tx, {
      clubId,
      amount: -candidate.signingFee,
      kind: "transferPurchase",
      description: `Antrenör imza ücreti: ${coachName(coach)}`,
      season: state.season,
      reference: coach.id,
      at: now,
    });
    await tx.delete(staffCandidates).where(eq(staffCandidates.id, candidate.id));
    await tx
      .update(staffShortlists)
      .set({ signedAt: now })
      .where(and(eq(staffShortlists.clubId, clubId), eq(staffShortlists.kind, "coach")));
    return clubCoach(tx, clubId);
  });
}

/**
 * Bot kulüpler antrenörünü kendiliğinden tutar (GAME_DESIGN: "ayrıntısı sunucuda belirlenir";
 * Hamıbıra kararı, 2026-12-04): antrenörü olmayan bota (yeni kurulan, sözleşmesi biten,
 * emekli olan) aday listesindeki yolla kendi gücünde bir antrenör gelir; sözleşme
 * `coach.contractSeasons` aralığında rastgele, imza ücreti yok, maaşı her kulüp gibi haftalık
 * ödenir. Maç günü işi her çalışmada çağırır; tutulan antrenör sayısını döner.
 */
export async function ensureBotCoaches(db: Db): Promise<number> {
  const missing = await db
    .select({ id: clubs.id })
    .from(clubs)
    .where(
      and(
        eq(clubs.isBot, true),
        activeClub(),
        notExists(db.select({ id: coaches.id }).from(coaches).where(eq(coaches.clubId, clubs.id))),
      ),
    )
    .orderBy(asc(clubs.id));
  let hired = 0;
  for (const { id } of missing) {
    await db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      await lockClub(tx, id);
      const [has] = await tx.select({ id: coaches.id }).from(coaches).where(eq(coaches.clubId, id));
      if (has) return;
      await tx.execute(sql`select pg_advisory_xact_lock(${SHORTLIST_LOCK})`);
      const rng = new Rng(randomBytes(16).toString("hex"));
      const network = await scoutNetworkEffect(tx, id);
      const [coach] = await draftCoaches(tx, id, 1, network.levelShift, rng);
      if (!coach) return;
      const seasons = await getSetting(tx, "coach.contractSeasons");
      const length = rng.int(Math.min(seasons.min, seasons.max), seasons.max);
      await tx
        .update(coaches)
        .set({
          clubId: id,
          salary: coachSalary(coach.attributes, await getSetting(tx, "coach.salary")),
          contractUntilSeason: firstSeason(await seasonState(tx)) + length - 1,
          freeSinceSeason: null,
          lastClubId: null,
        })
        .where(eq(coaches.id, coach.id));
      hired++;
    });
  }
  return hired;
}
