import {
  MATCHDAY_SPEED_DAYS,
  type Competition,
  type LiveSpeed,
  type MatchdaySpeed,
  type MatchdaySpeeds,
  type SpeedChange,
  type User,
} from "@kagz/shared";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { fixtures, matchdaySpeeds } from "../db/schema";
import { HttpError, notFound } from "../http/errors";
import { dayIn } from "../league/season-redraw";
import { getSetting } from "../settings/service";

/**
 * Adminin maç günü hızı (GAME_DESIGN › Maç izleme kuralları › Admin'in maç günü hızı; Halit
 * kararı, 2026-12-04; 30x / 60x ve maç sırasında değiştirme: Hamıbıra kararı, 2026-12-04).
 *
 * Maç günü, lig saat dilimindeki takvim günüdür. Yayına giren maç günün hızıyla başlar
 * (`initialSpeedChanges`). Admin hızı değiştirince yayındaki maçlar hemen yeni hıza geçer (canlı
 * odalar, `LiveRooms.applyAdminSpeed`). 1x dışındaki hızda menajer hız işlemleri kapalıdır.
 *
 * Yayına girme ile hız değişikliği aynı anda olursa biri ötekini kaçırmasın diye ikisi de aynı
 * kilidi alır (yayına girme paylaşımlı, hız değişikliği tek başına).
 */
const MATCHDAY_SPEED_LOCK = 7_210_006;

/** Günün sayılan maçları (ertelenen ve iptal edilenler hariç) ve bitmemiş olanlar. */
const COUNTED = ["scheduled", "locked", "live", "played"] as const;
const OPEN = ["scheduled", "locked", "live"] as const;

/** Adminin maç günü hızının uygulandığı maçlar: Salı Turnuvası maçının hızı sabittir. */
const adminPaced = () => ne(fixtures.competition, "tournament");

/** Lig saat dilimindeki gün (YYYY-MM-DD), SQL'de. */
const dayOf = (timezone: string) =>
  sql<string>`to_char(${fixtures.scheduledAt} at time zone ${timezone}, 'YYYY-MM-DD')`;

/** Günün kayıtlı hızı (satır yoksa 1x). */
export async function matchdaySpeedOf(db: Db, day: string): Promise<LiveSpeed> {
  const [row] = await db
    .select({ speed: matchdaySpeeds.speed })
    .from(matchdaySpeeds)
    .where(eq(matchdaySpeeds.day, day));
  return row?.speed ?? 1;
}

/** Maçın (başlama saatine göre) gününün hızı. */
export async function matchdaySpeedAt(db: Db, scheduledAt: Date): Promise<LiveSpeed> {
  return matchdaySpeedOf(db, dayIn(await getSetting(db, "league.timezone"), scheduledAt));
}

/**
 * Maçın sabit yayın hızı: Salı Turnuvası maçı `tournament.speed` ile (GAME_DESIGN › Salı Turnuvası:
 * 15x), diğer maçlar adminin o günkü hızıyla yayınlanır. Turnuva maçına adminin maç günü hızı
 * uygulanmaz; 1x dışındaki sabit hızda menajer hız işlemleri kapalıdır.
 */
export async function broadcastSpeedOf(
  db: Db,
  fixture: { competition: Competition; scheduledAt: Date },
): Promise<LiveSpeed> {
  if (fixture.competition === "tournament") return getSetting(db, "tournament.speed");
  return matchdaySpeedAt(db, fixture.scheduledAt);
}

/**
 * Yayına giren maçın başlangıç hız değişiklikleri: maçın hızı (`broadcastSpeedOf`) 1x dışındaysa
 * saat baştan o hızla işler. Maç günü işinin yayına alma transaction'ında çağrılır (kilit
 * transaction sonunda bırakılır).
 */
export async function initialSpeedChanges(
  tx: Db,
  fixture: { competition: Competition; scheduledAt: Date },
): Promise<SpeedChange[]> {
  await tx.execute(sql`select pg_advisory_xact_lock_shared(${MATCHDAY_SPEED_LOCK})`);
  const speed = await broadcastSpeedOf(tx, fixture);
  return speed === 1 ? [] : [{ realMs: 0, speed }];
}

/**
 * Hız değişikliklerine `realMs` anında yeni hız: hız zaten buysa aynı dizi döner. Aynı anda ya da
 * sonrasında kalmış değişiklikler (ör. başlamadan önce seçilen hız) yenisiyle değişir.
 */
export function withSpeed(
  changes: readonly SpeedChange[],
  realMs: number,
  speed: LiveSpeed,
): readonly SpeedChange[] {
  if ((changes.at(-1)?.speed ?? 1) === speed) return changes;
  const kept = changes.filter((c) => c.realMs < realMs);
  if ((kept.at(-1)?.speed ?? 1) === speed) return kept;
  return [...kept, { realMs, speed }];
}

