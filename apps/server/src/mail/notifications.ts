import {
  DEFAULT_EMAIL_PREFERENCES,
  EMAIL_REMINDER_TOPICS,
  type EmailPreferences,
  type EmailTopic,
} from "@kagz/shared";
import { and, eq, gt, inArray, isNotNull, isNull, like, lt, lte, max, or, sql } from "drizzle-orm";
import { activeClub } from "../db/active-clubs";
import type { Db } from "../db/client";
import {
  auctionLots,
  auctions,
  clubs,
  emailOutbox,
  emailPreferences,
  fixtures,
  inboxMessages,
  tactics,
  users,
} from "../db/schema";
import { openedWaves, waveCount, waveOpensAt, waveRules } from "../league/auction-waves";
import { getSetting } from "../settings/service";
import { escapeHtml, type Mailer, type MailMessage } from "./mailer";
import { official } from "../league/competition";

/**
 * Hatırlatma ve duyuru e-postaları (GAME_DESIGN › Teknik notlar › E-posta; shared `email.ts`).
 *
 * Olaylar `email_outbox`'a yazılır, maç günü işi her dakika gönderir (`runEmailJobs`):
 * - hatırlatmalar (`tactic`, `outbid`, `transferWindow`) kişi başına `email.reminderGapMinutes`
 *   (60) dakikada en çok bir e-postada birleşir;
 * - duyurular hemen, ayrı e-postayla gider;
 * - kişinin kapattığı türler gönderilmez; e-posta sunucuda kapalıysa bekleyenler silinir.
 *
 * E-posta adresi yalnızca gönderirken hesaptan okunur; kuyruğa, kayıtlara ve işlem kaydına yazılmaz.
 *
 * Mesaj kutusu (GAME_DESIGN › Teknik notlar › Mesaj kutusu): kuyruğa yazılan her şey kişinin mesaj
 * kutusuna da yazılır (`inbox_messages`). E-posta kapalı ya da türü kapatılmış olsa bile mesaj
 * kutusu dolar; bu yüzden hatırlatmalar e-posta kapalıyken de üretilir.
 */

const DAY_MS = 86_400_000;
/** Gönderilen satır bu kadar gün sonra silinir (tekrar yazılmasın diye anahtarı o zamana kadar durur). */
const KEEP_SENT_DAYS = 14;
/** Bu kadar denemede gönderilemeyen satır bırakılır. */
const MAX_ATTEMPTS = 5;

export interface OutboxEntry {
  userId: string;
  /** "Maç başlıyor" (`match`) mesaj kutusuna yazılmaz, kuyruğa ayrıca girer (`queueMatchStarting`). */
  topic: Exclude<EmailTopic, "match">;
  /** Aynı olayın aynı kişiye iki kez yazılmasını önler. */
  key: string;
  title: string;
  body: string;
  /** Sitede ilgili sayfa (ör. `/tactic`). */
  path?: string | null;
}

/**
 * Mesaj kutusuna ve e-posta kuyruğuna yazar; aynı kişi + anahtar zaten varsa atlanır. Kuyruğa
 * yazılan satır sayısını döner.
 */
export async function queueEmails(tx: Db, entries: readonly OutboxEntry[]): Promise<number> {
  if (entries.length === 0) return 0;
  await tx
    .insert(inboxMessages)
    .values(
      entries.map((e) => ({
        userId: e.userId,
        topic: e.topic,
        key: e.key,
        title: e.title,
        body: e.body,
        path: e.path ?? null,
      })),
    )
    .onConflictDoNothing({ target: [inboxMessages.userId, inboxMessages.key] });
  const rows = await tx
    .insert(emailOutbox)
    .values(entries.map((e) => ({ ...e, path: e.path ?? null })))
    .onConflictDoNothing({ target: [emailOutbox.userId, emailOutbox.key] })
    .returning({ id: emailOutbox.id });
  return rows.length;
}

/** Kulübe giden bildirim: menajerine (bot ya da menajersiz kulübe gitmez). */
export type ClubEntry = Omit<OutboxEntry, "userId"> & { clubId: string };

