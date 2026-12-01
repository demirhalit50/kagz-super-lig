import { describe, expect, it } from "vitest";
import { open, seal } from "./secret-box";
import {
  base32Decode,
  base32Encode,
  generateTotpSecret,
  hotp,
  otpauthUrl,
  totpAt,
  totpStep,
  verifyTotp,
} from "./totp";

/** RFC 6238 Ek B'nin SHA1 anahtarı ("12345678901234567890"). */
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890"));

describe("TOTP (RFC 6238)", () => {
  it("RFC test vektörleri (son 6 hane)", () => {
    const cases: [number, string][] = [
      [59, "287082"],
      [1111111109, "081804"],
      [1111111111, "050471"],
      [1234567890, "005924"],
      [2000000000, "279037"],
      [20000000000, "353130"],
    ];
    for (const [seconds, code] of cases) expect(totpAt(RFC_SECRET, seconds * 1000)).toBe(code);
  });

  it("RFC 4226 HOTP vektörleri", () => {
    const secret = Buffer.from("12345678901234567890");
    expect([0, 1, 2, 9].map((c) => hotp(secret, c))).toEqual([
      "755224",
      "287082",
      "359152",
      "520489",
    ]);
  });

  it("base32 gidip gelir; boşluk ve küçük harf kabul edilir", () => {
    expect(base32Encode(Buffer.from("foobar"))).toBe("MZXW6YTBOI");
    expect(base32Decode("mzxw 6ytb oi").toString()).toBe("foobar");
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Encode(base32Decode(secret))).toBe(secret);
    expect(() => base32Decode("abc!")).toThrow();
  });

  it("geçerli kod kabul edilir; bir adım kaymaya hoşgörü var, daha fazlasına yok", () => {
    const secret = generateTotpSecret();
    const now = 1_800_000_000_000;
    const step = totpStep(now);
    expect(verifyTotp(secret, totpAt(secret, now), now, null)).toBe(step);
    expect(verifyTotp(secret, totpAt(secret, now - 30_000), now, null)).toBe(step - 1);
    expect(verifyTotp(secret, totpAt(secret, now + 30_000), now, null)).toBe(step + 1);
    expect(verifyTotp(secret, totpAt(secret, now - 90_000), now, null)).toBeNull();
    expect(verifyTotp(secret, "000000", now, null)).toBeNull();
    expect(verifyTotp(secret, "12345", now, null)).toBeNull();
  });

  it("kullanılmış kod (ya da daha eskisi) yeniden kabul edilmez", () => {
    const secret = generateTotpSecret();
    const now = 1_800_000_000_000;
    const code = totpAt(secret, now);
    const step = verifyTotp(secret, code, now, null)!;
    expect(verifyTotp(secret, code, now, step)).toBeNull();
    expect(verifyTotp(secret, totpAt(secret, now - 30_000), now, step)).toBeNull();
    // Sonraki adımın kodu geçerli.
    expect(verifyTotp(secret, totpAt(secret, now + 30_000), now + 30_000, step)).toBe(step + 1);
  });

  it("otpauth adresi uygulamaların beklediği biçimde", () => {
    const url = new URL(otpauthUrl("JBSWY3DPEHPK3PXP", "admin@kagz.local"));
    expect(url.protocol).toBe("otpauth:");
    expect(url.host).toBe("totp");
    expect(decodeURIComponent(url.pathname)).toBe("/KAGZ Süper Lig:admin@kagz.local");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      secret: "JBSWY3DPEHPK3PXP",
      issuer: "KAGZ Süper Lig",
      algorithm: "SHA1",
      digits: "6",
      period: "30",
    });
  });
});

describe("gizli değer kutusu", () => {
  it("şifreler ve açar; her seferinde farklı çıktı", () => {
    const a = seal("JBSWY3DPEHPK3PXP", "session-secret-0123456789");
    const b = seal("JBSWY3DPEHPK3PXP", "session-secret-0123456789");
    expect(a).not.toBe(b);
    expect(a).not.toContain("JBSWY3DPEHPK3PXP");
    expect(open(a, "session-secret-0123456789")).toBe("JBSWY3DPEHPK3PXP");
  });

  it("yanlış anahtar, bozulmuş ya da biçimsiz değer açılmaz", () => {
    const sealed = seal("gizli", "dogru-anahtar-0123456789");
    expect(open(sealed, "yanlis-anahtar-0123456789")).toBeNull();
    const parts = sealed.split(".");
    parts[3] = Buffer.from("baska").toString("base64url");
    expect(open(parts.join("."), "dogru-anahtar-0123456789")).toBeNull();
    expect(open("duz-metin", "dogru-anahtar-0123456789")).toBeNull();
  });
});
