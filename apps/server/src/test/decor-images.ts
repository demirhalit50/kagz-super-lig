/** Testler için asgari görsel dosyaları (özel pankart). */

/** Asgari PNG: imza, IHDR (ölçü), IDAT, IEND (CRC denetlenmez). */
export function fakePng(width: number, height: number, extra = 0): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    return Buffer.concat([len, Buffer.from(type, "ascii"), data, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", Buffer.alloc(10 + extra)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Asgari JPEG: SOI, APP0, SOF0 (ölçü), SOS, veri, EOI. */
export function fakeJpeg(width: number, height: number): Buffer {
  const sof = Buffer.from([
    0xff,
    0xc0,
    0x00,
    0x0b,
    0x08,
    height >> 8,
    height & 0xff,
    width >> 8,
    width & 0xff,
    0x01,
    0x01,
    0x11,
    0x00,
  ]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    Buffer.from([0xff, 0xe0, 0x00, 0x04, 0x00, 0x00]),
    sof,
    Buffer.from([0xff, 0xda, 0x00, 0x02, 0x12, 0x34, 0x56]),
    Buffer.from([0xff, 0xd9]),
  ]);
}