/** Kulüplerin menajerlerine yazar (bkz. `queueEmails`). */
export async function queueClubEmails(tx: Db, entries: readonly ClubEntry[]): Promise<number> {
  if (entries.length === 0) return 0;
  const owners = await tx
    .select({ id: clubs.id, userId: clubs.ownerUserId })
    .from(clubs)
    .where(
      and(
        inArray(clubs.id, [...new Set(entries.map((e) => e.clubId))]),
        eq(clubs.isBot, false),
        isNotNull(clubs.ownerUserId),
      ),
    );
  const ownerOf = new Map(owners.map((o) => [o.id, o.userId!]));
  return queueEmails(
    tx,
    entries.flatMap(({ clubId, ...e }) => {
      const userId = ownerOf.get(clubId);
      return userId ? [{ ...e, userId }] : [];
    }),
  );
}

/** Para biçimi (e-posta ve mesaj metinleri). */
export const money = (amount: number) =>
  `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(amount)} €`;

/**
 * Teklif geçildi: önceki lider kulübün menajerine. Aynı oyuncu için bekleyen hatırlatma yenisiyle
 * değişir (e-postada son tutar görünür).
 */
export async function queueOutbid(
  tx: Db,
  opts: { lotId: string; bidId: string; clubId: string; playerName: string; amount: number },
): Promise<void> {
  const [club] = await tx
    .select({ ownerUserId: clubs.ownerUserId })
    .from(clubs)
    .where(eq(clubs.id, opts.clubId));
  const userId = club?.ownerUserId;
  if (!userId) return;
  await tx
    .delete(emailOutbox)
    .where(
      and(
        eq(emailOutbox.userId, userId),
        like(emailOutbox.key, `outbid:${opts.lotId}:%`),
        isNull(emailOutbox.sentAt),
      ),
    );
  // Mesaj kutusunda da aynı oyuncu için okunmamış eski uyarı kalmaz.
  await tx
    .delete(inboxMessages)
    .where(
      and(
        eq(inboxMessages.userId, userId),
        like(inboxMessages.key, `outbid:${opts.lotId}:%`),
        isNull(inboxMessages.readAt),
      ),
    );
  await queueEmails(tx, [
    {
      userId,
      topic: "outbid",
      key: `outbid:${opts.lotId}:${opts.bidId}`,
      title: "Teklifin geçildi",
      body: `${opts.playerName} için teklifin geçildi. Şu anki en yüksek teklif ${money(opts.amount)}.`,
      path: "/auction",
    },
  ]);
}

/** Admin duyurusu: herkese (misafirler dahil). */
export async function queueAnnouncement(
  tx: Db,
  opts: { newsId: string; title: string; body: string },
): Promise<number> {
  const all = await tx.select({ id: users.id }).from(users);
  return queueEmails(
    tx,
    all.map((u) => ({
      userId: u.id,
      topic: "announcement" as const,
      key: `announcement:${opts.newsId}`,
      title: opts.title,
      body: opts.body,
      path: "/news",
    })),
  );
}

const clockFormat = (timeZone: string) =>
  new Intl.DateTimeFormat("tr-TR", {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });

/**
 * Taktik hatırlatması: taktik kilidine `email.tacticReminderHours` kala, kulüp o maç için taktik
 * kaydetmediyse (son maçından beri kaydetmediyse ya da hiç kaydetmediyse) menajerine. Bot kulübe
 * gitmez. Yazılan hatırlatma sayısını döner.
 */
