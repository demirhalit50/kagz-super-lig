import { createHash } from "node:crypto";

/**
 * Doğrulanabilir fikstür kurası (GAME_DESIGN › Lig ve sezon yapısı).
 *
 * Kura tohumu yalnızca herkesin bildiği verilerden türetilir; admin dahil kimse "yeniden çek"
 * yapamaz ve isteyen herkes aynı kurayı yeniden hesaplayabilir:
 *
 *   tohum = sha256("kagz-fixture-draw:v1|<sezon>|<kulüp id'leri, sıralı, virgülle>|<önceki sezon özeti>")
 *   önceki sezon özeti = sha256(önceki sezonun bütün maç tohumları, sıralı, satır satır)
 *
 * Önceki sezonun maç tohumları maçlar oynandıkça açıklanır (commit-reveal); son maç oynanmadan
 * yeni sezonun kurası bilinemez. İlk sezonda özet yerine "genesis:<tuz>" yazılır: tuz sezon
 * başlarken rastgele üretilir ve işlem kaydında yayımlanır, böylece her **Ligi sıfırla** sonrası kura
 * farklı çıkar (Halit kararı, 2026-12-06). Tuzsuz eski 1. sezonlarda yalnızca "genesis".
 * Başlangıç tarihi bilerek tohumda YOKTUR: tarihi admin seçer, tarih deneyerek kura seçilemesin.
 *
 * Kura sırası: kulüpler sha256("<tohum>:<kulüp id>") değerine göre küçükten büyüğe dizilir.
 * Bu sıra hem fikstür eşleştirmesine girer hem de puan tablosunda son eşitlik ölçütüdür.
 */

export const DRAW_VERSION = "kagz-fixture-draw:v1";
/** İlk sezonda önceki sezon özeti yerine. */
export const GENESIS_DIGEST = "genesis";

/** 1. sezonun "önceki sezon özeti": tuz varsa `genesis:<tuz>`. */
export const genesisDigest = (salt: string | null) =>
  salt ? `${GENESIS_DIGEST}:${salt}` : GENESIS_DIGEST;

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

/** Bir sezonun bütün maç tohumlarının özeti (sıra önemsiz: tohumlar sıralanır). */
export function seasonDigest(matchSeeds: readonly string[]): string {
  return sha256([...matchSeeds].sort().join("\n"));
}

export function drawSeed(
  season: number,
  clubIds: readonly string[],
  previousSeasonDigest: string,
): string {
  return sha256(
    [DRAW_VERSION, String(season), [...clubIds].sort().join(","), previousSeasonDigest].join("|"),
  );
}

/** Kura sırası: verilen kulüplerin tohuma göre karıştırılmış, herkesçe hesaplanabilir dizilişi. */
export function drawOrder(clubIds: readonly string[], seed: string): string[] {
  return clubIds
    .map((id) => ({ id, key: sha256(`${seed}:${id}`) }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.id < b.id ? -1 : 1))
    .map((x) => x.id);
}
