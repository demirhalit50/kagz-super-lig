import { randomBytes } from "node:crypto";
import { Rng } from "@kagz/engine";
import type { AnalystShortlist, ClubAnalyst, SIGN_ANALYST_ERROR_CODES } from "@kagz/shared";
import { and, asc, eq, isNotNull, isNull, ne, notExists, or, sql } from "drizzle-orm";
import { activeClub } from "../db/active-clubs";
import type { Db } from "../db/client";
import { analysts, clubs, staffCandidates, staffShortlists } from "../db/schema";
import {
  analystAverage,
  analystBaseAverage,
  analystSalary,
  analystSigningFee,
  generateAnalystAtLevel,
} from "../domain/analysts";
import { coachLevel, shortlistLevel } from "../domain/coaches";
import { HttpError } from "../http/errors";
import { getSetting } from "../settings/service";
import {
  analystName,
  clubAnalyst,
  dismissAnalyst,
  toAnalystPublic,
  type AnalystRow,
} from "./analysts";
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
 * Analistle doğrudan anlaşma (Halit kararı, 2026-12-06; GAME_DESIGN › Analist › Kiralama).
 * Antrenörle aynı kurallar (`coach-shortlist.ts`): kulübe her hafta kendine özel ayrı bir analist
 * aday listesi gelir; adayların genel seviyesi ilk 11 gücüne, sayısı ve kayması scout ağına göre;
 * serbest analistler seviyesi uyan kulübün listesine çıkar; haftada en fazla bir imza. Bot kulüpler
 * analistsiz kalınca maç günü işi aynı yolla kendi gücünde bir analist tutar.
 */

type CandidateRow = typeof staffCandidates.$inferSelect;
type ShortlistRow = typeof staffShortlists.$inferSelect;

const mean = (values: readonly number[]) => values.reduce((s, v) => s + v, 0) / values.length;
const lockClub = (tx: Db, clubId: string) =>
  tx.execute(sql`select id from clubs where id = ${clubId} for update`);
const isAnalystList = (clubId: string) =>
  and(eq(staffCandidates.clubId, clubId), eq(staffCandidates.kind, "analyst"));

/**
 * Kulübe `count` analist adayı seçer: her aday için seviye (ilk 11 gücü + scout ağı kayması + şans
 * payı) belirlenir; özellik ortalaması o seviyeye yakın bir serbest analist varsa o, yoksa o
 * seviyede yeni bir analist (kulüpsüz) gelir. `SHORTLIST_LOCK` altında çağrılır.
 */
async function draftAnalysts(
  tx: Db,
  clubId: string,
  count: number,
  shift: number,
  rng: Rng,
): Promise<AnalystRow[]> {
  if (count <= 0) return [];
  const rules = await getSetting(tx, "analyst.shortlist");
  const generator = await getSetting(tx, "analyst.generator");
  const strengths = await clubStrengths(tx);
  const average = strengths.size > 0 ? mean([...strengths.values()]) : null;
  const base = shortlistLevel(strengths.get(clubId) ?? null, average, rules, shift);
  const baseAverage = analystBaseAverage(generator);
  const free = await tx
    .select()
    .from(analysts)
    .where(
      and(
        isNull(analysts.clubId),
        isNotNull(analysts.freeSinceSeason),
        or(isNull(analysts.lastClubId), ne(analysts.lastClubId, clubId)),
        notExists(
          tx
            .select({ id: staffCandidates.id })
            .from(staffCandidates)
            .where(eq(staffCandidates.analystId, analysts.id)),
        ),
      ),
    )
    .orderBy(asc(analysts.id));

  const out: AnalystRow[] = [];
  for (let i = 0; i < count; i++) {
    const level = base + coachLevel(rng, rules.jitter);
    const target = baseAverage + level;
    const fits = free.filter(
      (c) => Math.abs(analystAverage(c.attributes) - target) <= rules.freeAgentTolerance,
    );
    if (fits.length > 0) {
      const pick = fits[rng.int(0, fits.length - 1)]!;
      free.splice(free.indexOf(pick), 1);
      out.push(pick);
      continue;
    }
    const [created] = await tx
      .insert(analysts)
      .values(generateAnalystAtLevel(rng, generator, level))
      .returning();
    out.push(created!);
  }
  return out;
}

