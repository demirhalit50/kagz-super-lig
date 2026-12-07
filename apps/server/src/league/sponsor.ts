import { randomInt } from "node:crypto";
import {
  SPONSOR_BRANDS,
  SPONSOR_OFFER_KINDS,
  type ClubSponsor,
  type ClubSponsorState,
  type Division,
  type SponsorOffer,
  type SponsorOfferKind,
} from "@kagz/shared";
import { and, eq, inArray, isNull, max, min, sql } from "drizzle-orm";
import { activeClub } from "../db/active-clubs";
import type { Db } from "../db/client";
import { clubs, clubSponsors, fixtures, seasons } from "../db/schema";
import { HttpError } from "../http/errors";
import type { SettingValue } from "../settings/defaults";
import { getSetting } from "../settings/service";
import { leagueOnly, realSeason } from "./competition";
import { divisionMapOf, divisionTable } from "./divisions";
import { addTransaction } from "./finance";

/**
 * Sponsor (Halit kararı, 2026-12-04; GAME_DESIGN › Stadyum ve ekonomi › Sponsor; sözleşme shared
 * `sponsor.ts`).
 *
 * - **Teklifler** sezon başlatılırken sezonun her kulübüne üretilir (kulüp lige ilk katıldığında da;
 *   bot kulüplere de). Üç teklif: sabit, hedefli, karışık; markalar `SPONSOR_BRANDS`'ten, bir
 *   kulübün tekliflerinde tekrar etmez. Tutarlar o anki `economy.sponsor` ayarından teklife yazılır.
 * - **Hedef:** kendi liginde ilk N; N = sezon başı ilk 11 gücü sırası − `targetMargin` (en az 1).
 * - **Seçim** sezonun ilk lig maçı başlayana kadar; peşin tutar hemen bütçeye girer. Süre dolunca
 *   seçmeyen kulübe ve botlara sabit teklif kendiliğinden verilir (maç günü işi, `auto`).
 * - **Prim** sezon kapanırken: hedef tuttuysa hedefli ve karışık teklifin primi ödenir. İptal edilen
 *   sezonda prim yok. İkisi de finansta `sponsor` kalemidir.
 */

type Rules = SettingValue<"economy.sponsor">;
type Row = typeof clubSponsors.$inferSelect;

/** Bir kulübün üç teklifi (`SPONSOR_OFFER_KINDS` sırasıyla); saf fonksiyon. */
export function sponsorOffers(
  rules: Rules,
  brands: readonly string[],
  strengthRank: number,
): SponsorOffer[] {
  const topN = Math.max(1, strengthRank - rules.targetMargin);
  return SPONSOR_OFFER_KINDS.map((kind, i) => ({
    kind,
    brand: brands[i % brands.length]!,
    upfront: rules[kind].upfront,
    bonus: kind === "fixed" ? 0 : rules[kind].bonus,
    target: kind === "fixed" ? null : { topN },
  }));
}

/** Listeden birbirinden farklı `count` marka. */
export function pickBrands(count: number, random: (max: number) => number = randomInt): string[] {
  const pool: string[] = [...SPONSOR_BRANDS];
  const out: string[] = [];
  while (out.length < count && pool.length > 0) {
    out.push(pool.splice(random(pool.length), 1)[0]!);
  }
  return out;
}

/**
 * Kulüplerin kendi liginde ilk 11 gücü sırası (1 = en güçlü). Kadrosu 11'e yetmeyen (gücü
 * ölçülemeyen) kulüp en sona; eşitlikte kulüp kimliği (sıra yalnızca hedef için).
 */
export function strengthRanks(
  clubIds: readonly string[],
  strengths: ReadonlyMap<string, number>,
  divisionOf: (clubId: string) => Division | null,
): Map<string, number> {
  const groups = new Map<Division | null, string[]>();
  for (const id of clubIds) {
    const key = divisionOf(id);
    groups.set(key, [...(groups.get(key) ?? []), id]);
  }
  const out = new Map<string, number>();
  for (const ids of groups.values()) {
    const sorted = [...ids].sort(
      (a, b) =>
        (strengths.get(b) ?? -Infinity) - (strengths.get(a) ?? -Infinity) || a.localeCompare(b),
    );
    sorted.forEach((id, i) => out.set(id, i + 1));
  }
  return out;
}

