/**
 * Testler için yapay MP3: MPEG-1 Layer III, 44,1 kHz kareleri (başlık + sıfır). Yalnızca başlıklar
 * okunduğu için çalınabilir olması gerekmez. Bit hızı 32–320 kbit/sn (Layer III tablosundan).
 */
const BITRATE_INDEX: Record<number, number> = {
  32: 1,
  64: 5,
  96: 7,
  128: 9,
  192: 11,
  320: 14,
};

export function makeMp3(
  seconds: number,
  opts: { kbps?: number; id3?: boolean; trailing?: number } = {},
): Buffer {
  const kbps = opts.kbps ?? 128;
  const length = Math.floor((144 * kbps * 1000) / 44100);
  const frames = Math.ceil((seconds * 44100) / 1152);
  const frame = Buffer.alloc(length);
  frame[0] = 0xff;
  frame[1] = 0xfb; // MPEG-1, Layer III, CRC yok
  frame[2] = BITRATE_INDEX[kbps]! << 4; // 44,1 kHz, dolgu yok
  frame[3] = 0x44;
  const parts: Buffer[] = [];
  if (opts.id3) {
    // ID3v2.3 etiketi: 20 baytlık gövde (ör. başlık).
    const body = Buffer.alloc(20, 0x41);
    parts.push(Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, body.length]), body);
  }
  for (let i = 0; i < frames; i++) parts.push(frame);
  if (opts.trailing) parts.push(Buffer.alloc(opts.trailing, 0x54));
  return Buffer.concat(parts);
}
