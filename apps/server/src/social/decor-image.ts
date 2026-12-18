import { DECOR_IMAGE_HEIGHT, DECOR_IMAGE_MAX_BYTES, DECOR_IMAGE_WIDTH } from "@kagz/shared";

/**
 * Özel pankart görselinin denetimi (GAME_DESIGN › Kara market: stadyum süsleri): 1024×256, PNG ya
 * da JPEG, en fazla 300 KB. Yalnızca başlığa bakılmaz: dosyanın yapısı baştan sona yürünür ve
 * sonuna başka veri eklenmiş dosya reddedilir.
 */

export type DecorImageProblem = "bad_format" | "too_big" | "wrong_size";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** PNG'nin ölçüsü; yapı bozuksa null. */
export function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 8 || PNG_SIGNATURE.some((b, i) => bytes[i] !== b)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 8;
  let size: { width: number; height: number } | null = null;
  let data = false;
  for (;;) {
    if (at + 12 > bytes.length) return null;
    const length = view.getUint32(at);
    const type = String.fromCharCode(
      bytes[at + 4]!,
      bytes[at + 5]!,
      bytes[at + 6]!,
      bytes[at + 7]!,
    );
    const end = at + 12 + length;
    if (end > bytes.length) return null;
    if (size === null) {
      if (type !== "IHDR" || length !== 13) return null;
      size = { width: view.getUint32(at + 8), height: view.getUint32(at + 12) };
    } else if (type === "IDAT") {
      data = true;
    } else if (type === "IEND") {
      return length === 0 && end === bytes.length && data ? size : null;
    }
    at = end;
  }
}

/** JPEG'in ölçüsü (SOF bölümünden); yapı bozuksa ya da EOI ile bitmiyorsa null. */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  const n = bytes.length;
  if (n < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  if (bytes[n - 2] !== 0xff || bytes[n - 1] !== 0xd9) return null;
  let at = 2;
  while (at + 4 <= n) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1]!;
    if (marker === 0xff) {
      at += 1; // dolgu baytı
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null; // SOF'tan önce veri ya da bitiş
    const length = (bytes[at + 2]! << 8) | bytes[at + 3]!;
    if (length < 2 || at + 2 + length > n) return null;
    const sof = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (sof) {
      if (length < 7) return null;
      return {
        height: (bytes[at + 5]! << 8) | bytes[at + 6]!,
        width: (bytes[at + 7]! << 8) | bytes[at + 8]!,
      };
    }
    at += 2 + length;
  }
  return null;
}

export function checkDecorImage(
  bytes: Uint8Array,
  mime: "image/png" | "image/jpeg",
): DecorImageProblem | null {
  const size = mime === "image/png" ? pngSize(bytes) : jpegSize(bytes);
  if (!size) return "bad_format";
  if (bytes.length > DECOR_IMAGE_MAX_BYTES) return "too_big";
  return size.width === DECOR_IMAGE_WIDTH && size.height === DECOR_IMAGE_HEIGHT
    ? null
    : "wrong_size";
}