interface DayRow {
  day: string;
  firstKickoff: Date;
  fixtures: number;
  live: number;
  played: number;
  open: number;
}

async function dayRows(db: Db, timezone: string, day?: string): Promise<DayRow[]> {
  const dayExpr = dayOf(timezone);
  const count = (statuses: readonly (typeof COUNTED)[number][]) =>
    sql<number>`(count(*) filter (where ${inArray(fixtures.status, [...statuses])}))::int`;
  const rows = await db
    .select({
      day: dayExpr,
      firstKickoff: sql<Date>`min(${fixtures.scheduledAt})`.mapWith(fixtures.scheduledAt),
      fixtures: sql<number>`count(*)::int`,
      live: count(["live"]),
      played: count(["played"]),
      open: count(OPEN),
    })
    .from(fixtures)
    .where(
      and(
        inArray(fixtures.status, [...COUNTED]),
        adminPaced(),
        day === undefined ? undefined : sql`${dayExpr} = ${day}`,
      ),
    )
    // Saat dilimi parametre olduğundan ifade yerine sıra numarasıyla gruplanır.
    .groupBy(sql`1`)
    .having(day === undefined ? sql`${count(OPEN)} > 0` : undefined)
    .orderBy(sql`1`)
    .limit(MATCHDAY_SPEED_DAYS);
  return rows;
}

async function toMatchdaySpeed(db: Db, row: DayRow): Promise<MatchdaySpeed> {
  return {
    day: row.day,
    speed: await matchdaySpeedOf(db, row.day),
    firstKickoff: row.firstKickoff.toISOString(),
    fixtures: row.fixtures,
    live: row.live,
    played: row.played,
  };
}

/** Bitmemiş maçı olan günler ve hızları (admin paneli). */
export async function listMatchdaySpeeds(db: Db): Promise<MatchdaySpeeds> {
  const allowed = await getSetting(db, "live.adminSpeeds");
  const rows = await dayRows(db, await getSetting(db, "league.timezone"));
  const days: MatchdaySpeed[] = [];
  for (const row of rows) days.push(await toMatchdaySpeed(db, row));
  return { speeds: [...allowed].sort((a, b) => a - b), days };
}

/** Yayındaki maçlara yeni hızı uygulayan (canlı odalar). */
export interface AdminSpeedTarget {
  applyAdminSpeed(fixtureId: string, speed: LiveSpeed): Promise<void>;
}

/**
 * Günün hızını değiştirir. Kayıt ve işlem kaydı tek transaction'da; ardından yayındaki maçlar
 * odalarının sırasıyla yeni hıza geçer. Hız değişmezse hiçbir şey yapılmaz.
 */
export async function setMatchdaySpeed(
  db: Db,
  rooms: AdminSpeedTarget,
  actor: Pick<User, "id" | "email"> | null,
  day: string,
  speed: LiveSpeed,
  now: Date,
): Promise<MatchdaySpeed> {
  const allowed = await getSetting(db, "live.adminSpeeds");
  if (!allowed.includes(speed)) {
    throw new HttpError(400, "invalid_speed", `Bu hız seçilemez: ${speed}x`);
  }
  const timezone = await getSetting(db, "league.timezone");
  const { live, changed } = await db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx.execute(sql`select pg_advisory_xact_lock(${MATCHDAY_SPEED_LOCK})`);
    const [row] = await dayRows(tx, timezone, day);
    if (!row) throw notFound("Maç günü");
    if (row.open === 0) {
      throw new HttpError(409, "matchday_finished", "Bu günün bütün maçları bitti");
    }
    const before = await matchdaySpeedOf(tx, day);
    if (before === speed) return { live: [] as string[], changed: false };
    await tx
      .insert(matchdaySpeeds)
      .values({ day, speed, updatedAt: now, updatedBy: actor?.id ?? null })
      .onConflictDoUpdate({
        target: matchdaySpeeds.day,
        set: { speed, updatedAt: now, updatedBy: actor?.id ?? null },
      });
    const liveRows = await tx
      .select({ id: fixtures.id })
      .from(fixtures)
      .where(and(eq(fixtures.status, "live"), adminPaced(), sql`${dayOf(timezone)} = ${day}`));
    await writeAudit(tx, {
      actor,
      action: "matchday.speed",
      target: day,
      before: { speed: before },
      after: { speed, liveFixtures: liveRows.length },
    });
    return { live: liveRows.map((r) => r.id), changed: true };
  });
  if (changed) {
    for (const fixtureId of live) await rooms.applyAdminSpeed(fixtureId, speed);
  }
  const [row] = await dayRows(db, timezone, day);
  if (!row) throw notFound("Maç günü");
  return toMatchdaySpeed(db, row);
}
