import { randomBytes } from "node:crypto";

/** Yerel geliştirmenin admin şifresi (`.env.example` ve config varsayılanı). Üretimde reddedilir. */
export const DEV_SEED_ADMIN_PASSWORD = "admin12345";

/**
 * Seed tohumu. Verilmezse rastgeledir ve hiçbir yere yazılmaz: repo herkese açık olduğu için
 * sabit bir varsayılan tohum, başlangıç oyuncularının gizli değerlerini (PO, GK, yaşlanma
 * profili) herkesin koddan yeniden üretmesine izin verirdi. Aynı veriyi yerelde tekrar üretmek
 * için `--seed` açıkça verilir.
 */
export function resolveSeed(
  given: string | undefined,
  random: () => string = () => randomBytes(16).toString("hex"),
): string {
  return given ?? random();
}

/** Üretimde güvensiz seed seçeneklerini reddeder; sorun yoksa `null`, varsa hata metni döner. */
export function seedSafetyError(
  env: { NODE_ENV: string; SEED_ADMIN_PASSWORD: string },
  givenSeed: string | undefined,
): string | null {
  if (env.NODE_ENV !== "production") return null;
  if (givenSeed !== undefined) {
    return "Üretimde --seed verilemez: tohumu bilen herkes oyuncuların gizli değerlerini hesaplayabilir.";
  }
  if (env.SEED_ADMIN_PASSWORD === DEV_SEED_ADMIN_PASSWORD) {
    return "Üretimde SEED_ADMIN_PASSWORD ayarlanmalı: geliştirme şifresi repoda herkese açık.";
  }
  return null;
}
