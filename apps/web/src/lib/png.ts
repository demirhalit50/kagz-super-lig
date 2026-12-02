import { CREST_IMAGE_MAX_BYTES, CREST_IMAGE_SIZE } from "@kagz/shared";

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** PNG imzası ve IHDR'deki ölçüler; PNG değilse null. */
export function readPngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24 || SIGNATURE.some((b, i) => bytes[i] !== b)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

export type CrestImageProblem = "not_png" | "too_big" | "wrong_size";

/** Yüklenecek arma dosyası kurallara uyuyor mu (GAME_DESIGN › Kulüp arması)? */
export function checkCrestImage(bytes: Uint8Array): CrestImageProblem | null {
  const size = readPngSize(bytes);
  if (!size) return "not_png";
  if (bytes.length > CREST_IMAGE_MAX_BYTES) return "too_big";
  if (size.width !== CREST_IMAGE_SIZE || size.height !== CREST_IMAGE_SIZE) return "wrong_size";
  return null;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export function base64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Dosyanın baytları (FileReader: eski tarayıcılarda ve testte de çalışır). */
export function readFileBytes(file: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = () => reject(r.error ?? new Error("Dosya okunamadı"));
    r.readAsArrayBuffer(file);
  });
}
