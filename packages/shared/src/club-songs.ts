import { z } from "zod";
import { IdSchema } from "./common";

/**
 * Kulüp marşı ve gol müziği (kullanıcı isteği, 2026-12-11; GAME_DESIGN › Ses ve müzik › Kulüp marşı
 * ve gol müziği). Menajer her biri için telifsiz (CC0) hazır listeden seçer ya da kendi MP3'ünü
 * yükler; istediği zaman değiştirir. Seçmeyen kulübün marşı ya da gol müziği yoktur.
 */
export const CLUB_SONG_KINDS = ["anthem", "goal"] as const;
export const ClubSongKindSchema = z.enum(CLUB_SONG_KINDS);
export type ClubSongKind = z.infer<typeof ClubSongKindSchema>;
export const CLUB_SONG_KIND_LABELS: Record<ClubSongKind, string> = {
  anthem: "Marş",
  goal: "Gol müziği",
};

/** Yüklenen dosyanın en uzun süresi (saniye; kullanıcı kararı) ve en büyük boyutu (bayt). */
export const CLUB_SONG_MAX_SECONDS: Record<ClubSongKind, number> = { anthem: 30, goal: 15 };
export const CLUB_SONG_MAX_BYTES: Record<ClubSongKind, number> = {
  anthem: 600 * 1024,
  goal: 300 * 1024,
};
/** Yüklenen dosyanın en kısa süresi (saniye): boş ya da bozuk dosya kabul edilmez. */
export const CLUB_SONG_MIN_SECONDS = 2;
/** Süre denetiminde pay (saniye): kodlayıcının eklediği sessiz kare süreyi biraz aşabilir. */
export const CLUB_SONG_SECONDS_TOLERANCE = 0.5;

/**
 * Hazır parçalar (hepsi CC0; kaynaklar `apps/web/public/audio/CREDITS.md`). Kimlikler iki tür
 * arasında da tekildir; dosya `audio/club/<tür>/<kimlik>.mp3`.
 */
export const CLUB_SONG_PRESETS = {
  anthem: [
    { id: "hero", title: "Kahraman" },
    { id: "legend", title: "Efsane" },
    { id: "gladiators", title: "Gladyatörler" },
    { id: "parade", title: "Geçit Töreni" },
    { id: "triumph", title: "Zafer" },
    { id: "thunder", title: "Gök Gürültüsü" },
    { id: "knights", title: "Şövalyeler" },
  ],
  goal: [
    { id: "fever", title: "Stadyum Ateşi" },
    { id: "funky", title: "Funky" },
    { id: "summer", title: "Yaz Coşkusu" },
    { id: "clap", title: "Alkış Alkış" },
    { id: "techno", title: "Tekno" },
    { id: "punk", title: "Punk" },
    { id: "chiprock", title: "8-Bit Rock" },
    { id: "brass", title: "Bando" },
    { id: "arcade", title: "Atari" },
  ],
} as const satisfies Record<ClubSongKind, readonly { id: string; title: string }[]>;

export const CLUB_SONG_PRESET_IDS = [
  ...CLUB_SONG_PRESETS.anthem.map((p) => p.id),
  ...CLUB_SONG_PRESETS.goal.map((p) => p.id),
] as [string, ...string[]];
export const ClubSongPresetIdSchema = z.enum(CLUB_SONG_PRESET_IDS);
export type ClubSongPresetId = z.infer<typeof ClubSongPresetIdSchema>;

/** Hazır parça bu türden mi (marş listesindeki parça gol müziği olamaz, tersi de). */
export function isClubSongPreset(kind: ClubSongKind, presetId: string): boolean {
  return CLUB_SONG_PRESETS[kind].some((p) => p.id === presetId);
}

/** Hazır parçanın adı; bilinmiyorsa null. */
export function clubSongPresetTitle(presetId: string): string | null {
  for (const kind of CLUB_SONG_KINDS) {
    const found = CLUB_SONG_PRESETS[kind].find((p) => p.id === presetId);
    if (found) return found.title;
  }
  return null;
}

/**
 * Kulübün marşı ya da gol müziği. `upload` için `url` sunucunun verdiği MP3 adresidir (önbellek için
 * sürüm içerir, ör. `/api/clubs/<id>/songs/goal.mp3?v=3`).
 */
export const ClubSongSchema = z.discriminatedUnion("source", [
  z.object({ source: z.literal("preset"), presetId: ClubSongPresetIdSchema }).strict(),
  z.object({ source: z.literal("upload"), url: z.string().min(1) }).strict(),
]);
export type ClubSong = z.infer<typeof ClubSongSchema>;

/** Kulübün marşı ve gol müziği (seçilmemişse null). */
export const ClubSongsSchema = z
  .object({
    clubId: IdSchema,
    anthem: ClubSongSchema.nullable(),
    goal: ClubSongSchema.nullable(),
  })
  .strict();
export type ClubSongs = z.infer<typeof ClubSongsSchema>;

/**
 * Marş ya da gol müziği değiştirme gövdesi. `upload`: MP3 dosyasının base64 hali (önek yok); sunucu
 * MP3 olduğunu, süreyi (`CLUB_SONG_MAX_SECONDS`) ve boyutu (`CLUB_SONG_MAX_BYTES`) doğrular.
 * `none`: kaldırır.
 */
export const SetClubSongBodySchema = z.discriminatedUnion("source", [
  z.object({ source: z.literal("preset"), presetId: ClubSongPresetIdSchema }).strict(),
  z
    .object({
      source: z.literal("upload"),
      mp3Base64: z
        .string()
        .min(1)
        .max(Math.ceil((CLUB_SONG_MAX_BYTES.anthem * 4) / 3) + 4),
    })
    .strict(),
  z.object({ source: z.literal("none") }).strict(),
]);
export type SetClubSongBody = z.infer<typeof SetClubSongBodySchema>;