/**
 * Kulübün bu haftaki listesi; yoksa ya da eskidiyse yenisini üretir (eski adaylar listeyle gider:
 * yeni üretilmiş olanların kaydı silinir, serbest analistler serbest kalır). Kulüp satırı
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
    .where(and(eq(staffShortlists.clubId, clubId), eq(staffShortlists.kind, "analyst")));
  if (current && !shortlistStale(current, week, now)) return { row: current, week };

  await tx.execute(sql`select pg_advisory_xact_lock(${SHORTLIST_LOCK})`);
  await tx.delete(staffCandidates).where(isAnalystList(clubId));
  // Hiçbir listede kalmayan, hiç imzalanmamış adaylar ligden ayrılır.
  await tx
    .delete(analysts)
    .where(
      and(
        isNull(analysts.clubId),
        isNull(analysts.freeSinceSeason),
        notExists(
          tx
            .select({ id: staffCandidates.id })
            .from(staffCandidates)
            .where(eq(staffCandidates.analystId, analysts.id)),
        ),
      ),
    );

  const network = await scoutNetworkEffect(tx, clubId);
  const rng = new Rng(randomBytes(16).toString("hex"));
  const drafted = await draftAnalysts(tx, clubId, network.candidates, network.levelShift, rng);
  const salaryRule = await getSetting(tx, "analyst.salary");
  const multiple = await getSetting(tx, "analyst.basePriceMultiple");
  if (drafted.length > 0) {
    await tx.insert(staffCandidates).values(
      drafted.map((analyst, slot) => {
        const salary = analystSalary(analyst.attributes, salaryRule);
        return {
          clubId,
          kind: "analyst" as const,
          slot,
          analystId: analyst.id,
          salary,
          signingFee: analystSigningFee(salary, multiple),
        };
      }),
    );
  }
  const fresh = { generation: week.generation, generatedAt: now, signedAt: null };
  const [row] = await tx
    .insert(staffShortlists)
    .values({ clubId, kind: "analyst", ...fresh })
    .onConflictDoUpdate({ target: [staffShortlists.clubId, staffShortlists.kind], set: fresh })
    .returning();
  return { row: row!, week };
}

async function candidatesOf(
  tx: Db,
  clubId: string,
): Promise<{ candidate: CandidateRow; analyst: AnalystRow }[]> {
  return tx
    .select({ candidate: staffCandidates, analyst: analysts })
    .from(staffCandidates)
    .innerJoin(analysts, eq(analysts.id, staffCandidates.analystId))
    .where(isAnalystList(clubId))
    .orderBy(asc(staffCandidates.slot));
}

/** Mevcut analistin tazminatı (kovma kuralı); analist yoksa null. */
const replaceCostOf = (club: ClubAnalyst) => (club.analyst ? (club.contract?.fireCost ?? 0) : null);

/**
 * Kulübün haftalık analist aday listesi (shared `AnalystShortlist`; yalnızca sahibine, denetim
 * rotada). Liste yoksa ya da eskidiyse şimdi üretilir.
 */
export async function analystShortlist(
  db: Db,
  clubId: string,
  now: Date,
): Promise<AnalystShortlist> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await lockClub(tx, clubId);
    const { row, week } = await ensureShortlist(tx, clubId, now);
    const rows = await candidatesOf(tx, clubId);
    return {
      clubId,
      candidates: rows.map(({ candidate, analyst }) => ({
        id: candidate.id,
        analyst: toAnalystPublic(analyst),
        salary: candidate.salary,
        signingFee: candidate.signingFee,
      })),
      refreshesAt: shortlistRefreshesAt(row, week).toISOString(),
      signedThisWeek: row.signedAt !== null,
      replaceCost: replaceCostOf(await clubAnalyst(tx, clubId)),
      available: (await auctionFinance(tx, clubId)).available,
      serverTime: now.toISOString(),
    };
  });
}

const signError = (code: (typeof SIGN_ANALYST_ERROR_CODES)[number], message: string) =>
  new HttpError(409, code, message);

/** Sözleşmenin ilk sezonu: sezon sürüyorsa bu sezon, bittiyse (sezonlar arası) sıradaki. */
const firstSeason = (state: { season: number; ended: boolean }) =>
  state.ended ? state.season + 1 : state.season;

/**
 * Listeden bir adayla anlaş (GAME_DESIGN › Analist › Kiralama): imza ücreti
 * (`transferPurchase`) ve varsa eski analistin tazminatı (`releaseCompensation`) kullanılabilir
 * bütçeden hemen düşer; eski analist serbest kalır. Maaş, oyuncu maaşlarıyla (ve açık artırmada
 * önde olunan oyuncuların maaşlarıyla) birlikte maaş tavanını geçemez. Haftada en fazla bir imza.
 * İşlem kaydı yok (oyun işlemi; sözleşme `SignAnalystBodySchema`).
 */
