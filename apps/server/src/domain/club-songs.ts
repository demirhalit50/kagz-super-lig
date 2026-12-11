import {
  ClubSongPresetIdSchema,
  checkClubSongFile,
  readMp3Frames,
  type ClubSong,
  type ClubSongKind,
  type ClubSongProblem,
} from "@kagz/shared";

/**
 * Kulüp marşı ve gol müziği (GAME_DESIGN › Ses ve müzik › Kulüp marşı ve gol müziği): yüklenen
 * MP3'ün denetimi (okuyucu `@kagz/shared` › mp3) ve saklanan satırdan yanıta çeviri. Saf fonksiyonlar.
 */

export interface Mp3Info {
  seconds: number;
  /** Yalnızca ses kareleri: baştaki ve sondaki etiketler (ad, kapak, yorum) atılır. */
  audio: Buffer;
}

/** MP3'ün süresi ve etiketleri atılmış hali (okuyucu shared'da: web aynı kuralla denetler). */
export function readMp3(buf: Buffer): Mp3Info | null {
  const mp3 = readMp3Frames(buf);
  return mp3 && { seconds: mp3.seconds, audio: buf.subarray(mp3.start, mp3.end) };
}

/** Yüklenen dosyanın denetimi: sorun varsa onun adı, yoksa saklanacak ses. */
export function checkClubSongMp3(
  kind: ClubSongKind,
  buf: Buffer,
): { problem: ClubSongProblem } | Mp3Info {
  const checked = checkClubSongFile(kind, buf);
  if ("problem" in checked) return checked;
  return { seconds: checked.seconds, audio: buf.subarray(checked.start, checked.end) };
}

/** Yüklenen dosyanın adresi; sürüm, tarayıcı önbelleğini yeniler. */
export const clubSongPath = (clubId: string, kind: ClubSongKind) =>
  `/clubs/${clubId}/songs/${kind}.mp3`;
export const clubSongUrl = (clubId: string, kind: ClubSongKind, version: number) =>
  `/api${clubSongPath(clubId, kind)}?v=${version}`;

/** Saklanan satırın yanıta girecek kısmı. */
export interface StoredClubSong {
  kind: ClubSongKind;
  presetId: string | null;
  hasMp3: boolean;
  version: number;
}

/** Saklanan satır → shared `ClubSong` (seçilmemişse ya da tanınmayan hazır parçaysa null). */
export function toClubSong(clubId: string, row: StoredClubSong | undefined): ClubSong | null {
  if (!row) return null;
  if (row.hasMp3) return { source: "upload", url: clubSongUrl(clubId, row.kind, row.version) };
  const preset = ClubSongPresetIdSchema.safeParse(row.presetId);
  return preset.success ? { source: "preset", presetId: preset.data } : null;
}
