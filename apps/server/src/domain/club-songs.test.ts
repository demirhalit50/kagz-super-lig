import { describe, expect, it } from "vitest";
import { makeMp3 } from "../test/mp3";
import { makePng } from "../test/png";
import { checkClubSongMp3, readMp3, toClubSong } from "./club-songs";

const CLUB = "00000000-0000-4000-8000-000000000001";

describe("kulüp marşı ve gol müziği: MP3 denetimi", () => {
  it("süreyi karelerden bulur ve etiketleri atar", () => {
    const file = makeMp3(10, { id3: true, trailing: 128 });
    const mp3 = readMp3(file)!;
    expect(mp3.seconds).toBeCloseTo(10, 1);
    // ID3v2 (30 bayt) ve sondaki 128 bayt atıldı; ses ilk kareyle başlar.
    expect(mp3.audio.length).toBe(file.length - 30 - 128);
    expect(mp3.audio[0]).toBe(0xff);
  });

  it("MP3 olmayan dosya ya da sonuna büyük başka veri eklenmiş dosya reddedilir", () => {
    expect(readMp3(makePng(64, 64))).toBeNull();
    expect(readMp3(Buffer.alloc(5000))).toBeNull();
    expect(readMp3(makeMp3(5, { trailing: 20_000 }))).toBeNull();
    expect(checkClubSongMp3("goal", makePng(64, 64))).toEqual({ problem: "not_mp3" });
  });

  it("süre ve boyut sınırları türe göre (marş 30, gol müziği 15 sn; 600 / 300 KB)", () => {
    const ok = checkClubSongMp3("goal", makeMp3(15, { kbps: 128 }));
    expect("seconds" in ok && ok.seconds).toBeCloseTo(15, 1);
    expect(checkClubSongMp3("goal", makeMp3(16, { kbps: 64 }))).toEqual({ problem: "too_long" });
    expect(checkClubSongMp3("anthem", makeMp3(16, { kbps: 64 }))).not.toHaveProperty("problem");
    expect(checkClubSongMp3("anthem", makeMp3(31, { kbps: 64 }))).toEqual({ problem: "too_long" });
    expect(checkClubSongMp3("anthem", makeMp3(1, { kbps: 64 }))).toEqual({ problem: "too_short" });
    // 15 sn 192 kbit/sn ≈ 360 KB: gol müziği için büyük, marş için uygun.
    expect(checkClubSongMp3("goal", makeMp3(15, { kbps: 192 }))).toEqual({ problem: "too_big" });
    expect(checkClubSongMp3("anthem", makeMp3(15, { kbps: 192 }))).not.toHaveProperty("problem");
  });

  it("saklanan satır yanıta çevrilir", () => {
    expect(toClubSong(CLUB, undefined)).toBeNull();
    expect(
      toClubSong(CLUB, { kind: "goal", presetId: "fever", hasMp3: false, version: 0 }),
    ).toEqual({ source: "preset", presetId: "fever" });
    expect(
      toClubSong(CLUB, { kind: "goal", presetId: null, hasMp3: false, version: 2 }),
    ).toBeNull();
    expect(toClubSong(CLUB, { kind: "anthem", presetId: null, hasMp3: true, version: 3 })).toEqual({
      source: "upload",
      url: `/api/clubs/${CLUB}/songs/anthem.mp3?v=3`,
    });
  });
});