export async function signAnalyst(
  db: Db,
  signing: { clubId: string; candidateId: string; contractSeasons: number; now: Date },
): Promise<ClubAnalyst> {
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
      throw signError("already_signed_this_week", "Bu hafta zaten bir analist imzaladın");
    }
    const { candidate, analyst } = found;
    const current = await clubAnalyst(tx, clubId);
    const replaceCost = replaceCostOf(current) ?? 0;
    const finance = await auctionFinance(tx, clubId);
    if (candidate.signingFee + replaceCost > finance.available) {
      throw signError(
        "insufficient_funds",
        replaceCost > 0
          ? "Kullanılabilir bütçe imza ücretine ve mevcut analistin tazminatına yetmiyor"
          : "Kullanılabilir bütçe imza ücretine yetmiyor",
      );
    }
    if (finance.wageTotal + finance.leadingWages + candidate.salary > finance.wageCap) {
      throw signError("wage_cap_exceeded", "Analistin maaşıyla maaş tavanı aşılıyor");
    }

    const state = await seasonState(tx);
    if (current.analyst) {
      const [old] = await tx.select().from(analysts).where(eq(analysts.id, current.analyst.id));
      await dismissAnalyst(tx, old!, { cost: replaceCost, season: state.season, now });
    }
    await tx
      .update(analysts)
      .set({
        clubId,
        salary: candidate.salary,
        contractUntilSeason: firstSeason(state) + contractSeasons - 1,
        freeSinceSeason: null,
        lastClubId: null,
      })
      .where(eq(analysts.id, analyst.id));
    await addTransaction(tx, {
      clubId,
      amount: -candidate.signingFee,
      kind: "transferPurchase",
      description: `Analist imza ücreti: ${analystName(analyst)}`,
      season: state.season,
      reference: analyst.id,
      at: now,
    });
    await tx.delete(staffCandidates).where(eq(staffCandidates.id, candidate.id));
    await tx
      .update(staffShortlists)
      .set({ signedAt: now })
      .where(and(eq(staffShortlists.clubId, clubId), eq(staffShortlists.kind, "analyst")));
    return clubAnalyst(tx, clubId);
  });
}

/**
 * Bot kulüpler analistini kendiliğinden tutar (GAME_DESIGN › Analist; antrenörle aynı yol):
 * analisti olmayan bota (yeni kurulan, sözleşmesi biten,
 * emekli olan) aday listesindeki yolla kendi gücünde bir analist gelir; sözleşme
 * `analyst.contractSeasons` aralığında rastgele, imza ücreti yok, maaşı her kulüp gibi haftalık
 * ödenir. Maç günü işi her çalışmada çağırır; tutulan analist sayısını döner.
 */
export async function ensureBotAnalysts(db: Db): Promise<number> {
  const missing = await db
    .select({ id: clubs.id })
    .from(clubs)
    .where(
      and(
        eq(clubs.isBot, true),
        activeClub(),
        notExists(
          db.select({ id: analysts.id }).from(analysts).where(eq(analysts.clubId, clubs.id)),
        ),
      ),
    )
    .orderBy(asc(clubs.id));
  let hired = 0;
  for (const { id } of missing) {
    await db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      await lockClub(tx, id);
      const [has] = await tx
        .select({ id: analysts.id })
        .from(analysts)
        .where(eq(analysts.clubId, id));
      if (has) return;
      await tx.execute(sql`select pg_advisory_xact_lock(${SHORTLIST_LOCK})`);
      const rng = new Rng(randomBytes(16).toString("hex"));
      const network = await scoutNetworkEffect(tx, id);
      const [analyst] = await draftAnalysts(tx, id, 1, network.levelShift, rng);
      if (!analyst) return;
      const seasons = await getSetting(tx, "analyst.contractSeasons");
      const length = rng.int(Math.min(seasons.min, seasons.max), seasons.max);
      await tx
        .update(analysts)
        .set({
          clubId: id,
          salary: analystSalary(analyst.attributes, await getSetting(tx, "analyst.salary")),
          contractUntilSeason: firstSeason(await seasonState(tx)) + length - 1,
          freeSinceSeason: null,
          lastClubId: null,
        })
        .where(eq(analysts.id, analyst.id));
      hired++;
    });
  }
  return hired;
}
