import { describe, expect, it } from "vitest";
import {
  CLUB_SONG_MAX_BYTES,
  CLUB_SONG_PRESET_IDS,
  ClubSongsSchema,
  SetClubSongBodySchema,
  clubSongPresetTitle,
  isClubSongPreset,
} from "./club-songs";

describe("kulüp marşı ve gol müziği", () => {
  it("hazır parça kimlikleri iki tür arasında da tekil", () => {
    expect(new Set(CLUB_SONG_PRESET_IDS).size).toBe(CLUB_SONG_PRESET_IDS.length);
    expect(isClubSongPreset("anthem", "hero")).toBe(true);
    expect(isClubSongPreset("goal", "hero")).toBe(false);
    expect(isClubSongPreset("goal", "fever")).toBe(true);
    expect(clubSongPresetTitle("fever")).toBe("Stadyum Ateşi");
    expect(clubSongPresetTitle("yok")).toBeNull();
  });

  it("gövde: hazır, yükleme ya da kaldırma; bilinmeyen parça ve fazla büyük dosya reddedilir", () => {
    expect(SetClubSongBodySchema.parse({ source: "preset", presetId: "legend" })).toEqual({
      source: "preset",
      presetId: "legend",
    });
    expect(SetClubSongBodySchema.safeParse({ source: "preset", presetId: "yok" }).success).toBe(
      false,
    );
    expect(SetClubSongBodySchema.parse({ source: "none" })).toEqual({ source: "none" });
    const tooBig = "A".repeat(Math.ceil((CLUB_SONG_MAX_BYTES.anthem * 4) / 3) + 8);
    expect(SetClubSongBodySchema.safeParse({ source: "upload", mp3Base64: tooBig }).success).toBe(
      false,
    );
  });

  it("yanıt: seçilmeyen parça null", () => {
    const songs = ClubSongsSchema.parse({
      clubId: "00000000-0000-4000-8000-000000000001",
      anthem: { source: "upload", url: "/api/clubs/x/songs/anthem.mp3?v=1" },
      goal: null,
    });
    expect(songs.goal).toBeNull();
  });
});
