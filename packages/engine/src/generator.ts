import type {
  AgingProfile,
  AttributeKey,
  Attributes,
  Personality,
  PlayerInternal,
  Position,
} from "@kagz/shared";
import { POSITION_WEIGHTS, computeCurrentAbility } from "./ability";
import { FORMATION_SLOTS } from "./formations";
import { autoPickTactic, positionPenalty } from "./lineup";
import { FIRST_NAMES, LAST_NAMES } from "./names";
import { Rng } from "./rng";

/**
 * Oyuncu üretici varsayılanları. GAME_DESIGN: Oyuncu modeli.
 * Sunucu bunları `settings` tablosundaki değerlerle geçersiz kılabilir.
 */
export interface GeneratorConfig {
  /** PO çan eğrisi ortalaması. */
  potentialMean: number;
  /** PO standart sapması. 12,2 → oyuncuların yaklaşık %2'si 85 üstü. */
  potentialSd: number;
  potentialMin: number;
  potentialMax: number;
  /** GK (gelişim katsayısı) aralığı ve dağılımı. */
  growthRateMin: number;
  growthRateMax: number;
  growthRateSd: number;
  /** Yaşlanma profili olasılıkları. */
  agingWeights: Record<AgingProfile, number>;
  /** Kişilik olasılıkları (GAME_DESIGN › Kişilik; kullanıcı isteği, 2026-12-07). */
  personalityWeights: Record<Personality, number>;
}

export const DEFAULT_GENERATOR_CONFIG: GeneratorConfig = {
  potentialMean: 60,
  potentialSd: 12.2,
  potentialMin: 30,
  potentialMax: 99,
  growthRateMin: 0.6,
  growthRateMax: 1.4,
  growthRateSd: 0.15,
  agingWeights: { early: 0.2, normal: 0.6, late: 0.2 },
  personalityWeights: {
    standard: 0.6,
    professional: 0.15,
    ambitious: 0.1,
    mediaDarling: 0.08,
    lazy: 0.07,
  },
};

export type GeneratedPlayer = Omit<PlayerInternal, "id" | "clubId" | "shirtNumber">;

export interface GeneratePlayerOptions {
  position: Position;
  age?: number;
  /** Verilirse PO çan eğrisinden çekilmez. */
  potential?: number;
  config?: Partial<GeneratorConfig>;
  /**
   * MY tabanı (GAME_DESIGN › Başlangıç A takımı): MY bunun altına inmez, potansiyel MY'nin en az 1
   * üstündedir. Verilmezse taban yok (yaşa göre MY).
   */
  minAbility?: number;
  /**
   * Olgunluk, 0–1: oyuncu yaş eğrisinin ötesinde potansiyeline ne kadar yaklaşır (0 yaş eğrisi,
   * 1 MY ≈ PO). Başlangıç kadrosunda PO ortalaması değişmeden kadro güçlensin diye.
   */
  maturity?: number;
}

export const ATTRIBUTE_GROUPS = {
  technical: ["passing", "shooting", "dribbling", "crossing", "firstTouch", "heading", "tackling"],
  mental: ["vision", "positioning", "decisions", "composure", "workRate"],
  physical: ["pace", "stamina", "strength", "agility"],
  goalkeeping: ["reflexes", "gkPositioning", "handling", "rushingOut"],
} as const satisfies Record<keyof Attributes, readonly AttributeKey[]>;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Yaşa göre PO'nun ne kadarına ulaşıldığı (başlangıç üretimi için). */
function ageProgress(age: number): number {
  if (age <= 16) return 0.55;
  if (age >= 27) return age >= 31 ? 0.95 : 0.97;
  return 0.55 + ((age - 16) / 11) * 0.42;
}

/**
 * Mevkiye göre özellik çarpanı: 1 ana özellik, ~0,75 yan, düşük ilgisiz. MY ağırlığı 5'in üstündeki
 * özellik (ölçümden gelen tabloda olabilir) 5 gibi sayılır: oyuncu tek özelliğe yığılmasın.
 */
function attributeMultiplier(position: Position, key: AttributeKey): number {
  const w = Math.min(POSITION_WEIGHTS[position][key] ?? 0, 5);
  const isGkAttr = (ATTRIBUTE_GROUPS.goalkeeping as readonly string[]).includes(key);
  if (position === "GK") {
    if (w) return 0.9 + w * 0.04;
    return isGkAttr ? 1 : 0.45;
  }
  if (isGkAttr) return 0.12;
  if (w) return 0.9 + w * 0.04;
  return 0.72;
}

