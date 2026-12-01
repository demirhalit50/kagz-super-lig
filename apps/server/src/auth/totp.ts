import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * TOTP (RFC 6238): HMAC-SHA1, 30 saniyelik adım, 6 hane. Google Authenticator, Aegis, 1Password
 * gibi uygulamalarla uyumlu. Dış bağımlılık yok.
 */

export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** Saat kaymasına hoşgörü: bir önceki ve bir sonraki adımın kodu da kabul edilir. */
const WINDOW = 1;

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Buffer {
  const clean = text.toUpperCase().replace(/[\s=-]/g, "");
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index < 0) throw new Error("Geçersiz base32");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** Yeni gizli anahtar (160 bit, base32). */
export const generateTotpSecret = (): string => base32Encode(randomBytes(20));

/** Sayaç için HOTP kodu (RFC 4226). */
export function hotp(secret: Uint8Array, counter: number): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1", secret).update(message).digest();
  const offset = mac[mac.length - 1]! & 15;
  const binary = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, "0");
}

export const totpStep = (nowMs: number): number => Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);

/** Verilen andaki kod (testler ve hata ayıklama için). */
export const totpAt = (secretBase32: string, nowMs: number): string =>
  hotp(base32Decode(secretBase32), totpStep(nowMs));

/**
 * Kodu doğrular. Kabul edilirse eşleşen adımı döner; değilse null.
 * `lastStep`: bu anahtarla en son kabul edilen adım. Aynı ya da daha eski adımın kodu yeniden
 * kabul edilmez (araya giren biri görülen kodu tekrar kullanamasın).
 */
export function verifyTotp(
  secretBase32: string,
  code: string,
  nowMs: number,
  lastStep: number | null,
): number | null {
  const secret = base32Decode(secretBase32);
  const given = Buffer.from(code);
  const current = totpStep(nowMs);
  for (let step = current - WINDOW; step <= current + WINDOW; step++) {
    if (lastStep !== null && step <= lastStep) continue;
    const expected = Buffer.from(hotp(secret, step));
    if (expected.length === given.length && timingSafeEqual(expected, given)) return step;
  }
  return null;
}

/** Uygulamaya eklemek için adres (QR koduna çevrilir). */
export function otpauthUrl(
  secretBase32: string,
  account: string,
  issuer = "KAGZ Süper Lig",
): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({
    secret: secretBase32,
    issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}