/**
 * Sezonun kulüplerine teklif üretir (sezon başlatılırken; teklifi olan kulübe yeniden üretilmez,
 * ör. iptal edilen sezonun numarası yeniden kullanılınca). Kaç kulübe üretildiğini döner.
 */
export async function createSponsorOffers(
  tx: Db,
  season: number,
  clubIds: readonly string[],
  divisionOf: (clubId: string) => Division | null,
  strengths: ReadonlyMap<string, number>,
): Promise<number> {
  if (clubIds.length === 0) return 0;
  const existing = new Set(
    (
      await tx
        .select({ clubId: clubSponsors.clubId })
        .from(clubSponsors)
        .where(eq(clubSponsors.season, season))
    ).map((r) => r.clubId),
  );
  const missing = clubIds.filter((id) => !existing.has(id));
  if (missing.length === 0) return 0;
  const rules = await getSetting(tx, "economy.sponsor");
  // Sıra bütün sezon kulüpleri arasında (yeni gelen kulüp de kendi liginde sıralanır).
  const ranks = strengthRanks(clubIds, strengths, divisionOf);
  await tx.insert(clubSponsors).values(
    missing.map((clubId) => {
      const strengthRank = ranks.get(clubId)!;
      return {
        season,
        clubId,
        strengthRank,
        offers: sponsorOffers(rules, pickBrands(SPONSOR_OFFER_KINDS.length), strengthRank),
      };
    }),
  );
  return missing.length;
}

/** İçinde bulunulan sezon: fikstürdeki en büyük sezon (fikstür yoksa 1). */
async function latestSeason(db: Db): Promise<number> {
  const [row] = await db
    .select({ season: max(fixtures.season) })
    .from(fixtures)
    .where(realSeason());
  return row?.season ?? 1;
}

/** Seçim için son an: sezonun ilk lig maçının saati; sezon iptal edildiyse ya da maç yoksa null. */
async function choiceDeadline(db: Db, season: number): Promise<Date | null> {
  const [row] = await db
    .select({ cancelledAt: seasons.cancelledAt, endedAt: seasons.endedAt })
    .from(seasons)
    .where(eq(seasons.season, season));
  if (!row || row.cancelledAt || row.endedAt) return null;
  const [first] = await db
    .select({ at: min(fixtures.scheduledAt) })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), leagueOnly()));
  return first?.at ?? null;
}

const offerOf = (row: Row, kind: SponsorOfferKind) => row.offers.find((o) => o.kind === kind)!;

function toState(season: number, row: Row | undefined, deadline: Date | null): ClubSponsorState {
  if (!row) {
    return { season, offers: [], chosen: null, deadline: null, strengthRank: null, result: null };
  }
  const chosen =
    row.chosenKind && row.chosenAt
      ? { ...offerOf(row, row.chosenKind), chosenAt: row.chosenAt.toISOString(), auto: row.auto }
      : null;
  return {
    season,
    offers: row.offers,
    chosen,
    deadline: chosen || !deadline ? null : deadline.toISOString(),
    strengthRank: row.strengthRank,
    result:
      row.resultPosition !== null && row.resultMet !== null && row.resultPaid !== null
        ? { position: row.resultPosition, met: row.resultMet, paid: row.resultPaid }
        : null,
  };
}

async function sponsorRow(db: Db, season: number, clubId: string): Promise<Row | undefined> {
  const [row] = await db
    .select()
    .from(clubSponsors)
    .where(and(eq(clubSponsors.season, season), eq(clubSponsors.clubId, clubId)));
  return row;
}

