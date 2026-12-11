import { describe, expect, it } from "vitest";
import { checkClubSongFile, clubSongProblemMessage, mp3FrameHeader, readMp3Frames } from "./mp3";

/** MPEG-1 Layer III, 44,1 kHz, 128 kbit/sn kareleri (başlık + sıfır). */
function mp3(seconds: number, opts: { id3?: number; trailing?: number; kbpsIndex?: number } = {}) {
  const kbps = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192][opts.kbpsIndex ?? 9]!;
  const length = Math.floor((144 * kbps * 1000) / 44100);
  const frames = Math.ceil((seconds * 44100) / 1152);
  const id3 = opts.id3 ?? 0;
  const lead = id3 ? 10 + id3 : 0;
  const out = new Uint8Array(lead + frames * length + (opts.trailing ?? 0));
  if (id3) out.set([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, id3]);
  for (let f = 0; f < frames; f++) {
    out.set([0xff, 0xfb, (opts.kbpsIndex ?? 9) << 4, 0x44], lead + f * length);
  }
  return out;
}

describe("MP3 okuyucu", () => {
  it("kare başlığı: MPEG-1 Layer III 128 kbit/sn 44,1 kHz = 417 bayt", () => {
    expect(mp3FrameHeader(new Uint8Array([0xff, 0xfb, 0x90, 0x44]), 0)).toEqual({
      length: 417,
      samples: 1152,
      sampleRate: 44100,
    });
    // Layer II ve geçersiz bit hızı kabul edilmez.
    expect(mp3FrameHeader(new Uint8Array([0xff, 0xfd, 0x90, 0x44]), 0)).toBeNull();
    expect(mp3FrameHeader(new Uint8Array([0xff, 0xfb, 0xf0, 0x44]), 0)).toBeNull();
  });

  it("süreyi karelerden bulur; etiketler sesin dışında kalır", () => {
    const file = mp3(10, { id3: 20, trailing: 128 });
    const r = readMp3Frames(file)!;
    expect(r.seconds).toBeCloseTo(10, 1);
    expect(r.start).toBe(30);
    expect(r.end).toBe(file.length - 128);
    expect(readMp3Frames(new Uint8Array(5000))).toBeNull();
    expect(readMp3Frames(mp3(5, { trailing: 20_000 }))).toBeNull();
  });

  it("marş 30, gol müziği 15 saniyeye kadar; en az 2 saniye", () => {
    expect(checkClubSongFile("goal", mp3(15))).not.toHaveProperty("problem");
    expect(checkClubSongFile("goal", mp3(16, { kbpsIndex: 5 }))).toEqual({ problem: "too_long" });
    expect(checkClubSongFile("anthem", mp3(29, { kbpsIndex: 5 }))).not.toHaveProperty("problem");
    expect(checkClubSongFile("anthem", mp3(1))).toEqual({ problem: "too_short" });
    // 15 sn 192 kbit/sn ≈ 360 KB: gol müziği için büyük.
    expect(checkClubSongFile("goal", mp3(15, { kbpsIndex: 11 }))).toEqual({ problem: "too_big" });
    expect(clubSongProblemMessage("goal", "too_big")).toBe("Gol müziği en fazla 300 KB olabilir");
    expect(clubSongProblemMessage("anthem", "too_long")).toBe("Marş en fazla 30 saniye olabilir");
  });
});