function buildAttributes(rng: Rng, position: Position, targetCa: number): Attributes {
  const target20 = 1 + ((targetCa - 1) / 99) * 19;
  const raw: Record<string, number> = {};
  for (const keys of Object.values(ATTRIBUTE_GROUPS)) {
    for (const key of keys) {
      raw[key] = target20 * attributeMultiplier(position, key) + rng.normal(0, 1.6);
    }
  }
  const toAttributes = (): Attributes => {
    const out = {} as Record<keyof Attributes, Record<string, number>>;
    for (const [group, keys] of Object.entries(ATTRIBUTE_GROUPS) as [
      keyof Attributes,
      readonly AttributeKey[],
    ][]) {
      out[group] = {};
      for (const key of keys) out[group][key] = clamp(Math.round(raw[key]!), 1, 20);
    }
    return out as unknown as Attributes;
  };
  // MY hedefe yaklaşsın diye ana özellikleri birkaç adımda kaydır.
  for (let i = 0; i < 4; i++) {
    const diff = targetCa - computeCurrentAbility(toAttributes(), position);
    if (Math.abs(diff) <= 1) break;
    const delta = (diff / 99) * 19;
    for (const key of Object.keys(POSITION_WEIGHTS[position])) raw[key] = raw[key]! + delta;
  }
  return toAttributes();
}

export function generateName(rng: Rng): { firstName: string; lastName: string } {
  return { firstName: rng.pick(FIRST_NAMES), lastName: rng.pick(LAST_NAMES) };
}

export function generatePlayer(rng: Rng, options: GeneratePlayerOptions): GeneratedPlayer {
  const cfg = { ...DEFAULT_GENERATOR_CONFIG, ...options.config };
  const age = options.age ?? rng.int(17, 33);
  const { firstName, lastName } = generateName(rng);

  // Gizli değerler: PO ve GK birbirinden bağımsız üretilir.
  let potential =
    options.potential ??
    Math.round(
      clamp(rng.normal(cfg.potentialMean, cfg.potentialSd), cfg.potentialMin, cfg.potentialMax),
    );
  const growthRate =
    Math.round(clamp(rng.normal(1, cfg.growthRateSd), cfg.growthRateMin, cfg.growthRateMax) * 100) /
    100;
  const agingProfile = rng.weighted(["early", "normal", "late"] as const, [
    cfg.agingWeights.early,
    cfg.agingWeights.normal,
    cfg.agingWeights.late,
  ]);
  const personalities = Object.keys(cfg.personalityWeights) as Personality[];
  const personality = rng.weighted(
    personalities,
    personalities.map((p) => cfg.personalityWeights[p]),
  );

  const progress = ageProgress(age);
  const reach = progress + (1 - progress) * clamp(options.maturity ?? 0, 0, 1);
  const floor =
    options.minAbility === undefined
      ? undefined
      : clamp(Math.round(options.minAbility), 15, cfg.potentialMax);
  const lowest = floor ?? 15;
  const targetCa = clamp(
    Math.round(potential * reach + rng.normal(0, 3)),
    lowest,
    Math.max(potential, lowest),
  );
  let attributes = buildAttributes(rng, options.position, targetCa);
  let currentAbility = computeCurrentAbility(attributes, options.position);
  // Üretim kesikli: MY hedefin biraz altında kalabilir; taban varsa hedef artırılarak yeniden kurulur.
  for (let bump = 1; floor !== undefined && currentAbility < floor && bump <= 4; bump++) {
    attributes = buildAttributes(rng, options.position, targetCa + bump);
    currentAbility = computeCurrentAbility(attributes, options.position);
  }
  // Değişmez: MY hiçbir zaman PO'yu geçemez. Tabanlı (başlangıç) kadroda PO MY'nin üstündedir.
  potential = Math.max(potential, currentAbility);
  if (floor !== undefined) {
    potential = Math.max(potential, Math.min(cfg.potentialMax, currentAbility + 1));
  }

  return {
    firstName,
    lastName,
    age,
    position: options.position,
    attributes,
    currentAbility,
    personality,
    potential,
    growthRate,
    agingProfile,
  };
}

/** 20 kişilik kadro şablonu: 2 KL, 4 STP, 2 bek, 7 orta saha, 2 kanat, 3 forvet. */
export const SQUAD_TEMPLATE: Position[] = [
  "GK",
  "GK",
  "CB",
  "CB",
  "CB",
  "CB",
  "LB",
  "RB",
  "DM",
  "CM",
  "CM",
  "CM",
  "AM",
  "LM",
  "RM",
  "LW",
  "RW",
  "ST",
  "ST",
  "ST",
];

/** Kadro için yaş: çoğunluk 21–29, birkaç genç ve tecrübeli. */
function squadAge(rng: Rng): number {
  return rng.weighted(
    [18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34],
    [2, 3, 4, 6, 7, 8, 8, 8, 8, 7, 7, 6, 5, 4, 3, 2, 1],
  );
}

/** Kadro üretiminin başlangıç kadrosu kuralları (bkz. `GeneratePlayerOptions`). */
export interface SquadOptions {
  minAbility?: number;
  maturity?: number;
}

export function generateSquad(
  rng: Rng,
  config?: Partial<GeneratorConfig>,
  options: SquadOptions = {},
): GeneratedPlayer[] {
  return SQUAD_TEMPLATE.map((position) =>
    generatePlayer(rng, { position, age: squadAge(rng), config, ...options }),
  );
}