export async function queueTacticReminders(db: Db, now: Date): Promise<number> {
  const lockMs = (await getSetting(db, "league.tacticLockMinutes")) * 60_000;
  const leadMs = (await getSetting(db, "email.tacticReminderHours")) * 3_600_000;
  const due = await db
    .select()
    .from(fixtures)
    .where(
      and(
        eq(fixtures.status, "scheduled"),
        gt(fixtures.scheduledAt, new Date(now.getTime() + lockMs)),
        lte(fixtures.scheduledAt, new Date(now.getTime() + lockMs + leadMs)),
        official(),
      ),
    );
  if (due.length === 0) return 0;
  const clubIds = [...new Set(due.flatMap((f) => [f.homeClubId, f.awayClubId]))];
  const clubRows = await db
    .select({ id: clubs.id, name: clubs.name, ownerUserId: clubs.ownerUserId })
    .from(clubs)
    .where(and(inArray(clubs.id, clubIds), activeClub()));
  const clubOf = new Map(clubRows.map((c) => [c.id, c]));
  const saved = new Map(
    (
      await db
        .select({ clubId: tactics.clubId, updatedAt: tactics.updatedAt })
        .from(tactics)
        .where(inArray(tactics.clubId, clubIds))
    ).map((t) => [t.clubId, t.updatedAt]),
  );
  const timeZone = await getSetting(db, "league.timezone");
  const format = clockFormat(timeZone);
  const entries: OutboxEntry[] = [];
  for (const fixture of due) {
    for (const [clubId, opponentId] of [
      [fixture.homeClubId, fixture.awayClubId],
      [fixture.awayClubId, fixture.homeClubId],
    ] as const) {
      const club = clubOf.get(clubId);
      if (!club?.ownerUserId) continue;
      const lastSave = saved.get(clubId) ?? null;
      const [previous] = await db
        .select({ at: max(fixtures.scheduledAt) })
        .from(fixtures)
        .where(
          and(
            or(eq(fixtures.homeClubId, clubId), eq(fixtures.awayClubId, clubId)),
            lt(fixtures.scheduledAt, fixture.scheduledAt),
            inArray(fixtures.status, ["locked", "live", "played"]),
            official(),
          ),
        );
      const since = previous?.at ?? null;
      if (lastSave && (!since || lastSave.getTime() >= since.getTime())) continue;
      const opponent = clubOf.get(opponentId)?.name ?? "Rakip";
      const lockAt = new Date(fixture.scheduledAt.getTime() - lockMs);
      entries.push({
        userId: club.ownerUserId,
        topic: "tactic",
        key: `tactic:${fixture.id}`,
        title: "Taktik hatırlatması",
        body: `${opponent} maçının taktiği ${format.format(lockAt)}'de kilitleniyor ve bu maç için taktik kaydetmedin. Kaydetmezsen ${lastSave ? "son kaydettiğin" : "otomatik"} taktik oynar.`,
        path: "/tactic",
      });
    }
  }
  return queueEmails(db, entries);
}

const KIND_LABEL = { summer: "Yaz", winter: "Kış" } as const;

/**
 * Transfer dönemi açıldı / yeni dalga: açık dönemin o anki dalgası için kulübü olan herkese bir kez
 * (erken kapatılmış dönemde yeni dalga açılmaz). Yazılan satır sayısını döner.
 */
export async function queueTransferWaves(db: Db, now: Date): Promise<number> {
  const open = await db
    .select()
    .from(auctions)
    .where(and(eq(auctions.status, "open"), isNull(auctions.closedEarlyAt)));
  if (open.length === 0) return 0;
  const rules = await waveRules(db);
  const total = waveCount(rules);
  const managers = (
    await db
      .selectDistinct({ id: clubs.ownerUserId })
      .from(clubs)
      .where(and(isNotNull(clubs.ownerUserId), activeClub()))
  ).map((c) => c.id!);
  if (managers.length === 0) return 0;
  const format = clockFormat(await getSetting(db, "league.timezone"));
  let written = 0;
  for (const window of open) {
    const wave = openedWaves(window, rules, now);
    if (wave < 1) continue;
    const opensAt = waveOpensAt(window.startsAt, wave, rules);
    const [lots] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(auctionLots)
      .where(and(eq(auctionLots.auctionId, window.id), eq(auctionLots.opensAt, opensAt)));
    const players = lots?.n ?? 0;
    const first = wave === 1;
    written += await queueEmails(
      db,
      managers.map((userId) => ({
        userId,
        topic: "transferWindow" as const,
        key: `wave:${window.id}:${wave}`,
        title: first
          ? `${KIND_LABEL[window.kind]} transfer dönemi açıldı`
          : `Transfer: ${wave}. dalga açıldı`,
        body: `${first ? "İlk dalgada" : "Bu dalgada"} ${players} oyuncu havuzda (${wave}/${total}). Dönem ${format.format(window.endsAt)}'de kapanır.`,
        path: "/auction",
      })),
    );
  }
  return written;
}

