import {
  LEAGUE_VOICE_ROOM_ID,
  matchVoiceRoomId,
  type User,
  type VoiceRoom,
  type VoiceToken,
} from "@kagz/shared";
import { and, desc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { fixtures, matches, users, voiceKicks, voiceNotices } from "../db/schema";
import { HttpError, notFound } from "../http/errors";
import { getSetting } from "../settings/service";
import type { VoiceBackend } from "./livekit";

/**
 * Oyun içi ses odaları (GAME_DESIGN › Sesli lobiler; shared `voice.ts`):
 * - Lig odası her zaman açık, herkes konuşur.
 * - Maç odası maçtan `voice.matchRoomOpenMinutes` önce açılır, maç kesinleştikten
 *   `voice.matchRoomCloseMinutes` sonra kapanır. Kesinleşmeyen (takılıp kalan) maçın odası
 *   başlama saatinden `voice.matchRoomMaxMinutes` sonra kapanır.
 * - Kapanan maç odası ses sunucusunda da silinir (`closeEndedMatchRooms`, dakikalık iş): içeride
 *   kalanların bağlantısı kesilir.
 * - Admin birini odadan çıkarabilir: `voice.kickMinutes` boyunca o odaya giremez. Ekran
 *   paylaşımını da durdurabilir (`stopVoiceShare`).
 * - Boş odaya biri girince telefon bildirimi için kayıt düşer (`noteVoiceJoin`).
 * Ses sunucusu (LiveKit) tanımlı değilse bütün odalar kapalı görünür.
 */

const MIN = 60_000;
const DAY_MS = 24 * 60 * MIN;
const LISTING_WINDOW_MS = 24 * 60 * MIN;
const MATCH_PREFIX = "match-";
/** Kimlik sorguya girmeden önce biçimi doğrulanır: uuid olmayan değer veritabanında hata verir. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface MatchRoomRow {
  id: string;
  homeClubId: string;
  awayClubId: string;
  scheduledAt: Date;
  status: string;
  forfeit: boolean;
  finishedAt: Date | null;
  liveStartedAt: Date | null;
}

async function voiceRules(db: Db) {
  return {
    openMinutes: await getSetting(db, "voice.matchRoomOpenMinutes"),
    closeMinutes: await getSetting(db, "voice.matchRoomCloseMinutes"),
    maxMinutes: await getSetting(db, "voice.matchRoomMaxMinutes"),
    kickMinutes: await getSetting(db, "voice.kickMinutes"),
    tokenMinutes: await getSetting(db, "voice.tokenMinutes"),
  };
}

type Rules = Awaited<ReturnType<typeof voiceRules>>;

function matchRoom(
  f: MatchRoomRow,
  rules: Rules,
  now: Date,
  serverReady: boolean,
): Omit<VoiceRoom, "participantCount"> | null {
  // Ertelenen, iptal edilen ve hükmen biten (oynanmayan) maçın odası yok.
  if (f.status === "postponed" || f.status === "cancelled" || f.forfeit) return null;
  const opensAt = new Date(f.scheduledAt.getTime() - rules.openMinutes * MIN);
  const closesAt = f.finishedAt
    ? new Date(f.finishedAt.getTime() + rules.closeMinutes * MIN)
    : null;
  if (closesAt && closesAt.getTime() <= now.getTime()) return null;
  // Kesinleşmeyen maçın odası süresiz açık kalmaz. Geç başlayan maçta (sunucu kapalı kaldıysa)
  // süre yayının başladığı andan sayılır.
  const startedAt = f.liveStartedAt ?? f.scheduledAt;
  if (!closesAt && startedAt.getTime() + rules.maxMinutes * MIN <= now.getTime()) return null;
  return {
    id: matchVoiceRoomId(f.id),
    kind: "match",
    fixtureId: f.id,
    homeClubId: f.homeClubId,
    awayClubId: f.awayClubId,
    opensAt: opensAt.toISOString(),
    closesAt: closesAt?.toISOString() ?? null,
    open: serverReady && opensAt.getTime() <= now.getTime(),
    // Maç odasında herkes konuşur (Halit kararı, 2026-12-03; GAME_DESIGN › Sesli lobiler).
    canSpeak: true,
  };
}

const matchRows = (db: Db) =>
  db
    .select({
      id: fixtures.id,
      homeClubId: fixtures.homeClubId,
      awayClubId: fixtures.awayClubId,
      scheduledAt: fixtures.scheduledAt,
      status: fixtures.status,
      forfeit: fixtures.forfeit,
      finishedAt: matches.finishedAt,
      liveStartedAt: matches.liveStartedAt,
    })
    .from(fixtures)
    .leftJoin(matches, eq(matches.fixtureId, fixtures.id));

function leagueRoom(serverReady: boolean): Omit<VoiceRoom, "participantCount"> {
  return {
    id: LEAGUE_VOICE_ROOM_ID,
    kind: "league",
    fixtureId: null,
    homeClubId: null,
    awayClubId: null,
    opensAt: null,
    closesAt: null,
    open: serverReady,
    canSpeak: true,
  };
}

/** Odayı kimliğinden bulur (lig odası ya da `match-<maç>`); yoksa ya da listelenmiyorsa null. */
async function findRoom(db: Db, roomId: string, rules: Rules, now: Date, serverReady: boolean) {
  if (roomId === LEAGUE_VOICE_ROOM_ID) return leagueRoom(serverReady);
  if (!roomId.startsWith(MATCH_PREFIX)) return null;
  const fixtureId = roomId.slice(MATCH_PREFIX.length);
  if (!UUID.test(fixtureId)) return null;
  const [row] = await matchRows(db).where(eq(fixtures.id, fixtureId));
  return row ? matchRoom(row, rules, now, serverReady) : null;
}

/** Lig odası, açık maç odaları ve 24 saat içinde açılacaklar. */
export async function listVoiceRooms(
  db: Db,
  backend: VoiceBackend | null,
  now: Date,
): Promise<VoiceRoom[]> {
  const rules = await voiceRules(db);
  const ready = backend !== null;
  const horizon = new Date(now.getTime() + LISTING_WINDOW_MS + rules.openMinutes * MIN);
  const rows = await matchRows(db).where(
    and(
      inArray(fixtures.status, ["scheduled", "locked", "live", "played"]),
      sql`${fixtures.scheduledAt} <= ${horizon.toISOString()}::timestamptz`,
      // Yalnızca odası kapanmamış olabilecekler: yeni bitenler ve kesinleşmemiş olup başlama
      // saatinden beri `voice.matchRoomMaxMinutes` geçmemiş olanlar.
      sql`case when ${matches.finishedAt} is not null
        then ${matches.finishedAt} > ${new Date(
          now.getTime() - rules.closeMinutes * MIN,
        ).toISOString()}::timestamptz
        else coalesce(${matches.liveStartedAt}, ${fixtures.scheduledAt}) > ${new Date(
          now.getTime() - rules.maxMinutes * MIN,
        ).toISOString()}::timestamptz end`,
    ),
  );
  const rooms = [
    leagueRoom(ready),
    ...rows
      .map((r) => matchRoom(r, rules, now, ready))
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .filter((r) => r.open || Date.parse(r.opensAt!) - now.getTime() <= LISTING_WINDOW_MS)
      .sort((a, b) => Number(b.open) - Number(a.open) || a.opensAt!.localeCompare(b.opensAt!)),
  ].slice(0, 100);
  return Promise.all(
    rooms.map(async (r) => ({
      ...r,
      participantCount: r.open && backend ? await backend.participantCount(r.id) : 0,
    })),
  );
}

/**
 * Kapanmış maç odalarını ses sunucusunda siler: içeride kalanların bağlantısı kesilir (istemci
 * "Oda kapandı." gösterir). Dakikalık iş çağırır. Ses sunucusunda açık duran maç odalarına bakılır;
 * odası artık açık olmayan (maç bitip süresi dolmuş, takılıp kalmış, ertelenmiş, iptal edilmiş ya
 * da hükmen bitmiş) maçın odası silinir. Oda yeniden açılırsa (eski token'la dönen biri) sonraki
 * çalışmada yine silinir. Bu veritabanında olmayan maçın odasına dokunulmaz: aynı ses sunucusunu
 * başka bir kurulum da kullanıyor olabilir. Silinmesi istenen odaların kimliklerini döner.
 */
export async function closeEndedMatchRooms(
  db: Db,
  backend: VoiceBackend | null,
  now: Date,
): Promise<string[]> {
  if (!backend) return [];
  const fixtureIds = (await backend.activeRooms())
    .filter((id) => id.startsWith(MATCH_PREFIX))
    .map((id) => id.slice(MATCH_PREFIX.length))
    .filter((id) => UUID.test(id));
  if (fixtureIds.length === 0) return [];
  const rules = await voiceRules(db);
  const rows = await matchRows(db).where(inArray(fixtures.id, fixtureIds));
  const ended = rows
    .filter((row) => !matchRoom(row, rules, now, true)?.open)
    .map((row) => matchVoiceRoomId(row.id));
  await Promise.all(ended.map((roomId) => backend.close(roomId)));
  return ended;
}

async function kickedUntil(db: Db, roomId: string, userId: string, now: Date) {
  const [row] = await db
    .select({ until: voiceKicks.until })
    .from(voiceKicks)
    .where(
      and(eq(voiceKicks.roomId, roomId), eq(voiceKicks.userId, userId), gt(voiceKicks.until, now)),
    )
    .orderBy(desc(voiceKicks.until))
    .limit(1);
  return row?.until ?? null;
}

/**
 * Odaya katılmak için kısa ömürlü token. 404 `not_found`, 409 `room_closed` (açılmadı, kapandı
 * ya da ses sunucusu tanımlı değil), 403 `voice_kicked`.
 */
export async function joinVoiceRoom(
  db: Db,
  backend: VoiceBackend | null,
  user: Pick<User, "id" | "clubId" | "displayName">,
  roomId: string,
  now: Date,
): Promise<VoiceToken> {
  const rules = await voiceRules(db);
  const room = await findRoom(db, roomId, rules, now, backend !== null);
  if (!room) throw notFound("Ses odası");
  if (!backend) {
    throw new HttpError(409, "room_closed", "Ses sunucusu henüz kurulmadı");
  }
  if (!room.open) throw new HttpError(409, "room_closed", "Oda henüz açılmadı");
  if (await kickedUntil(db, room.id, user.id, now)) {
    throw new HttpError(403, "voice_kicked", "Admin seni bu odadan çıkardı; bir süre giremezsin");
  }
  const ttlSeconds = rules.tokenMinutes * 60;
  const token = await backend.token({
    roomId: room.id,
    identity: user.id,
    name: user.displayName,
    canSpeak: room.canSpeak,
    ttlSeconds,
  });
  await noteVoiceJoin(db, backend, room.id, user.id, now);
  return {
    roomId: room.id,
    url: backend.url,
    token,
    identity: user.id,
    canSpeak: room.canSpeak,
    expiresAt: new Date(now.getTime() + ttlSeconds * 1000).toISOString(),
  };
}

/**
 * Boş odaya giriş (GAME_DESIGN › Teknik notlar › Telefon bildirimi; kullanıcı isteği, 2026-12-08):
 * token verilirken odada kimse yoksa ve aynı oda için son `push.voiceCooldownMinutes` dakikada kayıt
 * yoksa `voice_notices`'e yazılır; telefon bildirimi işi herkese (giren hariç) bildirir. Bağlıyken
 * token yenileyen kişi odada sayıldığı için kayıt düşmez. Ses sunucusuna ulaşılamazsa oda boş sayılır;
 * bekleme süresi bildirimi yine seyrek tutar.
 */
async function noteVoiceJoin(
  db: Db,
  backend: VoiceBackend,
  roomId: string,
  userId: string,
  now: Date,
): Promise<void> {
  if ((await backend.participantCount(roomId)) > 0) return;
  const cooldownMs = (await getSetting(db, "push.voiceCooldownMinutes")) * MIN;
  await db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    // Aynı anda giren iki kişi için tek kayıt.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`voice-notice:${roomId}`}))`);
    const [recent] = await tx
      .select({ id: voiceNotices.id })
      .from(voiceNotices)
      .where(
        and(
          eq(voiceNotices.roomId, roomId),
          gt(voiceNotices.createdAt, new Date(now.getTime() - cooldownMs)),
        ),
      )
      .limit(1);
    if (recent) return;
    await tx
      .delete(voiceNotices)
      .where(lt(voiceNotices.createdAt, new Date(now.getTime() - DAY_MS)));
    await tx.insert(voiceNotices).values({ roomId, userId, createdAt: now });
  });
}

