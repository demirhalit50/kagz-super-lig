import { createHash, randomBytes } from "node:crypto";

/**
 * Doğrulanabilir maçlar (GAME_DESIGN: Admin paneli ve güven).
 * 1. Commit: fikstür oluşurken seed üretilir, yalnızca sha256(seed) yayımlanır.
 * 2. Reveal: maç oynandıktan sonra seed açıklanır; herkes hash'i ve sonucu doğrulayabilir.
 */
export function generateMatchSeed(): string {
  return randomBytes(32).toString("hex");
}

export function hashSeed(seed: string): string {
  return createHash("sha256").update(seed, "utf8").digest("hex");
}

export function verifySeed(seed: string, seedHash: string): boolean {
  return hashSeed(seed) === seedHash;
}
