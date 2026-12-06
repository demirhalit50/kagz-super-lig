/**
 * Taban fiyat, maaş ve sözleşme süresi (GAME_DESIGN › Transfer: açık artırma; Hamıbıra kararı,
 * 2026-12-02). Hepsi oyuncunun MY'sine ve yaşına göre otomatik belirlenir, pazarlık yoktur. Saf
 * fonksiyonlar; sayılar `settings` › `auction.basePrice`, `auction.ageFactors`,
 * `economy.wageShare`, `contract.seasons` içindedir.
 */
export interface PricingRules {
  /** Taban fiyat: `base × growth^(MY − pivot) × yaş çarpanı`. */
  price: { base: number; growth: number; pivot: number };
  age: {
    youngTo: number;
    young: number;
    primeTo: number;
    prime: number;
    matureTo: number;
    mature: number;
    old: number;
  };
  /** Sezonluk maaş: taban fiyatın bu oranı. */
  wageShare: number;
  contract: { youngTo: number; young: number; primeTo: number; prime: number; old: number };
}

/** Fiyatlar 10 bin €'ya, maaşlar bin €'ya yuvarlanır (en az bir basamak). */
const PRICE_STEP = 10_000;
const WAGE_STEP = 1_000;
const roundTo = (value: number, step: number) => Math.max(step, Math.round(value / step) * step);

export function priceAgeFactor(age: number, rules: PricingRules): number {
  const a = rules.age;
  if (age <= a.youngTo) return a.young;
  if (age <= a.primeTo) return a.prime;
  return age <= a.matureTo ? a.mature : a.old;
}

/** Taban fiyat (€): MY ile üstel artar, yaşla düşer. */
export function basePrice(currentAbility: number, age: number, rules: PricingRules): number {
  const { base, growth, pivot } = rules.price;
  return roundTo(
    base * growth ** (currentAbility - pivot) * priceAgeFactor(age, rules),
    PRICE_STEP,
  );
}

/**
 * Lige direkt satış fiyatı (€): güncel taban fiyatın `rate`'i (Hamıbıra kararı, 2026-12-05;
 * `economy.quickSaleRate`, %75), taban fiyatın adımına yuvarlanır.
 */
export function quickSalePrice(
  player: { currentAbility: number; age: number },
  rules: PricingRules,
  rate: number,
): number {
  return roundTo(basePrice(player.currentAbility, player.age, rules) * rate, PRICE_STEP);
}

/** Sezonluk maaş (€). */
export function seasonSalary(currentAbility: number, age: number, rules: PricingRules): number {
  return roundTo(basePrice(currentAbility, age, rules) * rules.wageShare, WAGE_STEP);
}

/** Sözleşme süresi (sezon): gençler uzun, yaşlılar kısa sözleşme imzalar. */
export function contractSeasons(age: number, rules: PricingRules): number {
  const c = rules.contract;
  if (age <= c.youngTo) return c.young;
  return age <= c.primeTo ? c.prime : c.old;
}

/**
 * Başlangıç sözleşmesi (sezon; ilk kadrolar ve sezon başında sözleşmesi olmayanlar): yaş formülü
 * (`contractSeasons`) bir sezon kısa, aynı ya da bir sezon uzun, 1–3 arası; böylece bütün kadronun
 * sözleşmesi aynı sezon bitmez (Halit kararı, 2026-12-06). Hangisi olacağı oyuncu kimliğinden
 * (deterministik) gelir.
 */
export function initialContractSeasons(age: number, rules: PricingRules, key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  const offset = ((h >>> 0) % 3) - 1;
  return Math.min(3, Math.max(1, contractSeasons(age, rules) + offset));
}

/** Maaş tavanı (€): lig ortak gelirinin bir katı, 100 bin €'ya yuvarlanır. */
export function wageCap(leagueShare: number, multiple: number): number {
  return roundTo(leagueShare * multiple, 100_000);
}

/**
 * Sözleşmenin kalan sezonu. Sezon sürerken içinde bulunulan sezon da sayılır; sezon bittiyse
 * (yeni sezon henüz başlamadı) yalnızca sonraki sezonlar kalır.
 */
export function contractSeasonsLeft(
  contractUntilSeason: number | null,
  season: number,
  seasonEnded: boolean,
): number {
  if (contractUntilSeason === null) return 0;
  return Math.max(0, contractUntilSeason - season + (seasonEnded ? 0 : 1));
}

/** Serbest bırakma tazminatı (€): kalan sözleşme bedelinin `rate` kadarı, bin €'ya yuvarlanır. */
export function releaseCompensation(salary: number, seasonsLeft: number, rate: number): number {
  const amount = salary * seasonsLeft * rate;
  return amount <= 0 ? 0 : roundTo(amount, WAGE_STEP);
}

/** Satıştan kulübe kalan (€): bedelin `levyRate` kadarı lig ortak fonuna gider. */
export function saleProceeds(amount: number, levyRate: number): number {
  return Math.round(amount * (1 - levyRate));
}