/** Dengelemede ilk 11'i ölçmek için kullanılan formasyon (otomatik dizilimin varsayılanı). */
const BALANCE_FORMATION = "4-4-2" as const;

/**
 * Bir kadronun ilk 11 gücü: otomatik dizilimdeki oyuncuların ortalama MY'si, mevkisi dışında
 * oynayanlar için uygunluk cezası düşülerek. Maçı ilk 11 oynadığı için denge bununla ölçülür.
 * Bir oyuncunun yuvadaki gücü en az 1'dir (yuva gücü ölçeği 1–100): kalecisi olmayan kadroda
 * kaleye geçen saha oyuncusu (kaleci ↔ saha cezası "oynamaz" demek için çok büyük) 1 sayılır.
 */
export function startingElevenStrength(
  squad: readonly Pick<GeneratedPlayer, "position" | "currentAbility">[],
): number {
  const tactic = autoPickTactic(
    squad.map((p, i) => ({
      id: String(i),
      position: p.position,
      currentAbility: p.currentAbility,
    })),
    BALANCE_FORMATION,
  );
  const slots = FORMATION_SLOTS[BALANCE_FORMATION];
  let sum = 0;
  for (const entry of tactic.lineup) {
    const p = squad[Number(entry.playerId)]!;
    sum += Math.max(1, p.currentAbility - positionPenalty(p.position, slots[entry.slot]!.position));
  }
  return sum / tactic.lineup.length;
}

/**
 * Belirli bir güçte (MY) tek oyuncu: emekli olan bot oyuncusunun yerine gelen oyuncu ve kadrosu
 * eksik kalan kulübe verilen dolgu oyuncusu için. Potansiyeli MY'nin en çok `growthRoom` üstündedir
 * (bot kadrosu kendiliğinden güçlenmesin). Aynı RNG her zaman aynı oyuncuyu verir.
 */
export function playerOfAbility(
  rng: Rng,
  options: { position: Position; age: number; ability: number; growthRoom?: number },
  config: Partial<GeneratorConfig> = {},
): GeneratedPlayer {
  const cfg = { ...DEFAULT_GENERATOR_CONFIG, ...config };
  const { firstName, lastName } = generateName(rng);
  const target = clamp(Math.round(options.ability), 15, cfg.potentialMax);
  const attributes = buildAttributes(rng, options.position, target);
  const currentAbility = computeCurrentAbility(attributes, options.position);
  const growthRate =
    Math.round(clamp(rng.normal(1, cfg.growthRateSd), cfg.growthRateMin, cfg.growthRateMax) * 100) /
    100;
  const agingProfile = rng.weighted(["early", "normal", "late"] as const, [
    cfg.agingWeights.early,
    cfg.agingWeights.normal,
    cfg.agingWeights.late,
  ]);
  const personalities = Object.keys(cfg.personalityWeights) as Personality[];
  const personality = rng.weighted(
    personalities,
    personalities.map((p) => cfg.personalityWeights[p]),
  );
  return {
    firstName,
    lastName,
    age: options.age,
    position: options.position,
    attributes,
    currentAbility,
    personality,
    potential: Math.min(cfg.potentialMax, currentAbility + rng.int(0, options.growthRoom ?? 3)),
    growthRate,
    agingProfile,
  };
}

/** PAF'a gelen gençler (GAME_DESIGN › PAF takım ve altyapı). */
export interface YouthIntakeOptions {
  count: number;
  /** Gençlerin ortalama potansiyeli (wonderkid'ler hariç). */
  averagePotential: number;
  /** Genç başına wonderkid (PO 85+) ihtimali, 0–1. */
  wonderkidChance: number;
  /** Yaş aralığı (dahil). */
  ageMin: number;
  ageMax: number;
  /** Potansiyelin ortalama çevresindeki yayılımı. */
  potentialSd?: number;
  /** Kadroda zaten bulunan mevkiler: yeni gençler eksik mevkilere öncelik verir. */
  have?: readonly Position[];
  /**
   * "Hazır genç" ihtimali (0–1; GAME_DESIGN › PAF takım ve altyapı › Hazır genç): yaşıtlarından
   * erken gelişmiş genç. MY'si potansiyele daha yakın üretilir (`readyMaturity`). Verilmezse ya da
   * 0'sa zar atılmaz (eski üretimle aynı sıra).
   */
  readyChance?: number;
  /**
   * Hazır gencin olgunluğu: yaş ilerlemesi ile potansiyelin kendisi arasındaki yolun ne kadarının
   * yürünmüş olduğu, [en az, en çok]. Varsayılan [0,4, 0,7]: 16 yaşında potansiyelin ~%73–86'sı.
   */
  readyMaturity?: readonly [number, number];
}

/** PAF kadrosunun mevki sırası: bir 11 çıkaracak omurga önce, sonra yedekler. */
export const YOUTH_POSITION_ORDER: Position[] = [
  "GK",
  "CB",
  "CB",
  "LB",
  "RB",
  "DM",
  "CM",
  "CM",
  "LW",
  "RW",
  "ST",
  "ST",
  "GK",
  "AM",
  "CB",
];