type Pending = typeof emailOutbox.$inferSelect & { email: string; displayName: string };

const footer = (siteUrl: string) => ({
  text: `E-posta tercihlerini değiştirmek için: ${siteUrl}/profile`,
  html: `<p style="color:#666;font-size:12px">E-posta tercihlerini <a href="${escapeHtml(`${siteUrl}/profile`)}">profilinden</a> değiştirebilirsin.</p>`,
});

/** Birleştirilmiş hatırlatma e-postası. */
export function reminderMail(
  to: string,
  displayName: string,
  items: readonly Pick<OutboxEntry, "title" | "body" | "path">[],
  siteUrl: string,
): MailMessage {
  const subject =
    items.length === 1
      ? `KAGZ Süper Lig: ${items[0]!.title}`
      : `KAGZ Süper Lig: ${items.length} hatırlatma`;
  const link = (path: string | null | undefined) => (path ? `${siteUrl}${path}` : siteUrl);
  const end = footer(siteUrl);
  const text = [
    `Merhaba ${displayName},`,
    "",
    ...items.flatMap((i) => [`• ${i.title}`, `  ${i.body}`, `  ${link(i.path)}`, ""]),
    end.text,
  ].join("\n");
  const html = [
    `<p>Merhaba ${escapeHtml(displayName)},</p>`,
    "<ul>",
    ...items.map(
      (i) =>
        `<li><p><strong>${escapeHtml(i.title)}</strong><br>${escapeHtml(i.body)}<br><a href="${escapeHtml(link(i.path))}">Sitede aç</a></p></li>`,
    ),
    "</ul>",
    end.html,
  ].join("\n");
  return { to, subject, text, html };
}

/** Maç başlıyor e-postası: konu satırı bildirimde okunur, tek bağlantı maç sayfası. */
export function matchMail(
  to: string,
  displayName: string,
  item: Pick<OutboxEntry, "title" | "body" | "path">,
  siteUrl: string,
): MailMessage {
  const end = footer(siteUrl);
  const url = `${siteUrl}${item.path ?? ""}`;
  return {
    to,
    subject: `${item.title}: ${item.body}`,
    text: [
      `Merhaba ${displayName},`,
      "",
      `${item.title}: ${item.body}`,
      "",
      url,
      "",
      end.text,
    ].join("\n"),
    html: [
      `<p>Merhaba ${escapeHtml(displayName)},</p>`,
      `<p><strong>${escapeHtml(item.title)}</strong><br>${escapeHtml(item.body)}</p>`,
      `<p><a href="${escapeHtml(url)}">Maçı aç</a></p>`,
      end.html,
    ].join("\n"),
  };
}

/**
 * Maç başlıyor (Burak isteği, 2026-12-20): başlamasına `push.matchLeadMinutes` kalan maçlar için
 * iki kulübün menajerine (bot ve menajersiz kulübe gitmez) bir kez e-posta. Telefon bildirimini
 * açmamış menajere de haber gitsin diye. Mesaj kutusuna yazılmaz: telefona aynı haber zaten
 * ayrıca gider (`push/notify.ts`) ve maç başlayınca mesaj bayatlar.
 */