/**
 * Admin birini odadan çıkarır: LiveKit'ten düşürülür, `voice.kickMinutes` boyunca o odaya token
 * verilmez; işlem kaydına `voice.kick`. 404 `not_found` (oda ya da kullanıcı yok).
 */
/** Admin işlemlerinde oda: lig odası ya da veritabanında olan bir maçın odası. */
async function assertKnownRoom(db: Db, roomId: string): Promise<void> {
  const valid =
    roomId === LEAGUE_VOICE_ROOM_ID ||
    (roomId.startsWith(MATCH_PREFIX) &&
      UUID.test(roomId.slice(MATCH_PREFIX.length)) &&
      (
        await db
          .select({ id: fixtures.id })
          .from(fixtures)
          .where(eq(fixtures.id, roomId.slice(MATCH_PREFIX.length)))
      ).length > 0);
  if (!valid) throw notFound("Ses odası");
}

async function findUser(db: Db, userId: string): Promise<{ id: string; displayName: string }> {
  const [target] = UUID.test(userId)
    ? await db
        .select({ id: users.id, displayName: users.displayName })
        .from(users)
        .where(eq(users.id, userId))
    : [];
  if (!target) throw notFound("Kullanıcı");
  return target;
}

export async function kickVoiceParticipant(
  db: Db,
  backend: VoiceBackend | null,
  actor: Pick<User, "id" | "email">,
  roomId: string,
  body: { userId: string; reason: string },
  now: Date,
): Promise<void> {
  const rules = await voiceRules(db);
  await assertKnownRoom(db, roomId);
  const target = await findUser(db, body.userId);
  const until = new Date(now.getTime() + rules.kickMinutes * MIN);
  await db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx.insert(voiceKicks).values({
      roomId,
      userId: target.id,
      until,
      actorUserId: actor.id,
      createdAt: now,
    });
    await writeAudit(tx, {
      actor,
      action: "voice.kick",
      target: roomId,
      after: {
        userId: target.id,
        name: target.displayName,
        reason: body.reason,
        minutes: rules.kickMinutes,
      },
    });
  });
  if (backend) await backend.remove(roomId, target.id);
}

/**
 * Admin ekran paylaşımını durdurur (GAME_DESIGN › Ses odaları › Ekran paylaşımı): kişi odada
 * kalır, o bağlantıda yeniden paylaşamaz. Giriş yasağı yoktur; sürerse admin odadan çıkarır.
 */
export async function stopVoiceShare(
  db: Db,
  backend: VoiceBackend | null,
  actor: Pick<User, "id" | "email">,
  roomId: string,
  body: { userId: string; reason: string },
): Promise<void> {
  await assertKnownRoom(db, roomId);
  const target = await findUser(db, body.userId);
  await writeAudit(db, {
    actor,
    action: "voice.stopShare",
    target: roomId,
    after: { userId: target.id, name: target.displayName, reason: body.reason },
  });
  if (backend) await backend.stopShare(roomId, target.id);
}
