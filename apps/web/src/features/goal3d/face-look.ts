// Yüzün kimliği: ten, saç, göz rengi ve yüz oranları. Hepsi oyuncunun kendi rastgele
// dizisinden gelir; gerçek bir kişiye benzetme yoktur.

export const HAIRCUTS = [
  "buzz",
  "sidePart",
  "curlyFade",
  "afro",
  "bun",
  "crop",
  "shaved",
  "braids",
  "twists",
  "slick",
] as const;
export type Haircut = (typeof HAIRCUTS)[number];

/** Açıktan koyuya değil, eski paletin sırasıyla: tanınan oyuncunun ten tonu yerinde kalır. */
const SKINS = [
  0xd2a78e, 0xdfbba4, 0x8f6a55, 0x755340, 0x5b4235, 0xb48a71, 0xdeb29b, 0xa07a65,
] as const;
/** Aynı sırayla ton: 0 açık, 1 buğday, 2 koyu. */
const TONES = [0, 0, 2, 2, 2, 1, 0, 1] as const;

// Koyu tende sarı saç ve camgöbeği göz yüzü maskeye çeviriyordu; renkler artık birlikte seçilir.
const HAIR = [
  [0x1f1611, 0x3a2519, 0x120f0f, 0x4c3020, 0x6b4126, 0x9a7146, 0x2a1b14],
  [0x17110f, 0x241711, 0x100d0d, 0x2f1d14, 0x1b1412, 0x130f0e, 0x3a2418],
  [0x0f0c0c, 0x14100f, 0x0c0a0a, 0x181110, 0x110e0d, 0x0e0b0b, 0x1a1311],
] as const;
const IRIS = [
  [0x4a2d1a, 0x3a2416, 0x5a3f22, 0x525a42, 0x4e5f6a],
  [0x3a2416, 0x2f1c12, 0x452a18, 0x3a2416, 0x54452a],
  [0x23140d, 0x1c100b, 0x2b1910, 0x23140d, 0x1f120c],
] as const;
/** Ton başına kesimlerin ağırlığı, `HAIRCUTS` sırasıyla. */
const CUTS = [
  [12, 26, 6, 2, 5, 28, 5, 0, 0, 16],
  [14, 22, 14, 5, 4, 24, 5, 2, 2, 8],
  [24, 0, 22, 9, 2, 8, 11, 13, 11, 0],
] as const;

/** İki rengi kanal kanal karıştırır (tam sayı 0xrrggbb). */
function blend(a: number, b: number, k: number) {
  let out = 0;
  for (const shift of [16, 8, 0]) {
    const from = (a >> shift) & 255,
      to = (b >> shift) & 255;
    out |= Math.round(from + (to - from) * k) << shift;
  }
  return out;
}

/** Ton başına kafa tipleri (`scripts/face-types.mjs`); köken ile ten birbirini tutar. */
const HEADS = [
  ["nordic", "broad", "boyish", "aquiline", "nordic", "broad", "eastasian"],
  ["levant", "aquiline", "steppe", "mixed", "broad", "levant"],
  ["westafrican", "sahel", "mixed", "westafrican", "sahel"],
] as const;
/** Tek tek oynayan ölçüler ve en büyük ağırlıkları. */
const AXES = {
  noseWidth: 0.8,
  noseHump: 0.9,
  noseLong: 0.8,
  noseDepth: 0.7,
  jawWide: 0.7,
  chinLong: 0.7,
  cheekbone: 0.6,
  fat: 0.55,
  eyeSize: 0.8,
  eyeSlope: 0.9,
  hood: 1,
  eyeWide: 0.8,
  lips: 0.7,
  mouthWide: 0.9,
  headLong: 0.7,
  headWide: 0.6,
  brow: 0.9,
  ears: 0.9,
  skewNose: 0.8,
  skewFace: 0.8,
} as const;