export async function queueMatchStarting(db: Db, now: Date): Promise<number> {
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
  if (upcoming.length === 0) return 0;
  const clubRows = await db
    .select({ id: clubs.id, name: clubs.name, ownerUserId: clubs.ownerUserId, isBot: clubs.isBot })
    .from(clubs)
    .where(inArray(clubs.id, [...new Set(upcoming.flatMap((f) => [f.homeClubId, f.awayClubId]))]));
  const clubOf = new Map(clubRows.map((c) => [c.id, c]));
  const timeZone = await getSetting(db, "league.timezone");
  const time = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone });
  const entries = upcoming.flatMap((f) => {
    const home = clubOf.get(f.homeClubId);
    const away = clubOf.get(f.awayClubId);
    if (!home || !away) return [];
    const minutes = Math.max(1, Math.round((f.scheduledAt.getTime() - now.getTime()) / 60_000));
    return [home, away].flatMap((club) =>
      !club.isBot && club.ownerUserId
        ? [
            {
              userId: club.ownerUserId,
              topic: "match" as const,
              key: `match:${f.id}`,
              title: `Maçın ${minutes} dakika sonra başlıyor`,
              body: `${home.name} – ${away.name} (${time.format(f.scheduledAt)})`,
              path: `/matches/${f.id}`,
            },
          ]
        : [],
    );
  });
  if (entries.length === 0) return 0;
  const rows = await db
    .insert(emailOutbox)
    .values(entries)
    .onConflictDoNothing({ target: [emailOutbox.userId, emailOutbox.key] })
    .returning({ id: emailOutbox.id });
  return rows.length;
}

/** Duyuru e-postası. */
export function announcementMail(
  to: string,
  item: Pick<OutboxEntry, "title" | "body" | "path">,
  siteUrl: string,
): MailMessage {
  const end = footer(siteUrl);
  const url = `${siteUrl}${item.path ?? ""}`;
  return {
    to,
    subject: `KAGZ Süper Lig duyurusu: ${item.title}`,
    text: [item.title, "", item.body, "", url, "", end.text].join("\n"),
    html: [
      `<h2>${escapeHtml(item.title)}</h2>`,
      ...item.body.split(/\n+/).map((p) => `<p>${escapeHtml(p)}</p>`),
      `<p><a href="${escapeHtml(url)}">Sitede aç</a></p>`,
      end.html,
    ].join("\n"),
  };
}

/** Kişilerin tercihleri (satırı olmayan için hepsi açık). */
export async function preferencesOf(
  db: Db,
  userIds: readonly string[],
): Promise<Map<string, EmailPreferences>> {
  const out = new Map(userIds.map((id) => [id, { ...DEFAULT_EMAIL_PREFERENCES }]));
  if (userIds.length === 0) return out;
  const rows = await db
    .select()
    .from(emailPreferences)
    .where(inArray(emailPreferences.userId, [...userIds]));
  for (const r of rows) {
    out.set(r.userId, {
      match: r.match,
      tactic: r.tactic,
      outbid: r.outbid,
      transferWindow: r.transferWindow,
      announcement: r.announcement,
      squad: r.squad,
      training: r.training,
      trade: r.trade,
      friendly: r.friendly,
      report: r.report,
    });
  }
  return out;
}

export interface DeliverySummary {
  sent: number;
  failed: number;
  dropped: number;
}

const isReminder = (topic: EmailTopic) =>
  (EMAIL_REMINDER_TOPICS as readonly EmailTopic[]).includes(topic);

/**
 * Bekleyen e-postaları gönderir (bkz. dosya başı). Gönderim hatası kaydına e-posta adresi yazılmaz;
 * satır sonraki çalışmada yeniden denenir, `MAX_ATTEMPTS` denemeden sonra bırakılır.
 */
