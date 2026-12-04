import { randomBytes } from "node:crypto";
import { Rng } from "@kagz/engine";
import type { ClubScout, ScoutShortlist, SIGN_SCOUT_ERROR_CODES } from "@kagz/shared";
import { and, asc, eq, isNotNull, isNull, ne, notExists, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { scouts, staffCandidates, staffShortlists } from "../db/schema";
import {
  generateScoutAtAbility,
  scoutBasePrice,
  scoutSalary,
  scoutTargetAbility,
} from "../domain/scouts";
import { HttpError } from "../http/errors";
import { getSetting } from "../settings/service";
import { seasonState } from "./contracts";
import { scoutNetworkEffect } from "./facilities";
import { addTransaction, auctionFinance } from "./finance";
import {
  clubScout,
  dismissScout,
  outlookOf,
  scoutName,
  toScoutPublic,
  type ScoutRow,
} from "./scouts";
import { clubStrengths } from "./service";
import {
  SHORTLIST_LOCK,
  shortlistRefreshesAt,
  shortlistStale,
  shortlistWeek,
  type ShortlistWeek,
} from "./shortlist";

/**
 * Genç yetenek avcısıyla doğrudan anlaşma (Halit kararı, 2026-12-04; GAME_DESIGN › PAF takım ve
 * altyapı › Genç yetenek avcısı). Açık artırma yok; kurallar antrenörünkiyle aynı
 * (`coach-shortlist.ts`): kulübe her hafta kendine özel bir aday listesi gelir, menajer
 * beğendiğiyle sabit maaş ve imza ücretiyle anlaşır.
 *
 * - Adayların yeteneği kulübün ilk 11 gücünün lig ortalamasından farkına göre belirlenir, scout ağı
 *   tesisi aday sayısını ve yetenek kaymasını belirler (`scout.shortlist`, `facility.scoutNetwork`).
 * - Serbest avcılar (gönderilen, yerine yenisi gelen, sözleşmesi biten) yeteneği uyan kulübün
 *   listesine yeni aday yerine çıkar: aynı anda tek listede, ayrıldığı kulübünkinde değil.
 * - Liste haftada bir yenilenir (`league/shortlist.ts`); haftada en fazla bir imza. Antrenör ve
 *   avcı listeleri ayrıdır (`staff_shortlists.kind`).
 * - Bot kulüpler avcı tutmaz: gençleri en zayıf seviyede gelir (GAME_DESIGN).
 */

type CandidateRow = typeof staffCandidates.$inferSelect;
type ShortlistRow = typeof staffShortlists.$inferSelect;

const mean = (values: readonly number[]) => values.reduce((s, v) => s + v, 0) / values.length;
const lockClub = (tx: Db, clubId: string) =>
  tx.execute(sql`select id from clubs where id = ${clubId} for update`);
const isScoutList = (clubId: string) =>
  and(eq(staffCandidates.clubId, clubId), eq(staffCandidates.kind, "scout"));
const notListed = (tx: Db) =>
  notExists(
    tx
      .select({ id: staffCandidates.id })
      .from(staffCandidates)
      .where(eq(staffCandidates.scoutId, scouts.id)),
  );

/**
 * Kulübe `count` avcı adayı seçer: her aday için hedef yetenek belirlenir; yeteneği hedefe yakın bir
 * serbest avcı varsa o, yoksa o yetenekte yeni bir avcı (kulüpsüz) gelir. `SHORTLIST_LOCK` altında
 * çağrılır.
 */
async function draftScouts(
  tx: Db,
  clubId: string,
  count: number,
  shift: number,
  rng: Rng,
): Promise<ScoutRow[]> {
  if (count <= 0) return [];
  const rules = await getSetting(tx, "scout.shortlist");
  const generator = await getSetting(tx, "scout.generator");
  const strengths = await clubStrengths(tx);
  const average = strengths.size > 0 ? mean([...strengths.values()]) : null;
  const strength = strengths.get(clubId) ?? null;
  const free = await tx
    .select()
    .from(scouts)
    .where(
      and(
        isNull(scouts.clubId),
        isNotNull(scouts.freeSinceSeason),
        or(isNull(scouts.lastClubId), ne(scouts.lastClubId, clubId)),
        notListed(tx),
      ),
    )
    .orderBy(asc(scouts.id));

  const out: ScoutRow[] = [];
  for (let i = 0; i < count; i++) {
    const target = scoutTargetAbility(rng, strength, average, rules, shift);
    const fits = free.filter((s) => Math.abs(s.ability - target) <= rules.freeAgentTolerance);
    if (fits.length > 0) {
      const pick = fits[rng.int(0, fits.length - 1)]!;
      free.splice(free.indexOf(pick), 1);
      out.push(pick);
      continue;
    }
    const [created] = await tx
      .insert(scouts)
      .values(generateScoutAtAbility(rng, generator, target))
      .returning();
    out.push(created!);
  }
  return out;
}

/**
 * Kulübün bu haftaki avcı listesi; yoksa ya da eskidiyse yenisini üretir (eski adaylar listeyle
 * gider: hiç imzalanmamış olanların kaydı silinir, serbest avcılar serbest kalır). Kulüp satırı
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
    .where(and(eq(staffShortlists.clubId, clubId), eq(staffShortlists.kind, "scout")));
  if (current && !shortlistStale(current, week, now)) return { row: current, week };

  await tx.execute(sql`select pg_advisory_xact_lock(${SHORTLIST_LOCK})`);
  await tx.delete(staffCandidates).where(isScoutList(clubId));
  // Hiçbir listede kalmayan, hiç imzalanmamış adaylar ligden ayrılır.
  await tx
    .delete(scouts)
    .where(and(isNull(scouts.clubId), isNull(scouts.freeSinceSeason), notListed(tx)));

  const network = await scoutNetworkEffect(tx, clubId);
  const rng = new Rng(randomBytes(16).toString("hex"));
  const drafted = await draftScouts(tx, clubId, network.candidates, network.levelShift, rng);
  const salaryRule = await getSetting(tx, "scout.salary");
  const multiple = await getSetting(tx, "scout.basePriceMultiple");
  if (drafted.length > 0) {
    await tx.insert(staffCandidates).values(
      drafted.map((scout, slot) => {
        const salary = scoutSalary(scout.ability, salaryRule);
        return {
          clubId,
          kind: "scout" as const,
          slot,
          scoutId: scout.id,
          salary,
          signingFee: scoutBasePrice(salary, multiple),
        };
      }),
    );
  }
  const fresh = { generation: week.generation, generatedAt: now, signedAt: null };
  const [row] = await tx
    .insert(staffShortlists)
    .values({ clubId, kind: "scout", ...fresh })
    .onConflictDoUpdate({ target: [staffShortlists.clubId, staffShortlists.kind], set: fresh })
    .returning();
  return { row: row!, week };
}

async function candidatesOf(
  tx: Db,
  clubId: string,
): Promise<{ candidate: CandidateRow; scout: ScoutRow }[]> {
  return tx
    .select({ candidate: staffCandidates, scout: scouts })
    .from(staffCandidates)
    .innerJoin(scouts, eq(scouts.id, staffCandidates.scoutId))
    .where(isScoutList(clubId))
    .orderBy(asc(staffCandidates.slot));
}

/** Mevcut avcının tazminatı (gönderme kuralı); avcı yoksa null. */
const replaceCostOf = (club: ClubScout) => (club.scout ? (club.contract?.fireCost ?? 0) : null);

/**
 * Kulübün haftalık avcı aday listesi (shared `ScoutShortlist`; yalnızca sahibine, denetim rotada).
 * Liste yoksa ya da eskidiyse şimdi üretilir. Her adayla gelecek gençlerin beklenen kalitesi de döner.
 */
export async function scoutShortlist(db: Db, clubId: string, now: Date): Promise<ScoutShortlist> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await lockClub(tx, clubId);
    const { row, week } = await ensureShortlist(tx, clubId, now);
    const rows = await candidatesOf(tx, clubId);
    const candidates = [];
    for (const { candidate, scout } of rows) {
      candidates.push({
        id: candidate.id,
        scout: toScoutPublic(scout),
        salary: candidate.salary,
        signingFee: candidate.signingFee,
        outlook: await outlookOf(tx, clubId, scout.ability),
      });
    }
    return {
      clubId,
      candidates,
      refreshesAt: shortlistRefreshesAt(row, week).toISOString(),
      signedThisWeek: row.signedAt !== null,
      replaceCost: replaceCostOf(await clubScout(tx, clubId)),
      available: (await auctionFinance(tx, clubId)).available,
      serverTime: now.toISOString(),
    };
  });
}

