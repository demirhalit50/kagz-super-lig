import type { CoachAttributes } from "@kagz/shared";
import { eq, isNotNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { coaches } from "../db/schema";
import { recoveryFactor, type CoachDevelopmentRules } from "../domain/coach-effects";
import { getSetting } from "../settings/service";

/** Kulübün antrenörünün özellikleri; antrenörü yoksa null. */
export async function coachAttributesOf(db: Db, clubId: string): Promise<CoachAttributes | null> {
  const [row] = await db
    .select({ attributes: coaches.attributes })
    .from(coaches)
    .where(eq(coaches.clubId, clubId));
  return row?.attributes ?? null;
}

/** Antrenörü olan bütün kulüpler: kulüp → antrenörün özellikleri. */
export async function coachAttributesByClub(db: Db): Promise<Map<string, CoachAttributes>> {
  const rows = await db
    .select({ clubId: coaches.clubId, attributes: coaches.attributes })
    .from(coaches)
    .where(isNotNull(coaches.clubId));
  return new Map(rows.map((r) => [r.clubId!, r.attributes]));
}

/** T çarpanının sayıları (`settings` › `coach.*`). */
export async function coachDevelopmentRules(db: Db): Promise<CoachDevelopmentRules> {
  return {
    ...(await getSetting(db, "coach.developmentRange")),
    youthUnderAge: await getSetting(db, "coach.youthUnderAge"),
    noCoach: await getSetting(db, "coach.noCoachMultiplier"),
  };
}

/** Kulübün toparlanma çarpanı: antrenörünün kondisyoner özelliğinden (antrenörsüz 1). */
export async function clubRecoveryFactor(db: Db, clubId: string): Promise<number> {
  return recoveryFactor(
    await coachAttributesOf(db, clubId),
    await getSetting(db, "coach.recoverySpread"),
  );
}
