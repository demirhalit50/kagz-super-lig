import {
  DEFAULT_PUSH_PREFERENCES,
  PUSH_TOPIC_OF_INBOX,
  type InboxTopic,
  type PushPreferences,
  type PushTopic,
} from "@kagz/shared";
import { and, eq, gt, inArray, lt, lte, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  clubs,
  fixtures,
  inboxMessages,
  pushLog,
  pushPreferences,
  pushSubscriptions,
} from "../db/schema";
import { localDayHour } from "../league/seal";
import { getSetting } from "../settings/service";
import type { PushSender } from "./sender";

/**
 * Telefon bildirimi işi (GAME_DESIGN › Teknik notlar › Telefon bildirimi; shared `push.ts`). Her
 * dakika e-posta işinin yanında çalışır:
 *
 * - Mesaj kutusuna son `RECENT_MINUTES` dakikada düşen ve telefona giden türdeki mesajlar
 *   (`PUSH_TOPIC_OF_INBOX`) ile başlamasına `push.matchLeadMinutes` kalan maçlar (iki menajere)
 *   adaydır. Yalnızca en az bir cihazı kayıtlı kişilere bakılır.
 * - Her aday kişi başına bir kez değerlendirilir (`push_log`): tür kapalıysa, gece sessiz saatte
 *   (maç dışında) ya da son bir saatte `push.maxPerHour` bildirim gittiyse gönderilmez; mesaj
 *   kutusunda kalır. Maç bildirimleri sıranın başındadır.
 * - Bildirim kişinin bütün cihazlarına gider; "artık yok" yanıtı gelen cihaz silinir.
 *
 * Bildirimin metni mesaj kutusundaki başlık ve metindir: zaten yalnızca kişinin görebileceği
 * bilgidir, gizli oyuncu değeri içermez.
 */

/** Bundan eski mesaj telefona gitmez (sunucu kapalı kaldıysa bayat bildirim yağmasın). */
const RECENT_MINUTES = 30;
const KEEP_LOG_DAYS = 14;
const HOUR_MS = 3_600_000;
const BODY_MAX = 180;

export interface PushCandidate {
  userId: string;
  key: string;
  topic: PushTopic;
  title: string;
  body: string;
  path: string;
  at: Date;
}

/** Lig saatiyle `hour` sessiz saatte mi (başlangıç dahil, bitiş hariç; gece yarısını aşabilir). */
export function isQuietHour(hour: number, quiet: { start: number; end: number }): boolean {
  if (quiet.start === quiet.end) return false;
  return quiet.start < quiet.end
    ? hour >= quiet.start && hour < quiet.end
    : hour >= quiet.start || hour < quiet.end;
}

/**
 * Bir kişinin adaylarından hangileri gönderilir (saf). Maç bildirimleri önce, sonra eskiden yeniye;
 * `remaining` bu saatte daha kaç bildirim gidebileceğidir.
 */
export function planPushes(
  candidates: readonly PushCandidate[],
  prefs: PushPreferences,
  quiet: boolean,
  remaining: number,
): { candidate: PushCandidate; send: boolean }[] {
  const ordered = [...candidates].sort(
    (a, b) =>
      Number(b.topic === "match") - Number(a.topic === "match") || a.at.getTime() - b.at.getTime(),
  );
  let left = remaining;
  return ordered.map((candidate) => {
    const allowed = prefs[candidate.topic] && (!quiet || candidate.topic === "match") && left > 0;
    if (allowed) left--;
    return { candidate, send: allowed };
  });
}

/** Kişilerin tercihleri; satırı olmayan için hepsi açık. */
export async function pushPreferencesOf(
  db: Db,
  userIds: readonly string[],
): Promise<Map<string, PushPreferences>> {
  const rows = userIds.length
    ? await db
        .select()
        .from(pushPreferences)
        .where(inArray(pushPreferences.userId, [...userIds]))
    : [];
  const map = new Map<string, PushPreferences>();
  for (const id of userIds) map.set(id, { ...DEFAULT_PUSH_PREFERENCES });
  for (const { userId, updatedAt: _, ...prefs } of rows) map.set(userId, prefs);
  return map;
}

const shorten = (text: string) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > BODY_MAX ? `${flat.slice(0, BODY_MAX - 1)}…` : flat;
};

async function inboxCandidates(db: Db, userIds: string[], now: Date): Promise<PushCandidate[]> {
  const topics = Object.keys(PUSH_TOPIC_OF_INBOX) as InboxTopic[];
  const rows = await db
    .select()
    .from(inboxMessages)
    .where(
      and(
        inArray(inboxMessages.userId, userIds),
        inArray(inboxMessages.topic, topics),
        gt(inboxMessages.createdAt, new Date(now.getTime() - RECENT_MINUTES * 60_000)),
      ),
    );
  return rows.map((r) => ({
    userId: r.userId,
    key: `inbox:${r.id}`,
    topic: PUSH_TOPIC_OF_INBOX[r.topic]!,
    title: r.title,
    body: shorten(r.body),
    path: r.path ?? "/inbox",
    at: r.createdAt,
  }));
}