/** Wonderkid'in potansiyel alt sınırı (GAME_DESIGN: PO 85+). */
export const WONDERKID_POTENTIAL = 85;

/**
 * PAF'a gelecek gençleri üretir. Mevkiler kadronun omurgasını (bir 11) önce tamamlayacak sırayla
 * seçilir; potansiyel ortalamanın çevresinde dağılır, `wonderkidChance` ihtimalle 85 ve üstüdür.
 * Güncel yetenek yaşa göredir (16–17 yaşında potansiyelin yarısından biraz fazlası); "hazır genç"
 * (`readyChance`) potansiyeline daha yakın gelir.
 */
export function generateYouthIntake(rng: Rng, options: YouthIntakeOptions): GeneratedPlayer[] {
  const sd = options.potentialSd ?? 7;
  // Kadroda olan mevkiler sıradan düşülür; kalan sıra baştan doldurulur.
  const missing = [...YOUTH_POSITION_ORDER];
  for (const position of options.have ?? []) {
    const at = missing.indexOf(position);
    if (at >= 0) missing.splice(at, 1);
  }
  const out: GeneratedPlayer[] = [];
  for (let i = 0; i < options.count; i++) {
    const position = missing.shift() ?? rng.pick(YOUTH_POSITION_ORDER);
    const wonderkid = rng.chance(Math.min(1, Math.max(0, options.wonderkidChance)));
    const potential = wonderkid
      ? rng.int(WONDERKID_POTENTIAL, 95)
      : Math.round(clamp(rng.normal(options.averagePotential, sd), 35, WONDERKID_POTENTIAL - 1));
    const age = rng.int(Math.min(options.ageMin, options.ageMax), options.ageMax);
    const readyChance = Math.min(1, Math.max(0, options.readyChance ?? 0));
    const [low, high] = options.readyMaturity ?? [0.4, 0.7];
    const maturity = readyChance > 0 && rng.chance(readyChance) ? rng.range(low, high) : undefined;
    out.push(generatePlayer(rng, { position, age, potential, maturity }));
  }
  diversifyNames(out);
  return out;
}

/** Transfer havuzunun bileşimi (GAME_DESIGN › Transfer: açık artırma › Havuzun içeriği). */
export interface AuctionPoolOptions {
  /** Mevcut oyuncuların adlarını değiştirmeden daha az kullanılanlara öncelik ver. */
  existingNames?: readonly PlayerName[];
  /** Havuzdaki oyuncu sayısı (`positions` verilirse onun uzunluğu kullanılır). */
  size: number;
  /**
   * Oyuncuların mevkileri, her oyuncu için bir tane (sıra önemsiz, karıştırılır). Verilmezse mevkiler
   * `POOL_POSITION_ORDER`'a göre dağılır.
   */
  positions?: readonly Position[];
  /** Ligin A takım ortalama MY'si: havuzun gücü buna göredir. */
  leagueAbility: number;
  /**
   * Oyuncuların MY'sinin lig ortalaması çevresindeki yayılımı (standart sapma) ve en çok uzaklık
   * (olgunlarda kesin sınır; gençlerde yarısı).
   */
  abilitySd?: number;
  abilitySpread?: number;
  /** Yüksek potansiyelli gençlerin payı (en az bir oyuncu) ve potansiyel aralığı. */
  starShare?: number;
  starPotential?: [number, number];
  /**
   * Gençlerin (17–21) MY'si lig ortalamasının ne kadar altında: 17 yaşında `young[0]`, 21 yaşında
   * `young[1]`, arası doğrusal. Sapmaları olgunlarınkinin yarısıdır ve ortalamanın 2 altını geçmezler;
   * potansiyel payı açık kalır.
   */
  young?: [number, number];
  /**
   * İstisna yıldızlar: dönem başına `wonderkids.count[0]`–`[1]` genç; hem MY'si hem potansiyeli
   * yüksek. Havuzun sayısını değiştirmez, birkaç oyuncunun yerine geçer (mevkileri aynı kalır).
   */
  wonderkids?: {
    count: [number, number];
    age: [number, number];
    /** MY: lig ortalamasının bu kadar üstü. */
    abilityAbove: [number, number];
    potential: [number, number];
  };
}

const POOL_DEFAULTS = {
  abilitySd: 2.5,
  abilitySpread: 5,
  starShare: 0.1,
  starPotential: [82, 92] as [number, number],
  young: [-12, -4] as [number, number],
};

/**
 * Havuzun mevki sırası: kadro şablonunun, her ön eki dengeli olacak şekilde dizilmiş hâli (ilk 10
 * oyuncuda bir kaleci ve her hattan oyuncu var). Küçük kış havuzu da dengeli çıkar.
 */
export const POOL_POSITION_ORDER: Position[] = [
  "GK",
  "CB",
  "CM",
  "ST",
  "LB",
  "RB",
  "DM",
  "AM",
  "LW",
  "RW",
  "CB",
  "CM",
  "ST",
  "LM",
  "RM",
  "CB",
  "GK",
  "CM",
  "ST",
  "CB",
];

