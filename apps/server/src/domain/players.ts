import { Rng, type EnginePlayer, type GeneratedPlayer } from "@kagz/engine";
import {
  ALL_ATTRIBUTES,
  PlayerPublicSchema,
  visibleAttributes,
  type AttributeProgress,
  type PlayerInternal,
  type PlayerPublic,
  type PotentialRange,
} from "@kagz/shared";
import type { players } from "../db/schema";
import { potentialRange, type PotentialView } from "./potential";
import { secretSeed } from "./secret-seed";

type FullRow = typeof players.$inferSelect;
/** Ekrana çıkarken okunan sütunlar: `players` satırı ya da henüz alınmamış genç önerisi. */
export type PlayerRow = Pick<
  FullRow,
  | "id"
  | "clubId"
  | "loanFromClubId"
  | "loanUntilSeason"
  | "firstName"
  | "lastName"
  | "age"
  | "position"
  | "shirtNumber"
  | "attributes"
  | "currentAbility"
  | "personality"
  | "injuredMatches"
  | "injuredUntil"
  | "suspendedMatches"
  | "yellowCards"
  | "retiresAfterSeason"
  | "retiredSeason"
  | "attributeProgress"
  | "potential"
  | "growthRate"
  | "agingProfile"
  | "rangeSeed"
  | "bigMomentsUsed"
>;

/** Veritabanı satırı → sunucu içi oyuncu (gizli değerler dahil). */
export function rowToInternal(row: PlayerRow): PlayerInternal {
  return {
    id: row.id,
    clubId: row.clubId,
    ...(row.loanFromClubId !== null && row.loanUntilSeason !== null
      ? { loan: { fromClubId: row.loanFromClubId, untilSeason: row.loanUntilSeason } }
      : {}),
    firstName: row.firstName,
    lastName: row.lastName,
    age: row.age,
    position: row.position,
    shirtNumber: row.shirtNumber,
    attributes: row.attributes,
    currentAbility: row.currentAbility,
    personality: row.personality,
    injuredMatches: row.injuredMatches,
    injuredUntil: row.injuredUntil?.toISOString() ?? null,
    suspendedMatches: row.suspendedMatches,
    yellowCards: row.yellowCards,
    ...(row.retiresAfterSeason !== null ? { retiresAfterSeason: row.retiresAfterSeason } : {}),
    ...(row.retiredSeason !== null ? { retiredSeason: row.retiredSeason } : {}),
    attributeProgress: row.attributeProgress,
    potential: row.potential,
    growthRate: row.growthRate,
    agingProfile: row.agingProfile,
  };
}

/**
 * Oyuncunun görünen özellikleri: tam puan + ara puan (GAME_DESIGN › Oyuncu modeli › Ara puanlar).
 * Ekrana ve maça giden değer budur; ham kesirli ilerleme sunucuda kalır.
 */
export const visibleAttributesOf = (p: Pick<PlayerInternal, "attributes" | "attributeProgress">) =>
  visibleAttributes(p.attributes, p.attributeProgress ?? {});

/**
 * Sunucu içi oyuncu → istemciye gidebilecek oyuncu. Gizli değerler (PO, GK, yaşlanma profili, ham
 * kesirli ilerleme) burada düşer; PO yalnızca aralık, ilerleme yalnızca ara puan olarak döner.
 * Alanlar tek tek kopyalanır (spread YOK), böylece PlayerInternal'a eklenen yeni bir gizli alan
 * yanlışlıkla sızmaz.
 */
export function toPublicPlayer(p: PlayerInternal, range: PotentialRange): PlayerPublic {
  return PlayerPublicSchema.parse({
    id: p.id,
    clubId: p.clubId,
    // Kiralık oynadığı ve sahibi herkese açıktır (GAME_DESIGN › Kiralık oyuncu).
    ...(p.loan !== undefined
      ? { loan: { fromClubId: p.loan.fromClubId, untilSeason: p.loan.untilSeason } }
      : {}),
    firstName: p.firstName,
    lastName: p.lastName,
    age: p.age,
    position: p.position,
    shirtNumber: p.shirtNumber,
    attributes: visibleAttributesOf(p),
    currentAbility: p.currentAbility,
    personality: p.personality,
    // Sakatlık ve ceza herkese açıktır (GAME_DESIGN › Sakatlık ve kart cezaları).
    ...(p.injuredMatches !== undefined ? { injuredMatches: p.injuredMatches } : {}),
    ...(p.injuredUntil !== undefined ? { injuredUntil: p.injuredUntil } : {}),
    ...(p.suspendedMatches !== undefined ? { suspendedMatches: p.suspendedMatches } : {}),
    ...(p.yellowCards !== undefined ? { yellowCards: p.yellowCards } : {}),
    // Emeklilik duyurusu ve emeklilik herkese açıktır.
    ...(p.retiresAfterSeason !== undefined ? { retiresAfterSeason: p.retiresAfterSeason } : {}),
    ...(p.retiredSeason !== undefined ? { retiredSeason: p.retiredSeason } : {}),
    potentialRange: range,
  });
}

