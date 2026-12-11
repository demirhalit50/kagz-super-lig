import {
  CLUB_SONG_KIND_LABELS,
  CLUB_SONG_MAX_SECONDS,
  isClubSongPreset,
  type ClubSongKind,
  type ClubSongs,
  type SetClubSongBody,
  type User,
} from "@kagz/shared";
import { and, eq, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { clubSongs as clubSongsTable, clubs } from "../db/schema";
import {
  checkClubSongMp3,
  toClubSong,
  type ClubSongProblem,
  type StoredClubSong,
} from "../domain/club-songs";
import { decodeBase64 } from "../domain/crest";
import { HttpError, notFound } from "../http/errors";

type Actor = Pick<User, "id" | "email">;

const PROBLEMS: Record<ClubSongProblem, (kind: ClubSongKind) => string> = {
  not_mp3: () => "Dosya MP3 değil ya da bozuk",
  too_big: (kind) =>
    kind === "anthem" ? "Marş en fazla 600 KB olabilir" : "Gol müziği en fazla 300 KB olabilir",
  too_long: (kind) =>
    `${CLUB_SONG_KIND_LABELS[kind]} en fazla ${CLUB_SONG_MAX_SECONDS[kind]} saniye olabilir`,
  too_short: () => "Dosya çok kısa",
};

const badSong = (message: string) => new HttpError(400, "bad_club_song", message);

async function storedRows(db: Db, clubId: string): Promise<StoredClubSong[]> {
  return db
    .select({
      kind: clubSongsTable.kind,
      presetId: clubSongsTable.presetId,
      hasMp3: sql<boolean>`${clubSongsTable.mp3} is not null`,
      version: clubSongsTable.version,
    })
    .from(clubSongsTable)
    .where(eq(clubSongsTable.clubId, clubId));
}

/** İşlem kaydına yazılan özet: dosyanın baytları değil, yalnızca kaynağı. */
const summary = (row: StoredClubSong | undefined) =>
  !row || (!row.hasMp3 && !row.presetId)
    ? null
    : row.hasMp3
      ? { kind: row.kind, source: "upload" }
      : { kind: row.kind, source: "preset", presetId: row.presetId };

/**
 * Kulübün marşı ve gol müziği (GAME_DESIGN › Ses ve müzik › Kulüp marşı ve gol müziği). Kulüp
 * yoksa 404.
 */
export async function clubSongs(db: Db, clubId: string): Promise<ClubSongs> {
  const [club] = await db.select({ id: clubs.id }).from(clubs).where(eq(clubs.id, clubId));
  if (!club) throw notFound("Kulüp");
  const rows = await storedRows(db, clubId);
  const of = (kind: ClubSongKind) =>
    toClubSong(
      clubId,
      rows.find((r) => r.kind === kind),
    );
  return { clubId, anthem: of("anthem"), goal: of("goal") };
}

/**
 * Marşı ya da gol müziğini hazır listeden seçer, yüklenen MP3'ü saklar ya da kaldırır. Sınır yoktur
 * (kullanıcı kararı, 2026-12-11). Hazır parça bu türden değilse, dosya MP3 değilse, çok uzun ya
 * da büyükse 400 `bad_club_song`. Yüklenen dosya onaysız hemen çalar; etiketleri atılır.
 */
export async function setClubSong(
  db: Db,
  change: { clubId: string; kind: ClubSongKind; actor: Actor; body: SetClubSongBody },
): Promise<ClubSongs> {
  const { clubId, kind, actor, body } = change;
  let mp3: Buffer | null = null;
  if (body.source === "preset" && !isClubSongPreset(kind, body.presetId)) {
    throw badSong(`Bu parça ${CLUB_SONG_KIND_LABELS[kind].toLocaleLowerCase("tr")} listesinde yok`);
  }
  if (body.source === "upload") {
    const raw = decodeBase64(body.mp3Base64);
    if (!raw) throw badSong("Dosya okunamadı");
    const checked = checkClubSongMp3(kind, raw);
    if ("problem" in checked) throw badSong(PROBLEMS[checked.problem](kind));
    mp3 = Buffer.from(checked.audio);
  }
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx.execute(sql`select id from clubs where id = ${clubId} for update`);
    const before = (await storedRows(tx, clubId)).find((r) => r.kind === kind);
    const presetId = body.source === "preset" ? body.presetId : null;
    await tx
      .insert(clubSongsTable)
      .values({ clubId, kind, presetId, mp3, version: mp3 ? 1 : 0 })
      .onConflictDoUpdate({
        target: [clubSongsTable.clubId, clubSongsTable.kind],
        set: {
          presetId,
          mp3,
          // Sürüm her yüklemede artar ve hiç geri dönmez (bkz. şema).
          ...(mp3 ? { version: sql`${clubSongsTable.version} + 1` } : {}),
          updatedAt: sql`now()`,
        },
      });
    await writeAudit(tx, {
      actor,
      action: "club.song",
      target: clubId,
      before: summary(before),
      after: { kind, source: body.source, ...(presetId ? { presetId } : {}) },
    });
    return clubSongs(tx, clubId);
  });
}

/** Admin yüklenen marşı ya da gol müziğini kaldırır; yüklenmiş dosya yoksa 404. */
export async function removeClubSong(
  db: Db,
  removal: { clubId: string; kind: ClubSongKind; actor: Actor; reason: string },
): Promise<void> {
  const { clubId, kind, actor, reason } = removal;
  await db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx.execute(sql`select id from clubs where id = ${clubId} for update`);
    const row = (await storedRows(tx, clubId)).find((r) => r.kind === kind);
    if (!row?.hasMp3) throw new HttpError(404, "not_found", "Yüklenmiş dosya yok");
    await tx
      .update(clubSongsTable)
      .set({ mp3: null, presetId: null, updatedAt: sql`now()` })
      .where(and(eq(clubSongsTable.clubId, clubId), eq(clubSongsTable.kind, kind)));
    await writeAudit(tx, {
      actor,
      action: "club.song.remove",
      target: clubId,
      before: { kind, source: "upload" },
      after: { kind, removed: true, reason },
    });
  });
}

/** Yüklenen dosyanın baytları ve güncel sürümü; yoksa null. */
export async function clubSongFile(
  db: Db,
  clubId: string,
  kind: ClubSongKind,
): Promise<{ mp3: Buffer; version: number } | null> {
  const [row] = await db
    .select({ mp3: clubSongsTable.mp3, version: clubSongsTable.version })
    .from(clubSongsTable)
    .where(and(eq(clubSongsTable.clubId, clubId), eq(clubSongsTable.kind, kind)));
  return row?.mp3 ? { mp3: row.mp3, version: row.version } : null;
}