/** Olgunun MY'si bandın dışına çıkarsa en çok bu kadar yeniden üretilir. */
const POOL_BAND_ATTEMPTS = 6;

/** Yaş grupları: genç, olgun, tecrübeli (pay, yaş aralığı, MY üstüne en çok potansiyel). */
const POOL_AGE_GROUPS = [
  { share: 0.3, age: [17, 21] as const, growthRoom: 14 },
  { share: 0.45, age: [22, 28] as const, growthRoom: 5 },
  { share: 0.25, age: [29, 33] as const, growthRoom: 1 },
];

/**
 * Transfer havuzu: mevki dağılımı kadro şablonuyla orantılı (her ~10 oyuncuda bir kaleci), yaşlar
 * genç / olgun / tecrübeli arasında dengeli. Olgun ve tecrübelilerin gücü lig ortalaması çevresinde (en çok
 * `abilitySpread` uzak),
 * gençlerinki yaşa göre altında (`young`). Havuzun bir kısmı yüksek potansiyelli gençtir: o günkü
 * MY'leri ortalamanın altındadır ama potansiyelleri yüksektir. İstenirse 1–2 istisna yıldız
 * (`wonderkids`) hem güçlü hem yüksek potansiyelli gelir.
 * Aynı RNG her zaman aynı havuzu verir; sıra karıştırılmıştır (yıldızlar başta durmaz).
 */
export function generateAuctionPool(
  rng: Rng,
  options: AuctionPoolOptions,
  config: Partial<GeneratorConfig> = {},
): GeneratedPlayer[] {
  const o = { ...POOL_DEFAULTS, ...options };
  const cfg = { ...DEFAULT_GENERATOR_CONFIG, ...config };
  const size = options.positions ? options.positions.length : Math.max(0, Math.floor(o.size));
  if (size === 0) return [];

  // Verilen mevkiler karıştırılır: yüksek potansiyelli gençler (ilk oyuncular) tek mevkiye yığılmaz.
  const positions = options.positions
    ? shuffled(rng, options.positions)
    : Array.from({ length: size }, (_, i) => POOL_POSITION_ORDER[i % POOL_POSITION_ORDER.length]!);

  const stars = Math.min(size, Math.max(1, Math.round(size * o.starShare)));
  const wk = options.wonderkids;
  /** Aralık [a, b]; ters yazılmışsa düzeltilir. */
  const between = ([a, b]: readonly [number, number]) => rng.int(Math.min(a, b), Math.max(a, b));
  const wonderkids = wk ? clamp(between(wk.count), 0, size - stars) : 0;
  const pool: GeneratedPlayer[] = [];
  for (let i = 0; i < size; i++) {
    const position = positions[i]!;
    if (wk && i >= stars && i < stars + wonderkids) {
      const player = playerOfAbility(
        rng,
        {
          position,
          age: between(wk.age),
          ability: o.leagueAbility + between(wk.abilityAbove),
        },
        config,
      );
      const potential = Math.max(
        player.currentAbility + 1,
        Math.min(cfg.potentialMax, between(wk.potential)),
      );
      pool.push({ ...player, potential: Math.min(cfg.potentialMax, potential) });
      continue;
    }
    if (i < stars) {
      const player = playerOfAbility(
        rng,
        {
          position,
          age: rng.int(17, 20),
          ability: o.leagueAbility - rng.int(4, 10),
        },
        config,
      );
      const potential = Math.max(
        player.currentAbility,
        Math.min(cfg.potentialMax, rng.int(o.starPotential[0], o.starPotential[1])),
      );
      pool.push({ ...player, potential });
      continue;
    }
    const group = rng.weighted(
      POOL_AGE_GROUPS,
      POOL_AGE_GROUPS.map((g) => g.share),
    );
    const age = rng.int(group.age[0], group.age[1]);
    const young = group === POOL_AGE_GROUPS[0];
    // Genç: MY yaşa göre ortalamanın altında, sapması yarım; aradaki fark potansiyel payına eklenir.
    const ageGap = young ? o.young[0] + ((o.young[1] - o.young[0]) * (age - 17)) / 4 : 0;
    const spread = young ? o.abilitySpread / 2 : o.abilitySpread;
    const offset = clamp(rng.normal(0, young ? o.abilitySd / 2 : o.abilitySd), -spread, spread);
    const make = (off: number) =>
      playerOfAbility(
        rng,
        {
          position,
          age,
          // Genç hiçbir zaman ortalamanın 2 altını geçmez: üstündeki gençler yalnızca istisna yıldızlar.
          ability: o.leagueAbility + (young ? Math.min(ageGap + off, -2) : off),
          growthRoom: group.growthRoom + Math.round(Math.max(0, -ageGap)),
        },
        config,
      );
    let player = make(offset);
    if (!young) {
      // Özelliklerden hesaplanan MY hedeften birkaç puan sapabilir: olgun lig ortalamasından
      // `abilitySpread`ten uzak çıkarsa hedefi ortalamaya yaklaştırılarak yeniden üretilir.
      for (
        let k = 1;
        k <= POOL_BAND_ATTEMPTS &&
        Math.abs(player.currentAbility - o.leagueAbility) > o.abilitySpread;
        k++
      ) {
        player = make(offset / 2 ** k);
      }
    }
    pool.push(player);
  }
  const ordered = shuffled(rng, pool);
  diversifyNames(ordered, options.existingNames);
  return ordered;
}

