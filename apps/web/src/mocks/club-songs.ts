import {
  CLUB_SONG_PRESETS,
  checkClubSongFile,
  clubSongProblemMessage,
  isClubSongPreset,
  type ClubSong,
  type ClubSongKind,
  type ClubSongs,
  type SetClubSongBody,
} from "@kagz/shared";
import { base64ToBytes } from "@/lib/png";
import { clubs } from "./data";

/** Kulüp başına seçilen marş ve gol müziği (mock'ta bellekte). */
const songs = new Map<string, Partial<Record<ClubSongKind, ClubSong>>>();

/** İlk kulüp (giriş yapan kullanıcınınki) boş başlar; diğerleri sırayla hazır parça seçmiş olur. */
export function resetClubSongs() {
  songs.clear();
  clubs.slice(1).forEach((c, i) => {
    songs.set(c.id, {
      anthem: { source: "preset", presetId: CLUB_SONG_PRESETS.anthem[i % 7]!.id },
      goal: { source: "preset", presetId: CLUB_SONG_PRESETS.goal[i % 9]!.id },
    });
  });
}

export function clubSongsOf(clubId: string): ClubSongs {
  const s = songs.get(clubId) ?? {};
  return { clubId, anthem: s.anthem ?? null, goal: s.goal ?? null };
}

export type SetClubSongResult = { ok: true; songs: ClubSongs } | { ok: false; message: string };

export function setClubSong(
  clubId: string,
  kind: ClubSongKind,
  body: SetClubSongBody,
): SetClubSongResult {
  const cur = { ...songs.get(clubId) };
  if (body.source === "none") delete cur[kind];
  else if (body.source === "preset") {
    if (!isClubSongPreset(kind, body.presetId)) {
      return { ok: false, message: "Bu parça bu listede yok" };
    }
    cur[kind] = { source: "preset", presetId: body.presetId };
  } else {
    let bytes: Uint8Array;
    try {
      bytes = base64ToBytes(body.mp3Base64);
    } catch {
      return { ok: false, message: "Dosya okunamadı" };
    }
    const checked = checkClubSongFile(kind, bytes);
    if ("problem" in checked)
      return { ok: false, message: clubSongProblemMessage(kind, checked.problem) };
    // Mock'ta dosya saklanmaz; ses veri adresi olarak döner.
    cur[kind] = { source: "upload", url: `data:audio/mpeg;base64,${body.mp3Base64}` };
  }
  songs.set(clubId, cur);
  return { ok: true, songs: clubSongsOf(clubId) };
}

/** Admin yüklenmiş dosyayı kaldırır; kulübün o parçası boş kalır. */
export function removeClubSong(clubId: string, kind: ClubSongKind): boolean {
  const cur = songs.get(clubId);
  if (cur?.[kind]?.source !== "upload") return false;
  const next = { ...cur };
  delete next[kind];
  songs.set(clubId, next);
  return true;
}

resetClubSongs();