/** Kulübün bu sezonki teklifleri ve seçimi (`getClubSponsor`; sahiplik denetimi rotada). */
export async function clubSponsorState(db: Db, clubId: string): Promise<ClubSponsorState> {
  const season = await latestSeason(db);
  const row = await sponsorRow(db, season, clubId);
  return toState(season, row, row ? await choiceDeadline(db, season) : null);
}

/** Seçilen teklifin peşin tutarını öder. */
async function payUpfront(tx: Db, row: Row, kind: SponsorOfferKind, at: Date): Promise<void> {
  const offer = offerOf(row, kind);
  if (offer.upfront <= 0) return;
  await addTransaction(tx, {
    clubId: row.clubId,
    amount: offer.upfront,
    kind: "sponsor",
    description: `Sponsor: ${offer.brand} (peşin)`,
    season: row.season,
    at,
  });
}

/**
 * Teklif seç (`chooseSponsor`): peşin tutar hemen bütçeye girer. 409 `sponsor_already_chosen`
 * (seçildi ya da kendiliğinden verildi), `sponsor_closed` (süre bitti ya da bu sezon teklif yok).
 */
export async function chooseSponsor(
  db: Db,
  opts: { clubId: string; kind: SponsorOfferKind; now: Date },
): Promise<ClubSponsorState> {
  const { clubId, kind, now } = opts;
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const season = await latestSeason(tx);
    const row = await sponsorRow(tx, season, clubId);
    if (!row) throw new HttpError(409, "sponsor_closed", "Bu sezon sponsor teklifi yok");
    if (row.chosenKind) {
      throw new HttpError(409, "sponsor_already_chosen", "Bu sezonun sponsoru seçildi");
    }
    const deadline = await choiceDeadline(tx, season);
    if (!deadline || now.getTime() >= deadline.getTime()) {
      throw new HttpError(409, "sponsor_closed", "Sponsor seçim süresi bitti");
    }
    // Aynı anda gelen iki seçimden (ya da süre dolunca verilen sabit tekliften) yalnızca biri geçer.
    const [chosen] = await tx
      .update(clubSponsors)
      .set({ chosenKind: kind, chosenAt: now, auto: false })
      .where(
        and(
          eq(clubSponsors.season, season),
          eq(clubSponsors.clubId, clubId),
          isNull(clubSponsors.chosenKind),
        ),
      )
      .returning();
    if (!chosen) throw new HttpError(409, "sponsor_already_chosen", "Bu sezonun sponsoru seçildi");
    await payUpfront(tx, chosen, kind, now);
    return toState(season, chosen, deadline);
  });
}

/** Bu sezon sponsoru olan kulüpler (`listSponsors`; çöp kutusundakiler hariç). */
export async function listSponsors(db: Db): Promise<ClubSponsor[]> {
  const season = await latestSeason(db);
  const rows = await db
    .select({ row: clubSponsors })
    .from(clubSponsors)
    .innerJoin(clubs, eq(clubs.id, clubSponsors.clubId))
    .where(
      and(
        eq(clubSponsors.season, season),
        sql`${clubSponsors.chosenKind} is not null`,
        activeClub(),
      ),
    );
  return rows.map(({ row }) => {
    const offer = offerOf(row, row.chosenKind!);
    return { clubId: row.clubId, brand: offer.brand, kind: offer.kind };
  });
}

/**
 * Süresi dolan seçim (maç günü işi, her dakika): sezonun ilk lig maçı başlayınca seçmeyen kulübe
 * ve botlara sabit teklif verilir, peşini o anda alır. Kaç kulübe verildiğini döner.
 */
export async function assignDueSponsors(db: Db, now: Date): Promise<number> {
  const season = await latestSeason(db);
  const deadline = await choiceDeadline(db, season);
  if (!deadline || now.getTime() < deadline.getTime()) return 0;
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const assigned = await tx
      .update(clubSponsors)
      .set({ chosenKind: "fixed", chosenAt: now, auto: true })
      .where(and(eq(clubSponsors.season, season), isNull(clubSponsors.chosenKind)))
      .returning();
    for (const row of assigned) await payUpfront(tx, row, "fixed", now);
    return assigned.length;
  });
}

