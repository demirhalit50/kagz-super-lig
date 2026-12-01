import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/**
 * Veritabanında saklanan küçük gizli değerler (TOTP anahtarı) için şifreleme: AES-256-GCM,
 * anahtar `SESSION_SECRET`'ten türetilir. Veritabanı dökümü tek başına sızarsa ikinci faktör
 * ele geçmez. `SESSION_SECRET` değişirse eski değerler açılamaz (`open` null döner): admin
 * kurulumu `totp:reset` ile sıfırlayıp yeniden yapar.
 */
const VERSION = "v1";

const keyFrom = (secret: string) =>
  Buffer.from(hkdfSync("sha256", secret, Buffer.alloc(0), "kagz-secret-box-v1", 32));

export function seal(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(secret), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [VERSION, iv, cipher.getAuthTag(), data]
    .map((part) => (typeof part === "string" ? part : part.toString("base64url")))
    .join(".");
}

/** Şifreyi açar; biçim bozuksa ya da anahtar farklıysa null. */
export function open(sealed: string, secret: string): string | null {
  const [version, iv, tag, data] = sealed.split(".");
  if (version !== VERSION || !iv || !tag || data === undefined) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", keyFrom(secret), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(data, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}
