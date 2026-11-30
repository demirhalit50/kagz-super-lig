import type {
  AgingProfile,
  AttributeKey,
  Attributes,
  Personality,
  PlayerInternal,
  Position,
} from "@kagz/shared";
import { POSITION_WEIGHTS, computeCurrentAbility } from "./ability";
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

const ATTRIBUTE_GROUPS = {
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

/**
 * Toplam gücü eşit kadrolar (GAME_DESIGN: Başlangıç kadroları).
 * Her mevki için oyuncular MY'ye göre sıralanıp yılan sırasıyla (1→n, n→1) dağıtılır.
 */
export function generateBalancedSquads(
  rng: Rng,
  clubCount: number,
  config?: Partial<GeneratorConfig>,
): GeneratedPlayer[][] {
  const squads: GeneratedPlayer[][] = Array.from({ length: clubCount }, () => []);
  const byPosition = new Map<Position, number>();
  for (const p of SQUAD_TEMPLATE) byPosition.set(p, (byPosition.get(p) ?? 0) + 1);

  let forward = true;
  for (const [position, perClub] of byPosition) {
    const pool = Array.from({ length: perClub * clubCount }, () =>
      generatePlayer(rng, { position, age: squadAge(rng), config }),
    ).sort((a, b) => b.currentAbility - a.currentAbility);
    let idx = 0;
    for (let round = 0; round < perClub; round++) {
      const order = Array.from({ length: clubCount }, (_, i) => (forward ? i : clubCount - 1 - i));
      for (const club of order) squads[club]!.push(pool[idx++]!);
      forward = !forward;
    }
  }
  return squads;
}
