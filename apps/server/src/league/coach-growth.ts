import { Rng } from "@kagz/engine";
import { COACH_ATTRIBUTES, COACH_ATTRIBUTE_LABELS, type CoachAttributes } from "@kagz/shared";
import { and, asc, eq, isNotNull, max, or } from "drizzle-orm";
import type { Db } from "../db/client";
import { clubs, coaches, fixtures, players } from "../db/schema";
import { getSetting } from "../settings/service";
import { recentMinutes } from "./development";
import { leagueOnly } from "./competition";
import { generalPositions } from "./divisions";

export interface CoachGrowthSummary {
  /** Gelişenler: "Ad Soyad (Kulüp): Taktik bilgisi +1". */
  improved: string[];
  /** Yaşla gerileyenler: "Ad Soyad: Kondisyoner −1". */
  declined: string[];
  /** Emekli olanlar: "Ad Soyad (Kulüp)" ya da serbestse "Ad Soyad". */
  retired: string[];
}

/** Sezonun son puan tablosunda ilk `count` sıradaki kulüpler. */
async function topClubs(tx: Db, season: number, count: number): Promise<Set<string>> {
  if (count <= 0) return new Set();
  // İki ligde genel sıra: önce Süper Lig (1. Lig'in üst sıraları sayılmaz).
  const positions = await generalPositions(tx, season);
  const played = await playedClubs(tx, season);
  return new Set(
    [...positions].filter(([id, p]) => p <= count && played.has(id)).map(([id]) => id),
  );
}

/** Sezonda en az bir lig maçı oynamış kulüpler. */
async function playedClubs(tx: Db, season: number): Promise<Set<string>> {
  const rows = await tx
    .select({ home: fixtures.homeClubId, away: fixtures.awayClubId })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), leagueOnly(), eq(fixtures.status, "played")));
  return new Set(rows.flatMap((r) => [r.home, r.away]));
}

/** Kulüplerin sezon dakikalarında `underAge` yaşından küçük oyuncuların payı (0–1). */
async function youthShares(tx: Db, season: number, underAge: number): Promise<Map<string, number>> {
  const [last] = await tx
    .select({ round: max(fixtures.round) })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), leagueOnly()));
  const minutes = await recentMinutes(tx, season, last?.round ?? 0, Number.POSITIVE_INFINITY);
  const squad = await tx
    .select({ id: players.id, clubId: players.clubId, age: players.age })
    .from(players);
  const young = new Map<string, number>();
  for (const p of squad) {
    if (!p.clubId || p.age >= underAge) continue;
    young.set(p.clubId, (young.get(p.clubId) ?? 0) + minutes.minutes(p.clubId, p.id));
  }
  const shares = new Map<string, number>();
  for (const [clubId, sum] of young) {
    // Sahadaki 11 oyuncunun toplam süresi.
    const total = minutes.available(clubId) * 11;
    if (total > 0) shares.set(clubId, sum / total);
  }
  return shares;
}

/**
 * Sezon sonunda antrenörlerin gelişimi ve yaşlanması (GAME_DESIGN › Antrenör › Antrenör gelişimi;
 * sayılar `settings` › `coach.growth`):
 * - ligi ilk sıralarda bitiren kulübün antrenörünün taktik bilgisi +1;
 * - sezon dakikalarının yeterli payını genç oyunculara veren kulübün antrenörünün genç
 *   geliştirmesi +1 (özellikler 20'yi geçmez);
 * - her antrenör bir yaş alır; `declineFromAge` yaşından sonra her sezon rastgele bir özelliği −1
 *   (sezon + antrenörden türeyen tohumla: yeniden hesaplanabilir);
 * - `retireAge` yaşına gelen antrenör emekli olur (kulübü antrenörsüz kalır, tazminat yok).
 *
 * Oyuncuların yaşı artmadan ve sözleşmeler bitmeden ÖNCE çağrılır: genç payı sezondaki yaşlarla,
 * başarı antrenörün o sezonki kulübüyle hesaplanır.
 */
export async function developCoaches(tx: Db, season: number): Promise<CoachGrowthSummary> {
  const rules = await getSetting(tx, "coach.growth");
  const youthUnderAge = await getSetting(tx, "coach.youthUnderAge");
  const rows = await tx
    .select({ coach: coaches, club: clubs.name })
    .from(coaches)
    .leftJoin(clubs, eq(clubs.id, coaches.clubId))
    // Kulübü olanlar ve serbest antrenörler; listede bekleyen, hiç imzalanmamış adaylar değil.
    .where(or(isNotNull(coaches.clubId), isNotNull(coaches.freeSinceSeason)))
    .orderBy(asc(coaches.id));
  const summary: CoachGrowthSummary = { improved: [], declined: [], retired: [] };
  if (rows.length === 0) return summary;

  const top = await topClubs(tx, season, rules.topPositions);
  const shares = await youthShares(tx, season, youthUnderAge);
  for (const { coach, club } of rows) {
    const name = `${coach.firstName} ${coach.lastName}`;
    const label = club ? `${name} (${club})` : name;
    const attributes: CoachAttributes = { ...coach.attributes };
    const raise = (key: keyof CoachAttributes) => {
      if (attributes[key] >= 20) return;
      attributes[key] += 1;
      summary.improved.push(`${label}: ${COACH_ATTRIBUTE_LABELS[key]} +1`);
    };
    if (coach.clubId && top.has(coach.clubId)) raise("tacticalKnowledge");
    if (coach.clubId && (shares.get(coach.clubId) ?? 0) >= rules.youthMinutesShare) {
      raise("youthDevelopment");
    }

    const age = coach.age + 1;
    if (age >= rules.retireAge) {
      await tx.delete(coaches).where(eq(coaches.id, coach.id));
      summary.retired.push(label);
      continue;
    }
    if (age > rules.declineFromAge) {
      const rng = new Rng(`kagz-coach-aging:${season}:${coach.id}`);
      const key = COACH_ATTRIBUTES[rng.int(0, COACH_ATTRIBUTES.length - 1)]!;
      if (attributes[key] > 1) {
        attributes[key] -= 1;
        summary.declined.push(`${name}: ${COACH_ATTRIBUTE_LABELS[key]} −1`);
      }
    }
    await tx.update(coaches).set({ age, attributes }).where(eq(coaches.id, coach.id));
  }
  return summary;
}