const signError = (code: (typeof SIGN_SCOUT_ERROR_CODES)[number], message: string) =>
  new HttpError(409, code, message);

/** Sözleşmenin ilk sezonu: sezon sürüyorsa bu sezon, bittiyse (sezonlar arası) sıradaki. */
const firstSeason = (state: { season: number; ended: boolean }) =>
  state.ended ? state.season + 1 : state.season;

/**
 * Listeden bir avcıyla anlaş: imza ücreti (`transferPurchase`) ve varsa eski avcının tazminatı
 * (`releaseCompensation`) kullanılabilir bütçeden hemen düşer; eski avcı serbest kalır. Maaş, oyuncu
 * maaşlarıyla (ve açık artırmada önde olunan oyuncuların maaşlarıyla) birlikte maaş tavanını
 * geçemez (antrenör imzasıyla aynı). Haftada en fazla bir imza. İşlem kaydı yok (oyun işlemi).
 */
export async function signScout(
  db: Db,
  signing: { clubId: string; candidateId: string; contractSeasons: number; now: Date },
): Promise<ClubScout> {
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
      throw signError("already_signed_this_week", "Bu hafta zaten bir avcı imzaladın");
    }
    const { candidate, scout } = found;
    const current = await clubScout(tx, clubId);
    const replaceCost = replaceCostOf(current) ?? 0;
    const finance = await auctionFinance(tx, clubId);
    if (candidate.signingFee + replaceCost > finance.available) {
      throw signError(
        "insufficient_funds",
        replaceCost > 0
          ? "Kullanılabilir bütçe imza ücretine ve mevcut avcının tazminatına yetmiyor"
          : "Kullanılabilir bütçe imza ücretine yetmiyor",
      );
    }
    if (finance.wageTotal + finance.leadingWages + candidate.salary > finance.wageCap) {
      throw signError("wage_cap_exceeded", "Avcının maaşıyla maaş tavanı aşılıyor");
    }

    const state = await seasonState(tx);
    if (current.scout) {
      const [old] = await tx.select().from(scouts).where(eq(scouts.id, current.scout.id));
      await dismissScout(tx, old!, { cost: replaceCost, season: state.season, now });
    }
    await tx
      .update(scouts)
      .set({
        clubId,
        salary: candidate.salary,
        contractUntilSeason: firstSeason(state) + contractSeasons - 1,
        freeSinceSeason: null,
        lastClubId: null,
      })
      .where(eq(scouts.id, scout.id));
    await addTransaction(tx, {
      clubId,
      amount: -candidate.signingFee,
      kind: "transferPurchase",
      description: `Yetenek avcısı imza ücreti: ${scoutName(scout)}`,
      season: state.season,
      reference: scout.id,
      at: now,
    });
    await tx.delete(staffCandidates).where(eq(staffCandidates.id, candidate.id));
    await tx
      .update(staffShortlists)
      .set({ signedAt: now })
      .where(and(eq(staffShortlists.clubId, clubId), eq(staffShortlists.kind, "scout")));
    return clubScout(tx, clubId);
  });
}