export async function deliverEmails(
  db: Db,
  mailer: Mailer | null,
  siteUrl: string,
  now: Date,
): Promise<DeliverySummary> {
  const summary: DeliverySummary = { sent: 0, failed: 0, dropped: 0 };
  await db
    .delete(emailOutbox)
    .where(lt(emailOutbox.sentAt, new Date(now.getTime() - KEEP_SENT_DAYS * DAY_MS)));
  const pending: Pending[] = (
    await db
      .select({ row: emailOutbox, email: users.email, displayName: users.displayName })
      .from(emailOutbox)
      .innerJoin(users, eq(users.id, emailOutbox.userId))
      .where(isNull(emailOutbox.sentAt))
      .orderBy(emailOutbox.id)
  ).map((r) => ({ ...r.row, email: r.email, displayName: r.displayName }));
  if (pending.length === 0) return summary;

  const drop = async (rows: readonly Pending[]) => {
    if (rows.length === 0) return;
    await db.delete(emailOutbox).where(
      inArray(
        emailOutbox.id,
        rows.map((r) => r.id),
      ),
    );
    summary.dropped += rows.length;
  };
  // E-posta kapalı: bekleyenler gönderilmeden silinir (GAME_DESIGN: tanımlı değilse e-posta kapalı).
  if (!mailer) {
    await drop(pending);
    return summary;
  }

  const prefs = await preferencesOf(db, [...new Set(pending.map((p) => p.userId))]);
  const wanted = pending.filter((p) => prefs.get(p.userId)?.[p.topic] !== false);
  await drop(pending.filter((p) => prefs.get(p.userId)?.[p.topic] === false));

  const markSent = (rows: readonly Pending[]) =>
    db
      .update(emailOutbox)
      .set({ sentAt: now })
      .where(
        inArray(
          emailOutbox.id,
          rows.map((r) => r.id),
        ),
      );
  const markFailed = async (rows: readonly Pending[]) => {
    summary.failed += rows.length;
    const ids = rows.map((r) => r.id);
    await db
      .update(emailOutbox)
      .set({ attempts: sql`${emailOutbox.attempts} + 1` })
      .where(inArray(emailOutbox.id, ids));
    await db
      .delete(emailOutbox)
      .where(and(inArray(emailOutbox.id, ids), sql`${emailOutbox.attempts} >= ${MAX_ATTEMPTS}`));
  };
  const send = async (rows: readonly Pending[], message: MailMessage) => {
    try {
      await mailer.send(message);
      await markSent(rows);
      summary.sent++;
    } catch {
      await markFailed(rows);
    }
  };

  const gapMs = (await getSetting(db, "email.reminderGapMinutes")) * 60_000;
  const byUser = new Map<string, Pending[]>();
  for (const p of wanted) byUser.set(p.userId, [...(byUser.get(p.userId) ?? []), p]);
  for (const [userId, rows] of byUser) {
    const { email, displayName } = rows[0]!;
    for (const a of rows.filter((r) => r.topic === "announcement")) {
      await send([a], announcementMail(email, a, siteUrl));
    }
    // Maç başlıyor: beklemeden, ayrı e-postayla (telefondaki e-posta uygulaması bildirim verir).
    for (const m of rows.filter((r) => r.topic === "match")) {
      await send([m], matchMail(email, displayName, m, siteUrl));
    }
    const reminders = rows.filter((r) => isReminder(r.topic));
    if (reminders.length === 0) continue;
    const [last] = await db
      .select({ at: max(emailOutbox.sentAt) })
      .from(emailOutbox)
      .where(
        and(
          eq(emailOutbox.userId, userId),
          inArray(emailOutbox.topic, [...EMAIL_REMINDER_TOPICS]),
          isNotNull(emailOutbox.sentAt),
        ),
      );
    if (last?.at && now.getTime() - last.at.getTime() < gapMs) continue;
    await send(reminders, reminderMail(email, displayName, reminders, siteUrl));
  }
  return summary;
}

export interface EmailJobSummary extends DeliverySummary {
  queued: number;
}

/** E-posta işi (her dakika, ayrı kuyrukta): hatırlatmaları yazar, bekleyenleri gönderir. */
export async function runEmailJobs(
  db: Db,
  mailer: Mailer | null,
  siteUrl: string,
  now: Date,
): Promise<EmailJobSummary> {
  // Hatırlatmalar e-posta kapalıyken de üretilir: mesaj kutusuna düşerler (kuyruktakiler silinir).
  const queued =
    (await queueTacticReminders(db, now)) +
    (await queueTransferWaves(db, now)) +
    (await queueMatchStarting(db, now));
  const keepDays = await getSetting(db, "inbox.keepDays");
  await db
    .delete(inboxMessages)
    .where(lt(inboxMessages.createdAt, new Date(now.getTime() - keepDays * DAY_MS)));
  return { queued, ...(await deliverEmails(db, mailer, siteUrl, now)) };
}
