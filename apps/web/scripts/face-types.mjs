// Yüz modelinin kalıcı biçimleri: MakeHuman hedeflerinin (CC0) ağırlıklı toplamları.
// Gerçek kişi yoktur; tipler köken, yaş ve kemik yapısı bakımından birbirinden uzak seçildi.
// Yazım: `*` sol ve sağ, sondaki `+` / `-` hedefin artan ve azalan ucu.

const M = "macrodetails/";
/** Taban ağ `caucasian-male-young`; köken ve yaş ondan fark olarak eklenir. */
const blood = ({ african = 0, asian = 0, old = 0 }) => {
  const recipe = {};
  const add = (name, w) => {
    if (w) recipe[M + name] = (recipe[M + name] ?? 0) + w;
  };
  const caucasian = 1 - african - asian;
  for (const [race, w] of Object.entries({ caucasian, african, asian })) {
    add(race + "-male-young", w * (1 - old) - (race === "caucasian" ? 1 : 0));
    add(race + "-male-old", w * old);
  }
  return recipe;
};

/** `tone`: tipin yakıştığı ten (0 açık, 1 buğday, 2 koyu); `face-look.ts` bunu okur. */
export const HEADS = [
  {
    name: "nordic",
    recipe: {
      ...blood({}),
      "head/head-rectangular": 0.4,
      "nose/nose-scale-vert+": 0.35,
      "chin/chin-prominent+": 0.4,
      "cheek/*-cheek-volume-": 0.5,
      "forehead/forehead-trans-backward": 0.3,
    },
  },
  {
    name: "broad",
    recipe: {
      ...blood({ old: 0.22 }),
      "head/head-square": 0.5,
      "chin/chin-width+": 0.6,
      "chin/chin-bones+": 0.6,
      "nose/nose-width2+": 0.5,
      "nose/nose-hump+": 0.3,
    },
  },
  {
    name: "boyish",
    recipe: {
      ...blood({}),
      "head/head-oval": 0.7,
      "head/head-age-": 0.5,
      "cheek/*-cheek-volume+": 0.4,
      "nose/nose-scale-vert-": 0.4,
      "nose/nose-point-up": 0.4,
      "chin/chin-height-": 0.35,
    },
  },
  {
    name: "aquiline",
    recipe: {
      ...blood({ african: 0.1, old: 0.18 }),
      "head/head-diamond": 0.35,
      "nose/nose-hump+": 0.75,
      "nose/nose-scale-depth+": 0.5,
      "nose/nose-point-down": 0.5,
      "cheek/*-cheek-bones+": 0.4,
      "cheek/*-cheek-inner-": 0.4,
    },
  },
  {
    name: "levant",
    recipe: {
      ...blood({ african: 0.22, asian: 0.1 }),
      "head/head-oval": 0.5,
      "nose/nose-scale-horiz+": 0.35,
      "nose/nose-curve-convex": 0.4,
      "mouth/mouth-lowerlip-volume+": 0.4,
      "eyes/*-eye-height2+": 0.3,
    },
  },
  {
    name: "steppe",
    recipe: {
      ...blood({ asian: 0.6 }),
      "cheek/*-cheek-bones+": 0.7,
      "head/head-round": 0.45,
      "nose/nose-scale-depth-": 0.2,
    },
  },
  {
    name: "eastasian",
    recipe: { ...blood({ asian: 1 }), "head/head-oval": 0.5, "chin/chin-width-": 0.3 },
  },
  {
    name: "westafrican",
    recipe: {
      ...blood({ african: 1 }),
      "head/head-square": 0.2,
      "chin/chin-width+": 0.3,
      "cheek/*-cheek-bones+": 0.3,
    },
  },
  {
    name: "sahel",
    recipe: {
      ...blood({ african: 0.75 }),
      "head/head-rectangular": 0.4,
      "nose/nose-scale-horiz-": 0.5,
      "nose/nose-scale-vert+": 0.35,
      "cheek/*-cheek-volume-": 0.6,
      "chin/chin-triangle": 0.4,
    },
  },
  {
    name: "mixed",
    recipe: {
      ...blood({ african: 0.5, old: 0.1 }),
      "head/head-round": 0.5,
      "nose/nose-width3+": 0.3,
      "cheek/*-cheek-volume+": 0.3,
      "chin/chin-cleft+": 0.4,
    },
  },
];

/** Tek tek oynayan ölçüler; oyuncu −1…1 arası bir ağırlık alır (eksi ucu aynı farkın tersidir). */
export const AXES = {
  noseWidth: { "nose/nose-scale-horiz+": 0.6, "nose/nose-flaring+": 0.5, "nose/nose-width3+": 0.4 },
  noseHump: { "nose/nose-hump+": 0.5, "nose/nose-curve-convex": 0.4 },
  noseLong: { "nose/nose-scale-vert+": 0.5, "nose/nose-point-down": 0.4 },
  noseDepth: { "nose/nose-scale-depth+": 0.6, "nose/nose-volume+": 0.2 },
  jawWide: { "chin/chin-bones+": 0.6, "head/head-triangular": 0.45, "chin/chin-width+": 0.4 },
  chinLong: { "chin/chin-height+": 0.6, "chin/chin-prominent+": 0.3 },
  cheekbone: { "cheek/*-cheek-bones+": 0.7, "cheek/*-cheek-trans-up": 0.3 },
  fat: { "head/head-fat+": 0.35, "cheek/*-cheek-volume+": 0.5 },
  eyeSize: { "eyes/*-eye-scale+": 0.35, "eyes/*-eye-height2+": 0.35 },
  eyeSlope: { "eyes/*-eye-corner2-up": 0.5, "eyes/*-eye-corner1-down": 0.2 },
  hood: { "eyes/*-eye-eyefold-down": 0.7, "eyes/*-eye-height3-": 0.3 },
  eyeWide: { "eyes/*-eye-trans-out": 0.35 },
  lips: {
    "mouth/mouth-lowerlip-volume+": 0.6,
    "mouth/mouth-upperlip-volume+": 0.6,
    "mouth/mouth-upperlip-height+": 0.3,
  },
  mouthWide: { "mouth/mouth-scale-horiz+": 0.5 },
  headLong: { "head/head-scale-vert+": 0.5 },
  headWide: { "head/head-scale-horiz+": 0.45 },
  brow: { "forehead/forehead-trans-forward": 0.35, "eyes/*-eye-push2-in": 0.3 },
  ears: { "ears/*-ear-wing+": 0.6, "ears/*-ear-scale+": 0.3 },
  age: {
    [M + "caucasian-male-old"]: 0.55,
    [M + "caucasian-male-young"]: -0.55,
    "eyes/*-eye-bag+": 0.4,
  },
  // Hiçbir yüz iki yanda aynı değildir.
  skewNose: { "asym/asym-nose-1-l": 0.6, "asym/asym-nose-3-r": 0.5 },
  skewFace: {
    "asym/asym-jaw-1-l": 0.6,
    "asym/asym-mouth-1-r": 0.5,
    "asym/asym-eye-3-l": 0.5,
    "asym/asym-brown-1-r": 0.6,
  },
};