/** Sporcu yüzü: MakeHuman ortalamasından zayıf, uzunca ve gözü açık. */
const LEAN: Record<string, number> = {
  fat: -0.35,
  headWide: -0.22,
  chinLong: 0.3,
  headLong: 0.2,
  jawWide: 0.08,
  cheekbone: 0.27,
  hood: -0.12,
};

/** Ton başına ten atlasının kareleri (`scripts/bake-face-skin.py` › TILES): genç, orta yaş. */
const SKIN_MAPS = [
  [0, 6, 1, 3],
  [2, 6, 1, 3],
  [4, 5, 4, 5],
] as const;

/** Bir baskın tip, bir ikinci tip ve küçük ölçüler: [biçim, ağırlık]. */
function headMix(tone: 0 | 1 | 2, age: number, random: () => number): [string, number][] {
  const types = HEADS[tone];
  const first = Math.floor(random() * types.length);
  const second = (first + 1 + Math.floor(random() * (types.length - 1))) % types.length;
  const lead = 0.68 + 0.3 * random();
  const mix: [string, number][] = [
    [types[first]!, lead],
    [types[second]!, 1 - lead],
    ["age", 0.7 * age - 0.1],
  ];
  // Çene, şakak ve elmacık aynı silueti izler. Yeni rastgele sayı tüketme:
  // saç çizgisi ve ten dokusu eski oyuncununkiyle aynı kalır.
  const frame = (lead - 0.83) / 0.15;
  const contour: Record<string, number> = {
    jawWide: 0.53 * frame,
    headWide: 0.25 * frame,
    chinLong: -0.27 * frame,
    cheekbone: -0.29 * frame,
    brow: 0.14 + 0.14 * frame,
  };
  for (const [name, reach] of Object.entries(AXES)) {
    const value = (LEAN[name] ?? 0) + reach * (random() * 2 - 1) + (contour[name] ?? 0);
    mix.push([name, Math.max(-1, Math.min(1, value))]);
  }
  return mix;
}

/**
 * `picks`: eski dizinin ten, saç ve göz sıraları. `random` yeni ölçüler için dizinin
 * devamıdır; önceki değerlerin sırası değişmez.
 */
export function faceLook(
  picks: { skin: number; hair: number; iris: number },
  random: () => number,
) {
  const tone = TONES[picks.skin]!;
  const cuts = CUTS[tone];
  let ticket = random() * cuts.reduce<number>((sum, n) => sum + n, 0);
  const style = cuts.findIndex((n) => (ticket -= n) < 0);
  // Ağartılmış saç koyu tende seyrek ama gerçek: kısa kesimde.
  const bleached = random() < 0.045 && [0, 2, 5].includes(style);
  const jitter = random();
  const age = Math.pow(random(), 1.4);
  const skin = blend(SKINS[picks.skin]!, tone === 2 ? 0x6a4b40 : 0xc59a80, 0.02 + 0.2 * jitter);
  return {
    skin,
    hair: bleached ? 0xa88a5a : HAIR[tone][picks.hair]!,
    iris: blend(IRIS[tone][picks.iris]!, 0x2a1a12, 0.35 * random()),
    style: Math.max(0, style),
    tone,
    /** 0 genç, 1 otuzların ortası: çizgi ve göz altı. */
    age,
    head: headMix(tone, age, random),
    /** Alın saç çizgisinin baş kemiğine göre yüksekliği, metre. */
    hairline: 0.158 + 0.011 * random(),
    freckles: tone === 0 ? Math.max(0, random() * 2 - 1.3) : 0,
    /** Genç ten, yaşlı ten ve yaşlının payı. */
    skinMap: [
      SKIN_MAPS[tone][random() < 0.5 ? 0 : 1],
      SKIN_MAPS[tone][random() < 0.6 ? 2 : 3],
      Math.min(0.75, 0.15 + 0.6 * age),
    ] as [number, number, number],
  };
}
export type FaceLook = ReturnType<typeof faceLook>;
