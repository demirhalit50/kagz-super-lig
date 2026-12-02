import { createHmac } from "node:crypto";

/** Yerel geliştirme ve testlerin anahtarı. Üretimde reddedilir (bkz. `config.ts`). */
export const DEV_GAME_SEED_SECRET = "dev-only-game-seed-secret";

/**
 * Sunucuya özel, deterministik RNG tohumu: `HMAC-SHA256(GAME_SEED_SECRET, etiket)`.
 *
 * Aynı etiket ve anahtar her zaman aynı tohumu verir (iş iki kez çalışsa da sonuç değişmez),
 * ama anahtarı bilmeyen tohumu hesaplayamaz. Repo herkese açık olduğu için etiket tek başına
 * (sezon, hafta, oyuncu ya da kulüp id'si) tahmin edilebilir; gizli değer (PO, GK, yaşlanma
 * profili) üreten ya da sonucundan geri hesaplatan her RNG tohumunu buradan alır.
 *
 * Anahtar her çağrıda `process.env`'den okunur ki her giriş noktası (sunucu, işler, scriptler)
 * aynı anahtarı görsün; üretimde ayarlanmış olması `loadConfig` ile zorunludur. Anahtar
 * değişirse bundan sonraki sonuçlar değişir, kayıtlı geçmiş etkilenmez.
 */
export function secretSeed(label: string, secret: string = gameSeedSecret()): string {
  return createHmac("sha256", secret).update(label).digest("hex");
}

function gameSeedSecret(): string {
  return process.env.GAME_SEED_SECRET || DEV_GAME_SEED_SECRET;
}