/** Fisher–Yates karıştırma (girdiyi değiştirmez). */
function shuffled<T>(rng: Rng, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Hedef güce bu kadar yaklaşan kadro yeterlidir; daha uzaktaysa başka bir kadro denenir. */
const STRENGTH_TOLERANCE = 1;
const STRENGTH_ATTEMPTS = 5;
const SEARCH_STEPS = 14;

/** Üreticinin aramayla ayarlanan iki düğmesi. */
interface Tuning {
  potentialMean: number;
  maturity: number;
}

/**
 * Üreticiyi `evaluate`in sonucu hedefe yaklaşacak şekilde ayarlar (ikili arama; sonuç iki düğmeyle de
 * artar). `evaluate` her denemeyi görür, en yakını kendisi saklar.
 * - "potential": PO ortalaması aranır, olgunluk 0 (bot takımlar; eski yol).
 * - "maturity": PO ortalaması ayardaki değerde kalır, olgunluk aranır (başlangıç A takımı). Hedefe
 *   olgunlukla ulaşılamıyorsa (lig çok güçlendiyse ya da hedef çok düşükse) PO ortalaması kayar.
 */
function searchTuning(
  evaluate: (t: Tuning) => number,
  target: number,
  mode: "potential" | "maturity",
  baseMean: number,
): void {
  const bisect = (lo: number, hi: number, at: (x: number) => Tuning) => {
    for (let i = 0; i < SEARCH_STEPS; i++) {
      const x = (lo + hi) / 2;
      if (evaluate(at(x)) < target) lo = x;
      else hi = x;
    }
  };
  if (mode === "potential") {
    bisect(15, 110, (potentialMean) => ({ potentialMean, maturity: 0 }));
  } else if (evaluate({ potentialMean: baseMean, maturity: 1 }) < target) {
    bisect(baseMean, 110, (potentialMean) => ({ potentialMean, maturity: 1 }));
  } else if (evaluate({ potentialMean: baseMean, maturity: 0 }) > target) {
    bisect(15, baseMean, (potentialMean) => ({ potentialMean, maturity: 0 }));
  } else {
    bisect(0, 1, (maturity) => ({ potentialMean: baseMean, maturity }));
  }
}

export interface SquadStrengthOptions {
  /**
   * Neyin hedefe yaklaşacağı: "eleven" otomatik ilk 11'in gücü (bot takımlar, sonradan kurulan
   * kulüp), "squad" 20 kişilik kadronun MY ortalaması (başlangıç A takımı).
   */
  measure?: "eleven" | "squad";
  /** Aramanın neyi ayarladığı (bkz. `searchTuning`); varsayılan "potential". */
  tune?: "potential" | "maturity";
  /** MY tabanı (bkz. `GeneratePlayerOptions.minAbility`). */
  minAbility?: number;
}

/**
 * Gücü (varsayılan: ilk 11 ortalaması) hedefe (MY) en yakın kadro; üretici ikili aramayla ayarlanır
 * (GAME_DESIGN › Bot takımlar, Başlangıç A takımı). Aynı seed her zaman aynı kadroyu verir.
 * Üretim kesikli olduğu için arama nadiren hedefi ıskalar (~%1 kadro 1 MY'den uzak kalır); o
 * zaman seed'den türetilen yeni kadrolar denenir ve en yakını seçilir. Seçenek verilmezse eski
 * sürümle aynı kadroyu verir.
 */
export function squadOfStrength(
  seed: string,
  target: number,
  config: Partial<GeneratorConfig> = {},
  options: SquadStrengthOptions = {},
): GeneratedPlayer[] {
  const baseMean = config.potentialMean ?? DEFAULT_GENERATOR_CONFIG.potentialMean;
  const strengthOf = options.measure === "squad" ? averageAbility : startingElevenStrength;
  let best: { squad: GeneratedPlayer[]; gap: number } | null = null;
  for (let attempt = 0; attempt < STRENGTH_ATTEMPTS; attempt++) {
    // İlk deneme seed'in kendisi: toleransın içindeki kadrolar eskisiyle aynı çıkar.
    const attemptSeed = attempt === 0 ? seed : `${seed}:${attempt}`;
    searchTuning(
      ({ potentialMean, maturity }) => {
        const squad = generateSquad(
          new Rng(attemptSeed),
          { ...config, potentialMean },
          { minAbility: options.minAbility, maturity },
        );
        const strength = strengthOf(squad);
        const gap = Math.abs(strength - target);
        if (!best || gap < best.gap) best = { squad, gap };
        return strength;
      },
      target,
      options.tune ?? "potential",
      baseMean,
    );
    if (best!.gap <= STRENGTH_TOLERANCE) break;
  }
  return best!.squad;
}

/**
 * Başlangıç A takımları (GAME_DESIGN › Başlangıç A takımı): `generateBalancedSquads` gibi ilk 11 ve
 * kadro güçleri eşit kadrolar, ama bütün oyuncuların MY ortalaması `average`a yakın ve kimse
 * `minAbility`nin altında değil. PO ortalaması ayardaki değerde kalır, oyuncuların olgunluğu aranır.
 * Aynı seed her zaman aynı kadroları verir.
 */
export function balancedSquadsOfAverage(
  seed: string,
  clubCount: number,
  average: number,
  config: Partial<GeneratorConfig> = {},
  options: Pick<SquadOptions, "minAbility"> = {},
): GeneratedPlayer[][] {
  if (clubCount < 1) return [];
  let best: { tuning: Tuning; gap: number } | null = null;
  searchTuning(
    (tuning) => {
      const pools = playerPools(
        new Rng(seed),
        clubCount,
        { ...config, potentialMean: tuning.potentialMean },
        { minAbility: options.minAbility, maturity: tuning.maturity },
      );
      const value = averageAbility([...pools.values()].flat());
      const gap = Math.abs(value - average);
      if (!best || gap < best.gap) best = { tuning, gap };
      return value;
    },
    average,
    "maturity",
    config.potentialMean ?? DEFAULT_GENERATOR_CONFIG.potentialMean,
  );
  const { tuning } = best!;
  return generateBalancedSquads(
    new Rng(seed),
    clubCount,
    { ...config, potentialMean: tuning.potentialMean },
    { minAbility: options.minAbility, maturity: tuning.maturity },
  );
}

function averageAbility(squad: readonly GeneratedPlayer[]): number {
  return squad.reduce((s, p) => s + p.currentAbility, 0) / squad.length;
}

const spread = (values: readonly number[]) => Math.max(...values) - Math.min(...values);

/** Ortalamadan sapmaların karesi toplamı: en uçtakiler kadar ortadakileri de dengeye çeker. */
const deviation = (values: readonly number[]) => {
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  return values.reduce((s, v) => s + (v - mean) * (v - mean), 0);
};

/** Kadro şablonunda her mevkinin yerleri. */
function squadSlotsByPosition(): Map<Position, number[]> {
  const positions = [...new Set(SQUAD_TEMPLATE)];
  return new Map(
    positions.map((pos) => [pos, SQUAD_TEMPLATE.flatMap((p, i) => (p === pos ? [i] : []))]),
  );
}

/** Dengeli kadroların oyuncu havuzları: her mevki için kulüp sayısı kadar oyuncu, MY'ye göre sıralı. */
function playerPools(
  rng: Rng,
  clubCount: number,
  config: Partial<GeneratorConfig> | undefined,
  options: SquadOptions,
): Map<Position, GeneratedPlayer[]> {
  const slotsOf = squadSlotsByPosition();
  return new Map(
    [...slotsOf].map(([position, slots]) => [
      position,
      Array.from({ length: slots.length * clubCount }, () =>
        generatePlayer(rng, { position, age: squadAge(rng), config, ...options }),
      ).sort((a, b) => b.currentAbility - a.currentAbility),
    ]),
  );
}

/** Kadro ortalamasının dengedeki ağırlığı (ilk 11 farkına göre). */
const SQUAD_SPREAD_WEIGHT = 0.25;
/** Takas araması için üst sınır (deterministik, birkaç milisaniye). */
const MAX_SWAP_ROUNDS = 40;

/**
 * Toplam gücü eşit kadrolar (GAME_DESIGN: Başlangıç kadroları).
 *
 * Maçı ilk 11 oynadığı için yalnızca kadro toplamı değil ilk 11'in gücü de eşitlenir:
 * 1. Her mevki için oyuncular üretilir ve MY'ye göre sıralanır.
 * 2. Her turda en iyi oyuncu o ana kadar en zayıf kalan kulübe verilir: ilk turda (ilk 11 adayları)
 *    ilk 11 toplamına, sonraki turlarda kadro toplamına bakılır.
 * 3. Aynı mevkideki oyuncular kulüpler arasında takas edilerek ilk 11 güçleri (otomatik dizilimle
 *    ölçülür) ve kadro ortalamaları birbirine yaklaştırılır.
 *
 * 4. Kadrolar kulüplere seed'li kurayla dağıtılır.
 *
 * Kadro içindeki sıra `SQUAD_TEMPLATE` ile aynıdır. Oyuncular eski sürümle aynı RNG sırasıyla üretilir.
 */
export function generateBalancedSquads(
  rng: Rng,
  clubCount: number,
  config?: Partial<GeneratorConfig>,
  options: SquadOptions = {},
): GeneratedPlayer[][] {
  const positions = [...new Set(SQUAD_TEMPLATE)];
  const slotsOf = squadSlotsByPosition();

  // 1. Oyuncu havuzları (mevki sırasıyla; RNG tüketimi eski sürümle aynı).
  const pools = playerPools(rng, clubCount, config, options);

  // 2. Açgözlü dağıtım: en iyi oyuncu en zayıf kulübe.
  const squads: GeneratedPlayer[][] = Array.from(
    { length: clubCount },
    () => new Array<GeneratedPlayer>(SQUAD_TEMPLATE.length),
  );
  const starterTotal = new Array<number>(clubCount).fill(0);
  const squadTotal = new Array<number>(clubCount).fill(0);
  for (const position of positions) {
    const pool = pools.get(position)!;
    slotsOf.get(position)!.forEach((slotIndex, round) => {
      const key = round === 0 ? starterTotal : squadTotal;
      const clubs = Array.from({ length: clubCount }, (_, i) => i).sort(
        (a, b) => key[a]! - key[b]! || a - b,
      );
      clubs.forEach((club, k) => {
        const player = pool[round * clubCount + k]!;
        squads[club]![slotIndex] = player;
        squadTotal[club]! += player.currentAbility;
        if (round === 0) starterTotal[club]! += player.currentAbility;
      });
    });
  }
  if (clubCount < 2) return squads;

  // 3. Takasla ilk 11 farkını küçült.
  const eleven = squads.map(startingElevenStrength);
  const average = squads.map(averageAbility);
  const objective = () =>
    spread(eleven) +
    deviation(eleven) / clubCount +
    SQUAD_SPREAD_WEIGHT * (spread(average) + deviation(average) / clubCount);
  for (let round = 0; round < MAX_SWAP_ROUNDS; round++) {
    const current = objective();
    let best: { a: number; b: number; i: number; j: number; value: number } | null = null;
    const strongest = eleven.indexOf(Math.max(...eleven));
    const weakest = eleven.indexOf(Math.min(...eleven));
    for (const a of [strongest, weakest]) {
      for (let b = 0; b < clubCount; b++) {
        if (b === a) continue;
        for (const slots of slotsOf.values()) {
          for (const i of slots) {
            for (const j of slots) {
              const pa = squads[a]![i]!;
              const pb = squads[b]![j]!;
              if (pa.currentAbility === pb.currentAbility) continue;
              squads[a]![i] = pb;
              squads[b]![j] = pa;
              const [ea, eb, aa, ab] = [eleven[a]!, eleven[b]!, average[a]!, average[b]!];
              eleven[a] = startingElevenStrength(squads[a]!);
              eleven[b] = startingElevenStrength(squads[b]!);
              average[a] = averageAbility(squads[a]!);
              average[b] = averageAbility(squads[b]!);
              const value = objective();
              if (value < (best?.value ?? current) - 1e-9) best = { a, b, i, j, value };
              squads[a]![i] = pa;
              squads[b]![j] = pb;
              [eleven[a], eleven[b], average[a], average[b]] = [ea, eb, aa, ab];
            }
          }
        }
      }
    }
    if (!best) break;
    const { a, b, i, j } = best;
    [squads[a]![i], squads[b]![j]] = [squads[b]![j]!, squads[a]![i]!];
    eleven[a] = startingElevenStrength(squads[a]!);
    eleven[b] = startingElevenStrength(squads[b]!);
    average[a] = averageAbility(squads[a]!);
    average[b] = averageAbility(squads[b]!);
  }

  // 4. Kura: kadrolar kulüplere seed'li karıştırmayla dağıtılır. Dengelemeden kalan küçük fark
  // (ör. en iyi kalecinin hep ilk kulübe gitmesi) hiçbir kulübe sistematik olarak gitmez.
  for (let i = clubCount - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [squads[i], squads[j]] = [squads[j]!, squads[i]!];
  }
  return squads;
}

type PlayerName = { firstName: string; lastName: string };

// Oyun RNG'sinden ek sayı çekme. İsim seçimi güç ve mevki üretimini etkilememeli.
function diversifyNames(batch: PlayerName[], existing: readonly PlayerName[] = []) {
  if (!batch.length) return;
  const seed = batch.map((p) => p.firstName + "/" + p.lastName).join("|");
  const rng = new Rng("names:" + seed);
  const full = new Set(existing.map((p) => p.firstName + " " + p.lastName));
  function deck(names: string[], key: keyof PlayerName) {
    const counts = new Map<string, number>();
    for (const p of existing) counts.set(p[key], (counts.get(p[key]) ?? 0) + 1);
    return shuffled(rng, names).sort((a, b) => (counts.get(a) ?? 0) - (counts.get(b) ?? 0));
  }
  const first = deck(FIRST_NAMES, "firstName");
  const last = deck(LAST_NAMES, "lastName");
  const used = new Set<string>();
  for (const [i, player] of batch.entries()) {
    if (used.size === last.length) used.clear();
    const name = first[i % first.length]!;
    const available = (s: string) => s !== name && !full.has(name + " " + s);
    const surname =
      last.find((s) => !used.has(s) && available(s)) ??
      last.find(available) ??
      last[i % last.length]!;
    player.firstName = name;
    player.lastName = surname;
    used.add(surname);
    full.add(name + " " + surname);
  }
}