/**
 * Sezon sonu primleri (sezon kapanırken, `seasonEndInTx`): hedefli ve karışık teklifte kulübün
 * kendi liginde bitirdiği sıra hedefin içindeyse prim ödenir; sonuç her durumda kaydedilir.
 * İptal edilen sezonda prim yok. Prim ödenen kulüp sayısını döner.
 */
export async function settleSponsors(tx: Db, season: number, now: Date): Promise<number> {
  const [seasonRow] = await tx
    .select({ cancelledAt: seasons.cancelledAt })
    .from(seasons)
    .where(eq(seasons.season, season));
  if (!seasonRow || seasonRow.cancelledAt) return 0;
  const rows = await tx
    .select()
    .from(clubSponsors)
    .where(
      and(
        eq(clubSponsors.season, season),
        inArray(clubSponsors.chosenKind, ["target", "mixed"]),
        isNull(clubSponsors.resultPosition),
      ),
    );
  if (rows.length === 0) return 0;
  const map = await divisionMapOf(tx, season);
  const positions = new Map<string, number>();
  for (const division of map ? (["super", "first"] as const) : [null]) {
    for (const r of await divisionTable(tx, season, division)) positions.set(r.clubId, r.position);
  }
  let paid = 0;
  for (const row of rows) {
    const position = positions.get(row.clubId);
    if (position === undefined) continue;
    const offer = offerOf(row, row.chosenKind!);
    const met = offer.target !== null && position <= offer.target.topN;
    const bonus = met ? offer.bonus : 0;
    await tx
      .update(clubSponsors)
      .set({ resultPosition: position, resultMet: met, resultPaid: bonus })
      .where(and(eq(clubSponsors.season, season), eq(clubSponsors.clubId, row.clubId)));
    if (bonus > 0) {
      await addTransaction(tx, {
        clubId: row.clubId,
        amount: bonus,
        kind: "sponsor",
        description: `Sponsor primi: ${offer.brand} (hedef ilk ${offer.target!.topN}, ${position}. bitirdi)`,
        season,
        at: now,
      });
      paid++;
    }
  }
  return paid;
}

/**
 * Sezon sonu sıralama ödülü (GAME_DESIGN › Sezon sonu sıralama ödülü; sezon kapanırken,
 * `seasonEndInTx`): her ligin ilk sıralarına `economy.leaguePrize` kadar ödül. 1. Lig'de tutar
 * `league.firstDivisionIncomeFactor` ile çarpılır. İptal edilen sezonda ödül yok. Sezon bir kez
 * kapandığı için ödül de bir kez yatar. Ödenen tutarları "Kulüp: tutar" olarak döner.
 */
export async function payLeaguePrizes(tx: Db, season: number, now: Date): Promise<string[]> {
  const [seasonRow] = await tx
    .select({ cancelledAt: seasons.cancelledAt })
    .from(seasons)
    .where(eq(seasons.season, season));
  if (!seasonRow || seasonRow.cancelledAt) return [];
  const prizes = await getSetting(tx, "economy.leaguePrize");
  if (prizes.every((p) => p <= 0)) return [];
  const map = await divisionMapOf(tx, season);
  const firstFactor = await getSetting(tx, "league.firstDivisionIncomeFactor");
  const paid: string[] = [];
  for (const division of map ? (["super", "first"] as const) : [null]) {
    const factor = division === "first" ? firstFactor : 1;
    const label = division === "first" ? "1. Lig" : division === "super" ? "Süper Lig" : "Lig";
    for (const row of await divisionTable(tx, season, division)) {
      const amount = Math.round((prizes[row.position - 1] ?? 0) * factor);
      if (amount <= 0) continue;
      await addTransaction(tx, {
        clubId: row.clubId,
        amount,
        kind: "performance",
        description: `${label} sıralama ödülü (${row.position}. bitirdi)`,
        season,
        at: now,
      });
      paid.push(`${row.clubId}: ${amount}`);
    }
  }
  return paid;
}
