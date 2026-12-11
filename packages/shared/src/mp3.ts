import {
  CLUB_SONG_MAX_BYTES,
  CLUB_SONG_MAX_SECONDS,
  CLUB_SONG_MIN_SECONDS,
  CLUB_SONG_SECONDS_TOLERANCE,
  type ClubSongKind,
} from "./club-songs";

/**
 * MP3 okuyucu (GAME_DESIGN › Ses ve müzik › Kulüp marşı ve gol müziği): yüklenen marşın ya da gol
 * müziğinin süresini kareleri sayarak bulur. Sunucu dosyayı kabul ederken, web yüklemeden önce
 * aynı kuralla denetler. Saf fonksiyonlar, Node'a bağlı değil.
 */

/** MPEG ses karesi başlığı (yalnızca Layer III, yani MP3). */
export interface Mp3FrameHeader {
  /** Karenin bayt uzunluğu (başlık dahil). */
  length: number;
  samples: number;
  sampleRate: number;
}

// Layer III bit hızları (kbit/sn); 0 "serbest" ve 15 geçersizdir, ikisi de kabul edilmez.
const BITRATES_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const BITRATES_V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const SAMPLE_RATES: Record<number, readonly number[]> = {
  3: [44100, 48000, 32000], // MPEG-1
  2: [22050, 24000, 16000], // MPEG-2
  0: [11025, 12000, 8000], // MPEG-2.5
};

/** `at` konumundaki 4 bayt geçerli bir MP3 kare başlığıysa onu çözer; değilse null. */
export function mp3FrameHeader(buf: Uint8Array, at: number): Mp3FrameHeader | null {
  if (at + 4 > buf.length) return null;
  const b1 = buf[at + 1]!;
  const b2 = buf[at + 2]!;
  if (buf[at] !== 0xff || (b1 & 0xe0) !== 0xe0) return null;
  const version = (b1 >> 3) & 0b11; // 3: MPEG-1, 2: MPEG-2, 0: MPEG-2.5, 1: geçersiz
  const layer = (b1 >> 1) & 0b11; // 1: Layer III
  if (version === 1 || layer !== 1) return null;
  const v1 = version === 3;
  const kbps = (v1 ? BITRATES_V1 : BITRATES_V2)[(b2 >> 4) & 0x0f]!;
  const sampleRate = SAMPLE_RATES[version]![(b2 >> 2) & 0b11];
  if (!kbps || !sampleRate) return null;
  const padding = (b2 >> 1) & 1;
  const length = Math.floor(((v1 ? 144 : 72) * kbps * 1000) / sampleRate) + padding;
  return { length, samples: v1 ? 1152 : 576, sampleRate };
}

/** Bu kadar kareden azı MP3 sayılmaz (yaklaşık 0,1 saniye). */
const MIN_FRAMES = 4;
/** Başta, etiketten sonra ilk kareyi ararken bakılan en çok dolgu. */
const MAX_LEADING_JUNK = 4096;
/** Sonda kabul edilen en çok etiket (ID3v1, APE, Lyrics3) baytı. */
const MAX_TRAILING_BYTES = 8192;

export interface Mp3Frames {
  seconds: number;
  /** Ses karelerinin başladığı ve bittiği bayt (etiketler bu aralığın dışında). */
  start: number;
  end: number;
}

/**
 * MP3'ün süresini kareleri tek tek sayarak bulur (değişken bit hızında da doğru). MP3 değilse
 * (kare dizisi bulunamazsa ya da kareden sonra büyük bir başka veri varsa) null.
 */
export function readMp3Frames(buf: Uint8Array): Mp3Frames | null {
  let i = 0;
  // ID3v2 etiketi: "ID3", sürüm (2 bayt), bayraklar, eşzamanlı (7 bitlik) 4 baytlık boyut.
  if (buf.length >= 10 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
    const size =
      ((buf[6]! & 0x7f) << 21) |
      ((buf[7]! & 0x7f) << 14) |
      ((buf[8]! & 0x7f) << 7) |
      (buf[9]! & 0x7f);
    i = 10 + size + (buf[5]! & 0x10 ? 10 : 0);
  }
  const searchEnd = Math.min(buf.length, i + MAX_LEADING_JUNK);
  let start = -1;
  // İlk kare: başlığı geçerli ve hemen ardından bir kare daha başlıyor (rastgele 0xFF eşleşmesi değil).
  for (; i < searchEnd; i++) {
    const h = mp3FrameHeader(buf, i);
    if (h && mp3FrameHeader(buf, i + h.length)) {
      start = i;
      break;
    }
  }
  if (start < 0) return null;
  let frames = 0;
  let seconds = 0;
  let end = start;
  while (end < buf.length) {
    const h = mp3FrameHeader(buf, end);
    if (!h || end + h.length > buf.length) break;
    frames++;
    seconds += h.samples / h.sampleRate;
    end += h.length;
  }
  if (frames < MIN_FRAMES || buf.length - end > MAX_TRAILING_BYTES) return null;
  return { seconds, start, end };
}

export type ClubSongProblem = "not_mp3" | "too_big" | "too_long" | "too_short";

/** Yüklenecek marşın ya da gol müziğinin denetimi: sorun varsa onun adı, yoksa MP3'ün kareleri. */
export function checkClubSongFile(
  kind: ClubSongKind,
  buf: Uint8Array,
): { problem: ClubSongProblem } | Mp3Frames {
  if (buf.length > CLUB_SONG_MAX_BYTES[kind]) return { problem: "too_big" };
  const mp3 = readMp3Frames(buf);
  if (!mp3) return { problem: "not_mp3" };
  if (mp3.seconds > CLUB_SONG_MAX_SECONDS[kind] + CLUB_SONG_SECONDS_TOLERANCE) {
    return { problem: "too_long" };
  }
  if (mp3.seconds < CLUB_SONG_MIN_SECONDS) return { problem: "too_short" };
  return mp3;
}

/** Sorunun kullanıcıya gösterilen açıklaması (sunucu hatası ve yükleme ekranı aynı metni kullanır). */
export function clubSongProblemMessage(kind: ClubSongKind, problem: ClubSongProblem): string {
  const label = kind === "anthem" ? "Marş" : "Gol müziği";
  switch (problem) {
    case "not_mp3":
      return "Dosya MP3 değil ya da bozuk";
    case "too_big":
      return `${label} en fazla ${CLUB_SONG_MAX_BYTES[kind] / 1024} KB olabilir`;
    case "too_long":
      return `${label} en fazla ${CLUB_SONG_MAX_SECONDS[kind]} saniye olabilir`;
    case "too_short":
      return `Dosya çok kısa (en az ${CLUB_SONG_MIN_SECONDS} saniye)`;
  }
}
