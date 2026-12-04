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
  /** Kişilik olasılıkları. TODO(design): GAME_DESIGN oranları vermiyor; şimdilik eşit. */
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
  personalityWeights: { ambitious: 1, lazy: 1, professional: 1, mediaDarling: 1 },
};

export type GeneratedPlayer = Omit<PlayerInternal, "id" | "clubId" | "shirtNumber">;

export interface GeneratePlayerOptions {
  position: Position;
  age?: number;
  /** Verilirse PO çan eğrisinden çekilmez. */
  potential?: number;
  config?: Partial<GeneratorConfig>;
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

/** Mevkiye göre özellik çarpanı: 1 ana özellik, ~0,75 yan, düşük ilgisiz. */
function attributeMultiplier(position: Position, key: AttributeKey): number {
  const w = POSITION_WEIGHTS[position][key];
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

  const targetCa = clamp(
    Math.round(potential * ageProgress(age) + rng.normal(0, 3)),
    15,
    potential,
  );
  const attributes = buildAttributes(rng, options.position, targetCa);
  const currentAbility = computeCurrentAbility(attributes, options.position);
  // Değişmez: MY hiçbir zaman PO'yu geçemez.
  potential = Math.max(potential, currentAbility);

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

export function generateSquad(rng: Rng, config?: Partial<GeneratorConfig>): GeneratedPlayer[] {
  return SQUAD_TEMPLATE.map((position) =>
    generatePlayer(rng, { position, age: squadAge(rng), config }),
  );
}

/** Dengelemede ilk 11'i ölçmek için kullanılan formasyon (otomatik dizilimin varsayılanı). */
const BALANCE_FORMATION = "4-4-2" as const;

/**
 * Bir kadronun ilk 11 gücü: otomatik dizilimdeki oyuncuların ortalama MY'si, mevkisi dışında
 * oynayanlar için uygunluk cezası düşülerek. Maçı ilk 11 oynadığı için denge bununla ölçülür.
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
    sum += p.currentAbility - positionPenalty(p.position, slots[entry.slot]!.position);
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
 * Güncel yetenek yaşa göredir (16–17 yaşında potansiyelin yarısından biraz fazlası).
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
    out.push(generatePlayer(rng, { position, age, potential }));
  }
  return out;
}

/** Transfer havuzunun bileşimi (GAME_DESIGN › Transfer: açık artırma › Havuzun içeriği). */
export interface AuctionPoolOptions {
  /** Havuzdaki oyuncu sayısı (`positions` verilirse onun uzunluğu kullanılır). */
  size: number;
  /**
   * Oyuncuların mevkileri, her oyuncu için bir tane (sıra önemsiz, karıştırılır). Verilmezse mevkiler
   * `POOL_POSITION_ORDER`'a göre dağılır.
   */
  positions?: readonly Position[];
  /** Ligin A takım ortalama MY'si: havuzun gücü buna göredir. */
  leagueAbility: number;
  /** Oyuncuların MY'sinin lig ortalaması çevresindeki yayılımı (standart sapma) ve en çok sapma. */
  abilitySd?: number;
  abilitySpread?: number;
  /** Yüksek potansiyelli gençlerin payı (en az bir oyuncu) ve potansiyel aralığı. */
  starShare?: number;
  starPotential?: [number, number];
}

const POOL_DEFAULTS = {
  abilitySd: 6,
  abilitySpread: 12,
  starShare: 0.1,
  starPotential: [82, 92] as [number, number],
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

/** Yaş grupları: genç, olgun, tecrübeli (pay, yaş aralığı, MY üstüne en çok potansiyel). */
const POOL_AGE_GROUPS = [
  { share: 0.3, age: [17, 21] as const, growthRoom: 14 },
  { share: 0.45, age: [22, 28] as const, growthRoom: 5 },
  { share: 0.25, age: [29, 33] as const, growthRoom: 1 },
];

/**
 * Transfer havuzu: mevki dağılımı kadro şablonuyla orantılı (her ~10 oyuncuda bir kaleci), yaşlar
 * genç / olgun / tecrübeli arasında dengeli, gücü lig ortalaması çevresinde. Havuzun bir kısmı
 * yüksek potansiyelli gençtir: o günkü MY'leri ortalamanın altındadır ama potansiyelleri yüksektir.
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
  const pool: GeneratedPlayer[] = [];
  for (let i = 0; i < size; i++) {
    const position = positions[i]!;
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
    const offset = clamp(rng.normal(0, o.abilitySd), -o.abilitySpread, o.abilitySpread);
    pool.push(
      playerOfAbility(
        rng,
        {
          position,
          age: rng.int(group.age[0], group.age[1]),
          ability: o.leagueAbility + offset,
          growthRoom: group.growthRoom,
        },
        config,
      ),
    );
  }
  return shuffled(rng, pool);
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

/**
 * İlk 11 ortalaması hedef güce (MY) en yakın kadro: üreticinin potansiyel ortalaması ikili aramayla
 * ayarlanır (bot takımlar; GAME_DESIGN › Bot takımlar). Aynı seed her zaman aynı kadroyu verir.
 * Üretim kesikli olduğu için arama nadiren hedefi ıskalar (~%1 kadro 1 MY'den uzak kalır); o
 * zaman seed'den türetilen yeni kadrolar denenir ve en yakını seçilir.
 */
export function squadOfStrength(
  seed: string,
  target: number,
  config: Partial<GeneratorConfig> = {},
): GeneratedPlayer[] {
  let best: { squad: GeneratedPlayer[]; gap: number } | null = null;
  for (let attempt = 0; attempt < STRENGTH_ATTEMPTS; attempt++) {
    // İlk deneme seed'in kendisi: toleransın içindeki kadrolar eskisiyle aynı çıkar.
    const attemptSeed = attempt === 0 ? seed : `${seed}:${attempt}`;
    let lo = 15;
    let hi = 110;
    for (let i = 0; i < 14; i++) {
      const mean = (lo + hi) / 2;
      const squad = generateSquad(new Rng(attemptSeed), { ...config, potentialMean: mean });
      const strength = startingElevenStrength(squad);
      const gap = Math.abs(strength - target);
      if (!best || gap < best.gap) best = { squad, gap };
      if (strength < target) lo = mean;
      else hi = mean;
    }
    if (best!.gap <= STRENGTH_TOLERANCE) break;
  }
  return best!.squad;
}

const averageAbility = (squad: readonly GeneratedPlayer[]) =>
  squad.reduce((s, p) => s + p.currentAbility, 0) / squad.length;

const spread = (values: readonly number[]) => Math.max(...values) - Math.min(...values);

/** Ortalamadan sapmaların karesi toplamı: en uçtakiler kadar ortadakileri de dengeye çeker. */
const deviation = (values: readonly number[]) => {
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  return values.reduce((s, v) => s + (v - mean) * (v - mean), 0);
};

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
): GeneratedPlayer[][] {
  const positions = [...new Set(SQUAD_TEMPLATE)];
  const slotsOf = new Map(
    positions.map((pos) => [pos, SQUAD_TEMPLATE.flatMap((p, i) => (p === pos ? [i] : []))]),
  );

  // 1. Oyuncu havuzları (mevki sırasıyla; RNG tüketimi eski sürümle aynı).
  const pools = new Map(
    positions.map((position) => [
      position,
      Array.from({ length: slotsOf.get(position)!.length * clubCount }, () =>
        generatePlayer(rng, { position, age: squadAge(rng), config }),
      ).sort((a, b) => b.currentAbility - a.currentAbility),
    ]),
  );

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