/**
 * Veritabanı satırı → istemciye gidebilecek oyuncu. Potansiyel aralığı bakanın hocasına göre
 * (`view`) ve oyuncunun gizli tohumuyla hesaplanır (domain/potential.ts).
 */
export function rowToPublic(row: PlayerRow, view: PotentialView): PlayerPublic {
  return toPublicPlayer(
    rowToInternal(row),
    potentialRange(
      {
        potential: row.potential,
        currentAbility: row.currentAbility,
        seed: row.rangeSeed,
        epoch: row.bigMomentsUsed,
      },
      view,
    ),
  );
}

/**
 * Motor girdisi: yalnızca görünen değerler. Özellikler ekrandakiyle aynıdır (tam puan + ara puan):
 * 72 yazan oyuncu maçta da 72 oynar. Kişilik oyuncu profilinde herkese açıktır; maça küçük
 * etkileri vardır (GAME_DESIGN › Kişilik maçta).
 */
export function toEnginePlayer(p: PlayerInternal): EnginePlayer {
  return {
    id: p.id,
    name: `${p.firstName} ${p.lastName}`,
    shirtNumber: p.shirtNumber,
    position: p.position,
    age: p.age,
    attributes: visibleAttributesOf(p),
    personality: p.personality,
  };
}

/**
 * Yeni üretilen oyuncunun başlangıç ilerlemesi: her özellik rastgele bir yerden başlar (gelişimdeki
 * kuralın aynısı: yoksa bütün özellikler aynı gün artar). Üretim anında verilir ki ara puanlar ilk
 * antrenman sabahı topluca belirmesin ve botlar ile havuz oyuncuları da menajerli kulüplerle aynı
 * ölçüde ara puan taşısın.
 *
 * Ara puan ekranda görünür; bu yüzden tohum yalnızca oyuncunun AÇIK verisinden (ad, yaş, mevki,
 * özellikler) ve sunucu anahtarından türetilir (`secretSeed`): gizli değerler (PO, GK) tohuma
 * girmez, anahtarı bilmeyen de ilerlemeyi hesaplayamaz. Aynı üretim aynı sunucuda her zaman aynı
 * ilerlemeyi verir; üretimin RNG akışı değişmez.
 */
export function initialAttributeProgress(
  g: Pick<GeneratedPlayer, "firstName" | "lastName" | "age" | "position" | "attributes">,
): AttributeProgress {
  const rng = new Rng(
    secretSeed(
      `initial-progress:${g.firstName}:${g.lastName}:${g.age}:${g.position}:${JSON.stringify(g.attributes)}`,
    ),
  );
  const progress: AttributeProgress = {};
  for (const key of ALL_ATTRIBUTES) progress[key] = Math.round(rng.next() * 0.999 * 1e4) / 1e4;
  return progress;
}

/** Üretilmiş kadro → `players` tablosu satırları (A takım; forma numarası kadro sırasıyla). */
export function squadRows(
  clubId: string,
  squad: readonly GeneratedPlayer[],
): (typeof players.$inferInsert)[] {
  return squad.map((p, i) => ({
    clubId,
    firstName: p.firstName,
    lastName: p.lastName,
    age: p.age,
    position: p.position,
    shirtNumber: i + 1,
    attributes: p.attributes,
    attributeProgress: initialAttributeProgress(p),
    currentAbility: p.currentAbility,
    personality: p.personality,
    potential: p.potential,
    growthRate: p.growthRate,
    agingProfile: p.agingProfile,
  }));
}
