import {
  FACILITY_LABELS,
  FACILITY_MAX_LEVEL,
  type ClubFacilities,
  type Facility,
  type FacilityAnyKind,
  type FacilityLevel,
  type UPGRADE_FACILITY_ERROR_CODES,
} from "@kagz/shared";
import { and, eq, inArray, isNotNull, lte, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { clubs, facilities, scouts } from "../db/schema";
import { intakeQuality } from "../domain/youth";
import { HttpError, notFound } from "../http/errors";
import { getSetting } from "../settings/service";
import { seasonState } from "./contracts";
import { addTransaction, auctionFinance } from "./finance";

const DAY_MS = 86_400_000;
const clampLevel = (level: number) => Math.min(FACILITY_MAX_LEVEL, Math.max(1, level));

/** Kulübün tesis seviyeleri: stadyum, altyapı ve scout ağı (Halit kararı, 2026-12-04). */
export type ClubLevels = Record<FacilityAnyKind, number>;
const START: ClubLevels = { stadium: 1, academy: 1, scoutNetwork: 1 };

/** Kulüplerin tesis seviyeleri; kaydı olmayan tesis 1. seviyededir. */
export async function facilityLevels(
  db: Db,
  clubIds: readonly string[],
): Promise<Map<string, ClubLevels>> {
  const out = new Map<string, ClubLevels>(clubIds.map((id) => [id, { ...START }]));
  if (clubIds.length === 0) return out;
  const rows = await db
    .select({ clubId: facilities.clubId, type: facilities.type, level: facilities.level })
    .from(facilities)
    .where(inArray(facilities.clubId, [...clubIds]));
  for (const row of rows) out.get(row.clubId)![row.type] = clampLevel(row.level);
  return out;
}

/**
 * Scout ağının kulübe etkisi (GAME_DESIGN › Stadyum ve ekonomi › Scout ağı): haftalık aday sayısı
 * ve aday seviyesi kayması (`facility.scoutNetwork`).
 */
export async function scoutNetworkEffect(
  db: Db,
  clubId: string,
): Promise<{ level: number; candidates: number; levelShift: number }> {
  const level = (await facilityLevels(db, [clubId])).get(clubId)!.scoutNetwork;
  const row = (await getSetting(db, "facility.scoutNetwork"))[level - 1]!;
  return { level, candidates: row.candidates, levelShift: row.levelShift };
}

/** Bir tesisin seviye tablosundaki bedel ve bakım (`settings` › `facility.*`). */
async function costTable(
  db: Db,
  kind: FacilityAnyKind,
): Promise<{ upgradeCost: number; upkeepPerSeason: number }[]> {
  if (kind === "stadium") return getSetting(db, "facility.stadium");
  if (kind === "academy") return getSetting(db, "facility.academy");
  return getSetting(db, "facility.scoutNetwork");
}

/**
 * Süresi dolan inşaatları tamamlar: tesis bir üst seviyeye çıkar (maç günü işi her dakika çağırır;
 * tesis uçları da okumadan önce çağırır). Tamamlanan inşaat sayısını döner.
 */
export async function completeConstructions(db: Db, now: Date): Promise<number> {
  const done = await db
    .update(facilities)
    .set({
      level: sql`least(${facilities.level} + 1, ${FACILITY_MAX_LEVEL})`,
      upgradeStartedAt: null,
      upgradeCompletesAt: null,
      updatedAt: now,
    })
    .where(and(isNotNull(facilities.upgradeCompletesAt), lte(facilities.upgradeCompletesAt, now)))
    .returning({ clubId: facilities.clubId });
  return done.length;
}

/**
 * Kulübün tesisleri (shared `ClubFacilities`): stadyum, altyapı ve scout ağı; seviyeler, süren
 * inşaatlar ve 1–5 seviye tablosu (`settings` › `facility.*`). Seviyeler ve inşaatlar herkese
 * açıktır; kullanılabilir bütçe yalnızca sahibine döner.
 *
 * Altyapı satırlarındaki genç sayısı seviyeye göredir; ortalama potansiyel ve wonderkid ihtimali
 * seviyeye değil kulübün genç yetenek avcısına bağlıdır (Hamıbıra kararı, 2026-12-02), bu yüzden
 * her seviyede kulübün o anki avcısının değerleri görünür.
 */
export async function clubFacilities(
  db: Db,
  clubId: string,
  viewer: { isOwner: boolean; now: Date },
): Promise<ClubFacilities> {
  const [club] = await db.select({ id: clubs.id }).from(clubs).where(eq(clubs.id, clubId));
  if (!club) throw notFound("Kulüp");
  await completeConstructions(db, viewer.now);
  const rows = await db.select().from(facilities).where(eq(facilities.clubId, clubId));
  const stadium = await getSetting(db, "facility.stadium");
  const academy = await getSetting(db, "facility.academy");
  const network = await getSetting(db, "facility.scoutNetwork");
  const days = await getSetting(db, "facility.constructionDays");
  const counts = await getSetting(db, "youth.intakeCount");
  const [scout] = await db
    .select({ ability: scouts.ability })
    .from(scouts)
    .where(eq(scouts.clubId, clubId));
  const quality = intakeQuality(
    scout?.ability ?? null,
    await getSetting(db, "youth.intakeQuality"),
  );

  const levelsOf = (kind: FacilityAnyKind): FacilityLevel[] =>
    Array.from({ length: FACILITY_MAX_LEVEL }, (_, i) => {
      const row = { stadium, academy, scoutNetwork: network }[kind][i]!;
      return {
        level: i + 1,
        upgradeCost: row.upgradeCost,
        upkeepPerSeason: row.upkeepPerSeason,
        constructionDays: i === 0 ? 0 : (days[i - 1] ?? 0),
        capacity: kind === "stadium" ? stadium[i]!.capacity : null,
        youth:
          kind === "academy"
            ? {
                perSeason: counts[i] ?? 0,
                averagePotential: Math.round(quality.averagePotential),
                wonderkidPercent: Math.round(quality.wonderkidChance * 1000) / 10,
              }
            : null,
        shortlist:
          kind === "scoutNetwork"
            ? { candidates: network[i]!.candidates, levelShift: network[i]!.levelShift }
            : null,
      };
    });
  const facility = (kind: FacilityAnyKind): Facility => {
    const row = rows.find((r) => r.type === kind);
    const level = clampLevel(row?.level ?? 1);
    return {
      kind,
      level,
      construction:
        row?.upgradeStartedAt && row.upgradeCompletesAt
          ? {
              toLevel: clampLevel(level + 1),
              startedAt: row.upgradeStartedAt.toISOString(),
              completesAt: row.upgradeCompletesAt.toISOString(),
            }
          : null,
      levels: levelsOf(kind),
    };
  };
  return {
    clubId,
    stadium: facility("stadium"),
    academy: facility("academy"),
    scoutNetwork: facility("scoutNetwork"),
    available: viewer.isOwner ? (await auctionFinance(db, clubId)).available : null,
  };
}

const upgradeError = (code: (typeof UPGRADE_FACILITY_ERROR_CODES)[number], message: string) =>
  new HttpError(409, code, message);

/**
 * Tesisi bir üst seviyeye yükseltmeye başlar (GAME_DESIGN › Stadyum ve ekonomi): bedel peşin
 * ödenir (`investment` hareketi; kullanılabilir bütçeden, yani bütçe − açık artırma blokesi),
 * inşaat `facility.constructionDays`'teki o seviyenin süresi kadar (2., 3., 4., 5. seviye için 2, 3, 5,
 * 7 gün) sürer ve iptal edilemez. İnşaat bitene kadar eski seviye
 * ve eski bakım geçerlidir. Stadyum, altyapı ve scout ağı ayrı ayrı inşa edilebilir; bir tesiste
 * aynı anda tek seviye.
 */
export async function upgradeFacility(
  db: Db,
  upgrade: { clubId: string; kind: FacilityAnyKind; now: Date },
): Promise<void> {
  const { clubId, kind, now } = upgrade;
  await db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx.execute(sql`select id from clubs where id = ${clubId} for update`);
    await completeConstructions(tx, now);
    const [row] = await tx
      .select()
      .from(facilities)
      .where(and(eq(facilities.clubId, clubId), eq(facilities.type, kind)));
    if (row?.upgradeCompletesAt) {
      throw upgradeError("under_construction", "Bu tesiste inşaat sürüyor");
    }
    const level = clampLevel(row?.level ?? 1);
    if (level >= FACILITY_MAX_LEVEL) throw upgradeError("max_level", "Tesis en üst seviyede");
    const cost = (await costTable(tx, kind))[level]!.upgradeCost;
    if (cost > (await auctionFinance(tx, clubId)).available) {
      throw upgradeError("insufficient_funds", "Kullanılabilir bütçe inşaata yetmiyor");
    }
    const { season } = await seasonState(tx);
    await addTransaction(tx, {
      clubId,
      amount: -cost,
      kind: "investment",
      description: `${FACILITY_LABELS[kind]} ${level + 1}. seviye inşaatı`,
      season,
      at: now,
    });
    // Dizinin ilk elemanı 2. seviyenin süresidir: `level`'den `level + 1`'e.
    const days = (await getSetting(tx, "facility.constructionDays"))[level - 1]!;
    const building = {
      upgradeStartedAt: now,
      upgradeCompletesAt: new Date(now.getTime() + days * DAY_MS),
      updatedAt: now,
    };
    await tx
      .insert(facilities)
      .values({ clubId, type: kind, level, ...building })
      .onConflictDoUpdate({ target: [facilities.clubId, facilities.type], set: building });
  });
}

/**
 * Maç gününün tesis sayıları: ev sahibinin stadyum kapasitesinin 1. seviyeye oranı (bilet geliri)
 * ve kulüplerin sezonluk bakım maliyeti (stadyum + altyapı + scout ağı).
 */
export async function facilityFinance(
  db: Db,
  clubIds: readonly string[],
): Promise<{ capacityFactor: (clubId: string) => number; upkeep: (clubId: string) => number }> {
  const levels = await facilityLevels(db, clubIds);
  const stadium = await getSetting(db, "facility.stadium");
  const academy = await getSetting(db, "facility.academy");
  const network = await getSetting(db, "facility.scoutNetwork");
  const base = stadium[0]!.capacity;
  const of = (clubId: string) => levels.get(clubId) ?? START;
  return {
    capacityFactor: (clubId) => (base > 0 ? stadium[of(clubId).stadium - 1]!.capacity / base : 1),
    upkeep: (clubId) =>
      stadium[of(clubId).stadium - 1]!.upkeepPerSeason +
      academy[of(clubId).academy - 1]!.upkeepPerSeason +
      network[of(clubId).scoutNetwork - 1]!.upkeepPerSeason,
  };
}
