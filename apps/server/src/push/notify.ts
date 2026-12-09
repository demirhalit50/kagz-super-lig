import {
  DEFAULT_PUSH_PREFERENCES,
  LEAGUE_VOICE_ROOM_ID,
  matchVoiceRoomId,
  PUSH_TOPIC_OF_INBOX,
  type InboxTopic,
  type PushPreferences,
  type PushTopic,
} from "@kagz/shared";
import { and, eq, gt, inArray, lt, lte, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { activeClub } from "../db/active-clubs";
import {
  auctionLots,
  auctions,
  clubs,
  fixtures,
  inboxMessages,
  pushLog,
  pushPreferences,
  pushSubscriptions,
  tournamentEntries,
  tournaments,
  users,
  voiceNotices,
} from "../db/schema";
import { waveCount, waveOf, waveRules } from "../league/auction-waves";
import { localDayHour } from "../league/seal";
import { getSetting } from "../settings/service";
import type { PushSender } from "./sender";

/**
 * Telefon bildirimi işi (GAME_DESIGN › Teknik notlar › Telefon bildirimi; shared `push.ts`). Her
 * dakika e-posta işinin yanında çalışır:
 *
 * - Mesaj kutusuna son `RECENT_MINUTES` dakikada düşen mesajlar (her tür; `PUSH_TOPIC_OF_INBOX`),
 *   başlamasına `push.matchLeadMinutes` kalan maçlar (iki menajere), Salı Turnuvası kaydının
 *   kapanmasına `push.tournamentLeadMinutes` kalan turnuva (katılmamış menajerlere), açık
 *   artırmalarının bitmesine `push.waveEndingLeadMinutes` kalan transfer dalgası (kulübü olan
 *   herkese) ve son `VOICE_RECENT_MINUTES` dakikada boş bir ses odasına girenler (herkese, giren
 *   hariç; `voice_notices`) adaydır. Yalnızca en az bir cihazı kayıtlı kişilere bakılır.
 * - Gece sessiz saatte yalnızca maç bildirimi değerlendirilir. Gece düşen mesajın bildirimi
 *   ertelenir: sessiz saat bitince gider (kullanıcı isteği, 2026-12-08). Turnuva, dalga ve ses odası
 *   bildirimi bayatlayacağı için ertelenmez.
 * - Her aday kişi başına bir kez değerlendirilir (`push_log`): tür kapalıysa ya da son bir saatte
 *   `push.maxPerHour` bildirim gittiyse gönderilmez; mesaj kutusunda kalır. Maç bildirimleri sıranın
 *   başındadır.
 * - Bildirim kişinin bütün cihazlarına gider; "artık yok" yanıtı gelen cihaz silinir.
 *
 * Bildirimin metni mesaj kutusundaki başlık ve metindir: zaten yalnızca kişinin görebileceği
 * bilgidir, gizli oyuncu değeri içermez.
 */

/**
 * Bundan eski mesaj telefona gitmez (sunucu kapalı kaldıysa bayat bildirim yağmasın). Gece düşen
 * mesaj için süre sessiz saatin sonundan sayılır.
 */
const RECENT_MINUTES = 30;
/** Ses odası bildirimi bundan sonra bayattır (giren çoktan çıkmış olabilir). */
const VOICE_RECENT_MINUTES = 5;
const MATCH_ROOM_PREFIX = matchVoiceRoomId("");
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

/** Sessiz saatin uzunluğu (dakika); başlangıç ve bitiş eşitse 0. */
export function quietMinutes(quiet: { start: number; end: number }): number {
  return ((((quiet.end - quiet.start) % 24) + 24) % 24) * 60;
}

/**
 * Bir kişinin adaylarından hangileri gönderilir (saf). Maç bildirimleri önce, sonra eskiden yeniye;
 * `remaining` bu saatte daha kaç bildirim gidebileceğidir. Gece (`quiet`) maç dışındaki adaylar
 * plana girmez: değerlendirilmeden kalır, sessiz saat bitince yeniden aday olur.
 */
export function planPushes(
  candidates: readonly PushCandidate[],
  prefs: PushPreferences,
  quiet: boolean,
  remaining: number,
): { candidate: PushCandidate; send: boolean }[] {
  const ordered = candidates
    .filter((c) => !quiet || c.topic === "match")
    .sort(
      (a, b) =>
        Number(b.topic === "match") - Number(a.topic === "match") ||
        a.at.getTime() - b.at.getTime(),
    );
  let left = remaining;
  return ordered.map((candidate) => {
    const allowed = prefs[candidate.topic] && left > 0;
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

interface NightRules {
  quiet: { start: number; end: number };
  timezone: string;
}

/**
 * Mesaj kutusundaki son mesajlar. Gece (sessiz saatte) düşen mesaj sessiz saat bitene kadar
 * bekleyebileceği için pencere sessiz saatin uzunluğu kadar geniştir; gündüz düşen mesaj zaten
 * dakikalık işte değerlendirildiği için yalnızca son `RECENT_MINUTES` dakikadakiler alınır.
 */
async function inboxCandidates(
  db: Db,
  userIds: string[],
  now: Date,
  night: NightRules,
): Promise<PushCandidate[]> {
  const topics = Object.keys(PUSH_TOPIC_OF_INBOX) as InboxTopic[];
  const recent = now.getTime() - RECENT_MINUTES * 60_000;
  const rows = await db
    .select()
    .from(inboxMessages)
    .where(
      and(
        inArray(inboxMessages.userId, userIds),
        inArray(inboxMessages.topic, topics),
        gt(inboxMessages.createdAt, new Date(recent - quietMinutes(night.quiet) * 60_000)),
      ),
    );
  const atNight = (at: Date) => isQuietHour(localDayHour(at, night.timezone).hour, night.quiet);
  return rows
    .filter((r) => r.createdAt.getTime() > recent || atNight(r.createdAt))
    .map((r) => ({
      userId: r.userId,
      key: `inbox:${r.id}`,
      topic: PUSH_TOPIC_OF_INBOX[r.topic],
      title: r.title,
      body: shorten(r.body),
      path: r.path ?? "/inbox",
      at: r.createdAt,
    }));
}

/**
 * Boş ses odasına girenler (`voice_notices`, son `VOICE_RECENT_MINUTES` dakika): cihazı kayıtlı
 * herkese, giren hariç. Maç odasında iki kulübün adı yazar; dokununca odanın sayfası açılır.
 */
async function voiceCandidates(db: Db, userIds: string[], now: Date): Promise<PushCandidate[]> {
  const notices = await db
    .select({
      id: voiceNotices.id,
      roomId: voiceNotices.roomId,
      userId: voiceNotices.userId,
      createdAt: voiceNotices.createdAt,
      name: users.displayName,
    })
    .from(voiceNotices)
    .innerJoin(users, eq(users.id, voiceNotices.userId))
    .where(gt(voiceNotices.createdAt, new Date(now.getTime() - VOICE_RECENT_MINUTES * 60_000)));
  const out: PushCandidate[] = [];
  for (const n of notices) {
    let room = { body: "Lig ses odası", path: "/voice" };
    if (n.roomId !== LEAGUE_VOICE_ROOM_ID) {
      // Kayıt yalnızca açık bir maç odasına girişte yazılır: kimlik `match-<fikstür>`.
      const fixtureId = n.roomId.slice(MATCH_ROOM_PREFIX.length);
      const [f] = await db
        .select({ home: fixtures.homeClubId, away: fixtures.awayClubId })
        .from(fixtures)
        .where(eq(fixtures.id, fixtureId));
      if (!f) continue;
      const names = new Map(
        (
          await db
            .select({ id: clubs.id, name: clubs.name })
            .from(clubs)
            .where(inArray(clubs.id, [f.home, f.away]))
        ).map((c) => [c.id, c.name]),
      );
      room = {
        body: `${names.get(f.home) ?? "?"} – ${names.get(f.away) ?? "?"} maç odası`,
        path: `/matches/${fixtureId}`,
      };
    }
    for (const userId of userIds) {
      if (userId === n.userId) continue;
      out.push({
        userId,
        key: `voice:${n.id}`,
        topic: "voice",
        title: `${n.name} ses odasında`,
        body: room.body,
        path: room.path,
        at: n.createdAt,
      });
    }
  }
  return out;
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

/**
 * Salı Turnuvası kayıt hatırlatması: kaydı açık turnuvanın kapanmasına `push.tournamentLeadMinutes`
 * kala, katılmamış menajerlere (bot olmayan kulübü olan) bir kez.
 */
async function tournamentCandidates(
  db: Db,
  userIds: string[],
  now: Date,
): Promise<PushCandidate[]> {
  const leadMinutes = await getSetting(db, "push.tournamentLeadMinutes");
  const open = await db
    .select({ id: tournaments.id, entryClosesAt: tournaments.entryClosesAt })
    .from(tournaments)
    .where(
      and(
        eq(tournaments.status, "open"),
        gt(tournaments.entryClosesAt, now),
        lte(tournaments.entryClosesAt, new Date(now.getTime() + leadMinutes * 60_000)),
      ),
    );
  if (open.length === 0) return [];
  const owners = await db
    .select({ id: clubs.id, ownerUserId: clubs.ownerUserId })
    .from(clubs)
    .where(and(eq(clubs.isBot, false), inArray(clubs.ownerUserId, userIds)));
  const out: PushCandidate[] = [];
  for (const t of open) {
    const joined = new Set(
      (
        await db
          .select({ clubId: tournamentEntries.clubId })
          .from(tournamentEntries)
          .where(eq(tournamentEntries.tournamentId, t.id))
      ).map((e) => e.clubId),
    );
    const minutes = Math.max(1, Math.round((t.entryClosesAt.getTime() - now.getTime()) / 60_000));
    for (const club of owners) {
      if (!club.ownerUserId || joined.has(club.id)) continue;
      out.push({
        userId: club.ownerUserId,
        key: `tournament:${t.id}`,
        topic: "tournament",
        title: "Salı Turnuvası",
        body: `Kayıt ${minutes} dakika sonra kapanıyor. Katılmak için dokun.`,
        path: "/tournament",
        at: t.entryClosesAt,
      });
    }
  }
  return out;
}

/**
 * Transfer dalgası bitiyor (kullanıcı isteği ve kararı, 2026-12-09): açık oyuncularının açık
 * artırması `push.waveEndingLeadMinutes` içinde biten her dalga için kulübü olan herkese bir kez.
 * Önde olan da son dakikada geçilebildiği için teklif verip vermediğine bakılmaz. Bitiş oyuncunun
 * kendi bitişidir (`auction_lots.ends_at`): son dakika uzatması anahtarı değiştirmez, ikinci kez
 * gitmez. Oyuncusu kalmamış (hepsi satılmış) dalga için gitmez.
 */
async function waveEndingCandidates(
  db: Db,
  userIds: string[],
  now: Date,
): Promise<PushCandidate[]> {
  const leadMinutes = await getSetting(db, "push.waveEndingLeadMinutes");
  const ending = await db
    .select({
      auctionId: auctionLots.auctionId,
      startsAt: auctions.startsAt,
      opensAt: auctionLots.opensAt,
      endsAt: sql<Date>`min(${auctionLots.endsAt})`.mapWith(auctionLots.endsAt),
      players: sql<number>`count(*)::int`,
    })
    .from(auctionLots)
    .innerJoin(auctions, eq(auctions.id, auctionLots.auctionId))
    .where(
      and(eq(auctions.status, "open"), eq(auctionLots.status, "open"), gt(auctionLots.endsAt, now)),
    )
    .groupBy(auctionLots.auctionId, auctions.startsAt, auctionLots.opensAt)
    .having(
      sql`min(${auctionLots.endsAt}) <= ${new Date(now.getTime() + leadMinutes * 60_000).toISOString()}::timestamptz`,
    );
  if (ending.length === 0) return [];
  const managers = (
    await db
      .selectDistinct({ id: clubs.ownerUserId })
      .from(clubs)
      .where(and(eq(clubs.isBot, false), inArray(clubs.ownerUserId, userIds), activeClub()))
  ).flatMap((c) => (c.id ? [c.id] : []));
  if (managers.length === 0) return [];
  const rules = await waveRules(db);
  const last = waveCount(rules);
  const out: PushCandidate[] = [];
  for (const w of ending) {
    const wave = waveOf(w.startsAt, w.opensAt, rules);
    const minutes = Math.max(1, Math.round((w.endsAt.getTime() - now.getTime()) / 60_000));
    for (const userId of managers) {
      out.push({
        userId,
        key: `waveEnding:${w.auctionId}:${wave}`,
        topic: "transferWindow",
        title: wave >= last ? "Transfer: son dalga bitiyor" : `Transfer: ${wave}. dalga bitiyor`,
        body: `${w.players} oyuncunun açık artırması ${minutes} dakika sonra bitiyor. Önde olsan da son dakikada geçilebilirsin.`,
        path: "/auction",
        at: w.endsAt,
      });
    }
  }
  return out;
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

  const night: NightRules = {
    quiet: await getSetting(db, "push.quietHours"),
    timezone: await getSetting(db, "league.timezone"),
  };
  const quiet = isQuietHour(localDayHour(now, night.timezone).hour, night.quiet);
  const candidates = [
    ...(await matchCandidates(db, userIds, now)),
    ...(quiet ? [] : await tournamentCandidates(db, userIds, now)),
    ...(quiet ? [] : await waveEndingCandidates(db, userIds, now)),
    ...(await inboxCandidates(db, userIds, now, night)),
    ...(quiet ? [] : await voiceCandidates(db, userIds, now)),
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