async function matchCandidates(db: Db, userIds: string[], now: Date): Promise<PushCandidate[]> {
  const leadMinutes = await getSetting(db, "push.matchLeadMinutes");
  const upcoming = await db
    .select({
      id: fixtures.id,
      homeClubId: fixtures.homeClubId,
      awayClubId: fixtures.awayClubId,
      scheduledAt: fixtures.scheduledAt,
    })
    .from(fixtures)
    .where(
      and(
        inArray(fixtures.status, ["scheduled", "locked"]),
        gt(fixtures.scheduledAt, now),
        lte(fixtures.scheduledAt, new Date(now.getTime() + leadMinutes * 60_000)),
      ),
    );
  if (upcoming.length === 0) return [];
  const clubIds = [...new Set(upcoming.flatMap((f) => [f.homeClubId, f.awayClubId]))];
  const clubRows = await db
    .select({ id: clubs.id, name: clubs.name, ownerUserId: clubs.ownerUserId, isBot: clubs.isBot })
    .from(clubs)
    .where(inArray(clubs.id, clubIds));
  const clubOf = new Map(clubRows.map((c) => [c.id, c]));
  const wanted = new Set(userIds);
  return upcoming.flatMap((f) => {
    const home = clubOf.get(f.homeClubId);
    const away = clubOf.get(f.awayClubId);
    if (!home || !away) return [];
    const minutes = Math.max(1, Math.round((f.scheduledAt.getTime() - now.getTime()) / 60_000));
    return [home, away].flatMap((club) =>
      !club.isBot && club.ownerUserId && wanted.has(club.ownerUserId)
        ? [
            {
              userId: club.ownerUserId,
              key: `match:${f.id}`,
              topic: "match" as const,
              title: `Maçın ${minutes} dakika sonra başlıyor`,
              body: `${home.name} – ${away.name}`,
              path: `/matches/${f.id}`,
              at: f.scheduledAt,
            },
          ]
        : [],
    );
  });
}

export interface PushJobSummary {
  sent: number;
  skipped: number;
  removedDevices: number;
}

/** Bildirim işi (bkz. dosya başı). Gönderici yoksa (anahtar tanımlı değil) hiçbir şey yapmaz. */
export async function runPushJobs(
  db: Db,
  sender: PushSender | null,
  now: Date,
): Promise<PushJobSummary> {
  const summary: PushJobSummary = { sent: 0, skipped: 0, removedDevices: 0 };
  if (!sender) return summary;
  await db
    .delete(pushLog)
    .where(lt(pushLog.createdAt, new Date(now.getTime() - KEEP_LOG_DAYS * 24 * HOUR_MS)));

  const devices = await db.select().from(pushSubscriptions);
  if (devices.length === 0) return summary;
  const userIds = [...new Set(devices.map((d) => d.userId))];

  const candidates = [
    ...(await matchCandidates(db, userIds, now)),
    ...(await inboxCandidates(db, userIds, now)),
  ];
  if (candidates.length === 0) return summary;
  const seen = new Set(
    (
      await db
        .select({ userId: pushLog.userId, key: pushLog.key })
        .from(pushLog)
        .where(
          and(
            inArray(pushLog.userId, [...new Set(candidates.map((c) => c.userId))]),
            inArray(pushLog.key, [...new Set(candidates.map((c) => c.key))]),
          ),
        )
    ).map((r) => `${r.userId} ${r.key}`),
  );
  const fresh = candidates.filter((c) => !seen.has(`${c.userId} ${c.key}`));
  if (fresh.length === 0) return summary;

  const prefs = await pushPreferencesOf(db, userIds);
  const quiet = isQuietHour(
    localDayHour(now, await getSetting(db, "league.timezone")).hour,
    await getSetting(db, "push.quietHours"),
  );
  const maxPerHour = await getSetting(db, "push.maxPerHour");

  /** Bu çalışmada silinen cihazlar: sonraki bildirimler onlara denenmez. */
  const removed = new Set<number>();
  const byUser = new Map<string, PushCandidate[]>();
  for (const c of fresh) byUser.set(c.userId, [...(byUser.get(c.userId) ?? []), c]);
  for (const [userId, list] of byUser) {
    const [recent] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(pushLog)
      .where(
        and(
          eq(pushLog.userId, userId),
          eq(pushLog.sent, true),
          gt(pushLog.createdAt, new Date(now.getTime() - HOUR_MS)),
        ),
      );
    const plan = planPushes(
      list,
      prefs.get(userId) ?? DEFAULT_PUSH_PREFERENCES,
      quiet,
      maxPerHour - (recent?.n ?? 0),
    );
    for (const { candidate, send } of plan) {
      // Önce kayıt: iş iki kez çalışsa bile aynı bildirim bir kez gider.
      const claimed = await db
        .insert(pushLog)
        .values({ userId, key: candidate.key, topic: candidate.topic, createdAt: now })
        .onConflictDoNothing({ target: [pushLog.userId, pushLog.key] })
        .returning({ id: pushLog.id });
      if (claimed.length === 0) continue;
      if (!send) {
        summary.skipped++;
        continue;
      }
      let delivered = false;
      for (const device of devices.filter((d) => d.userId === userId && !removed.has(d.id))) {
        const result = await sender.send(device, {
          title: candidate.title,
          body: candidate.body,
          path: candidate.path,
          tag: candidate.key,
        });
        if (result === "ok") delivered = true;
        if (result === "gone") {
          await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, device.id));
          removed.add(device.id);
          summary.removedDevices++;
        }
      }
      if (delivered) {
        await db.update(pushLog).set({ sent: true }).where(eq(pushLog.id, claimed[0]!.id));
        summary.sent++;
      } else summary.skipped++;
    }
  }
  return summary;
}
