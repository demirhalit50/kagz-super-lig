import type { DrivenShot } from "./strike";

/** Vuruş türleri: sert bağcık, plase, dış ayak, yerden sert, ölü yaprak,
 * falsolu serbest vuruş, aşırtma, yakın dokunuş ve ayak ucu. */
export type StrikeKind =
  | "instep"
  | "placed"
  | "outside"
  | "low"
  | "knuckle"
  | "curl"
  | "chip"
  | "tap"
  | "toe"
  /** Uzak direğe açılıp dönen iç ayak plasesi. */
  | "finesse"
  /** Çatala giden, yükselen füze. */
  | "rocket"
  /** Yükselip kalecinin önünde birden inen üst falsolu vuruş. */
  | "dip"
  /** Kaleci yatınca ortaya bırakılan penaltı. */
  | "panenka"
  /** Dış ayakla uzaktan, yolun dışından dönüp kaleye giren sert falso. */
  | "trivela"
  /** Ayak içiyle uzaktan sert falso: direğin dışından açılıp içeri döner. */
  | "whip"
  /** Ölü yaprak: dönmeden yükselir, yaprak gibi salınıp kalecinin önünde birden düşer. */
  | "leaf";

export interface StrikeContext {
  position?: string;
  foot: number;
  power: number;
  /** Topun gideceği yol. Blokta kısa kalır, seçim için `range` kullanılır. */
  distance: number;
  /** Topun kale ortasına uzaklığı. */
  range?: number;
  height: number;
  freeKick: boolean;
  penalty: boolean;
  // Enine hız ve topun gövdeye göre açıklığı vuran ayağa doğru pozitif.
  speed: number;
  lateral: number;
  offset: number;
  nearest: number;
  angle: number;
  /** Kalecinin topa, kendi çizgisine ve şut hattına uzaklığı. Yalnız kaleciyi geçen şutta verilir. */
  keeper?: { gap: number; off: number; side: number };
  duration?: number;
  /** Aynı koşullarda türü çeşitlendiren, kayıttan türeyen [0, 1) sayı. */
  seed?: number;
}

export interface Style {
  /** Bacağın geriye açılması ve vuruştan sonraki takibin uzunluğu. */
  back: number;
  follow: number;
  /** Takipte ayağın yükselişi ve gövdenin önünden çaprazlanışı. */
  loft: number;
  wrap: number;
  /** Bileğin dışa açılması ve burnun aşağı eğimi (rad). */
  opening: number;
  pitch: number;
  /** Destek bileğinin topa yan uzaklığı, gerisi (m) ve burnunun dışa dönüşü (rad). */
  plantWidth: number;
  plantBack: number;
  toe: number;
  /** İç ayak vuruşunda kalçanın açılması (0–1). */
  inside: number;
  /** Göğsün öne (+) ya da geriye (−) yatışı, destek tarafına yaslanma (rad). */
  lean: number;
  tilt: number;
  /** Temasta kalçanın toptan destek tarafına çekilmesi (m). */
  away: number;
  /** Koşunun şut hattıyla açısı (rad). */
  angle: number;
  /** Yolun en çok yana açılması / uzunluğu. Pozitif: vuran ayağın dışına. */
  arc: number;
  /** Küreye değen yüzeyin bilekten yan uzaklığı (m). */
  touch: number;
}

const LACES: Style = {
  back: 1,
  follow: 1.06,
  loft: 1.2,
  wrap: 1.15,
  opening: 0.525,
  pitch: 0.49,
  plantWidth: 0.233,
  plantBack: -0.045,
  toe: 0,
  inside: 0,
  lean: 0.07,
  tilt: 0.17,
  away: 0.075,
  angle: 0.42,
  arc: -0.01,
  touch: -0.057,
};
const INSIDE: Style = {
  back: 0.74,
  follow: 0.68,
  loft: 0.72,
  wrap: 4.4,
  opening: 1.024,
  pitch: 0.18,
  plantWidth: 0.25,
  plantBack: -0.03,
  toe: 0.05,
  inside: 1,
  lean: -0.03,
  tilt: 0.14,
  away: 0.06,
  angle: 0.66,
  arc: -0.068,
  touch: -0.108,
};

export const STYLES: Readonly<Record<StrikeKind, Style>> = {
  instep: LACES,
  placed: INSIDE,
  // Göğüs topun üzerine kapanır, ayak yere yakın uzar.
  low: {
    ...LACES,
    tilt: 0.15,
    away: 0.06,
    follow: 0.78,
    loft: 0.62,
    opening: 0.435,
    pitch: 0.42,
    plantBack: -0.065,
    lean: 0.15,
  },
  outside: {
    ...LACES,
    back: 0.79,
    follow: 0.86,
    loft: 0.8,
    wrap: -2.6,
    opening: -0.51,
    pitch: 0.39,
    plantWidth: 0.222,
    lean: 0.02,
    tilt: 0.02,
    away: 0.0,
    angle: 0.12,
    arc: 0.066,
    touch: 0.054,
  },
  // Dış ayağın sert hâli: gövde topun üstünde, bacak destek bacağının önünden çapraz geçer.
  trivela: {
    ...LACES,
    back: 1.04,
    follow: 1.08,
    loft: 0.95,
    wrap: -3.2,
    opening: -0.56,
    pitch: 0.42,
    plantWidth: 0.228,
    plantBack: -0.04,
    lean: 0.06,
    tilt: 0.03,
    away: 0.01,
    angle: 0.16,
    arc: 0.09,
    touch: 0.056,
  },
  // Dik gelir, topun ortasına sert vurup ayağı hemen durdurur.
  knuckle: {
    ...LACES,
    back: 0.94,
    follow: 0.36,
    loft: 0.45,
    wrap: 0.2,
    opening: 0.16,
    pitch: 0.4,
    plantWidth: 0.226,
    plantBack: -0.03,
    lean: 0.13,
    tilt: 0.05,
    away: 0.02,
    angle: 0.16,
    arc: 0,
    touch: -0.04,
  },
  // Ayak topun altını keser ve temasta durur; gövde hafif geride kalır, takip yoktur.
  leaf: {
    ...LACES,
    back: 0.9,
    follow: 0.28,
    loft: 0.7,
    wrap: 0.1,
    opening: 0.3,
    pitch: 0.34,
    plantWidth: 0.23,
    plantBack: -0.02,
    lean: 0.03,
    tilt: 0.08,
    away: 0.035,
    angle: 0.24,
    arc: 0,
    touch: -0.05,
  },
  // Topun dış altından sıyırıp bacağı gövdenin önünden dolar.
  curl: {
    ...INSIDE,
    back: 0.92,
    follow: 0.96,
    loft: 1.15,
    wrap: 5.6,
    opening: 0.86,
    pitch: 0.26,
    tilt: 0.27,
    away: 0.13,
    angle: 0.8,
    arc: -0.1,
    touch: -0.092,
  },
  // Ayak topun altına girer ve orada kalır, göğüs geride.
  chip: {
    ...LACES,
    back: 0.62,
    follow: 0.44,
    loft: 1.3,
    wrap: 0.5,
    opening: 0.2,
    pitch: 0.2,
    plantWidth: 0.22,
    plantBack: -0.01,
    lean: -0.17,
    tilt: 0.07,
    away: 0.03,
    angle: 0.24,
    arc: 0,
    touch: -0.045,
  },
  // Koşu yaylı, gövde topun yanından yatar; bacak karşı omza dolanır.
  finesse: {
    ...INSIDE,
    back: 0.9,
    follow: 0.9,
    loft: 1.05,
    wrap: 5.2,
    opening: 0.94,
    tilt: 0.24,
    away: 0.11,
    angle: 0.78,
    arc: -0.115,
    touch: -0.098,
  },
  // Ayak içinin sert hâli: bacak tam açılır, gövde yana yatar, takip karşı omza çıkar.
  whip: {
    ...INSIDE,
    back: 1.04,
    follow: 1.04,
    loft: 1.15,
    wrap: 4.8,
    opening: 0.88,
    pitch: 0.24,
    tilt: 0.25,
    away: 0.12,
    angle: 0.7,
    arc: -0.098,
    touch: -0.096,
  },
  // Bütün gövde topa yüklenir, bacak göğüs hizasına kadar takip eder.
  rocket: {
    ...LACES,
    back: 1.16,
    follow: 1.3,
    loft: 1.5,
    wrap: 0.8,
    lean: -0.07,
    tilt: 0.21,
    away: 0.095,
    angle: 0.36,
    arc: 0.018,
  },
  // Ayak topun üstünü sıyırır, göğüs öne kapanır, takip kısa ve yukarı.
  dip: {
    ...LACES,
    back: 0.96,
    follow: 0.72,
    loft: 1.5,
    wrap: 0.6,
    pitch: 0.56,
    plantBack: -0.06,
    lean: 0.17,
    tilt: 0.1,
    angle: 0.28,
    arc: -0.035,
  },
  panenka: {
    ...LACES,
    back: 0.7,
    follow: 0.34,
    loft: 1.1,
    wrap: 0.3,
    opening: 0.2,
    pitch: 0.18,
    lean: -0.12,
    tilt: 0.06,
    away: 0.03,
    angle: 0.3,
    arc: 0,
    touch: -0.045,
  },
  tap: {
    ...INSIDE,
    back: 0.46,
    follow: 0.42,
    loft: 0.36,
    wrap: 2,
    opening: 0.94,
    lean: 0.05,
    tilt: 0.06,
    away: 0.02,
    angle: 0.3,
    arc: -0.02,
  },
  toe: {
    ...LACES,
    back: 0.6,
    follow: 0.5,
    loft: 0.5,
    wrap: 0,
    opening: 0.03,
    pitch: 0.06,
    lean: 0.09,
    tilt: 0.02,
    away: 0.0,
    angle: 0.08,
    arc: 0,
    touch: -0.012,
  },
};

/** Aynı an her izleyişte aynı türü seçsin diye çeşitlilik kayıttan türer. */
export function shotSeed(x: number, z: number, release: number) {
  const v = Math.sin(x * 12.9898 + z * 78.233 + release * 3.717) * 43758.5453;
  return v - Math.floor(v);
}

export function chooseKind(s: StrikeContext, hurry: number): StrikeKind {
  const range = s.range ?? s.distance;
  const seed = s.seed ?? 0;
  // İkinci zar: falso türleri öteki seçimlerle aynı anlara yığılmasın.
  const flair = (seed * 7.31) % 1;
  // Kayıtta güç çoğu şutta tavandadır; kontrollü vuruşu topun ortalama hızı ele verir.
  const calm =
    s.duration !== undefined &&
    s.distance / s.duration < 18.5 &&
    hurry < 0.73 &&
    seed < 0.64 &&
    range < 21;
  const wide = ["LW", "RW", "LM", "RM"].includes(s.position ?? "");

  if (s.freeKick) {
    // Yakındaki baraj çarpışması uçuş mesafesini kısaltabilir.
    if (s.distance < 12) return "instep";
    // Cepheden ve uzaktan dönmeyen toplar, yandan ya da yakından baraj üstü falso.
    if (s.distance >= 20.5 && s.power >= 0.9 && s.angle < 0.3) {
      if (s.distance > 27) return seed < 0.45 ? "knuckle" : seed < 0.7 ? "leaf" : "trivela";
      if (seed < 0.55) return seed < 0.25 ? "knuckle" : "leaf";
    }
    // Barajın dışından dolanan dış ayak.
    return s.distance >= 19 && s.power >= 0.85 && seed > 0.88 ? "trivela" : "curl";
  }
  // Kaleci bir yana yatmışken yavaş ve yerden kalkan penaltı ortaya bırakılır.
  if (s.penalty && s.keeper && s.power < 0.9 && s.height > 0.5 && s.angle < 0.13 && seed < 0.6)
    return "panenka";
  const k = s.keeper;
  if (
    k &&
    !s.penalty &&
    k.off > 2.5 &&
    k.gap > 3 &&
    k.gap < 15 &&
    k.side < 2.8 &&
    s.distance > 7 &&
    s.distance < 26 &&
    s.height > 0.45 &&
    (s.duration ?? 0) > 0.6
  )
    return "chip";
  // Altıpas tek bir teknik değil. Yetişme hamlesiyle ayarlanmış bitirişi ayır.
  if (!s.penalty && range < 7.2) {
    // Kaleyi karşıdan gören sakin oyuncu yanından gelen topun yönünü değiştirir.
    if (
      s.angle < 0.12 &&
      Math.abs(s.lateral) > 0.6 &&
      s.speed < 2.6 &&
      s.nearest > 2 &&
      s.height < 1.2
    )
      return "tap";
    if (range < 2.4 || s.distance < 1.8 || (s.speed < 2.5 && seed > 0.84 && s.height < 1.2))
      return "tap";
    if (s.height > 1.32 && s.power > 0.72) return "instep";
    if (s.height < 0.44) return "low";
    if (s.lateral > 1.15 && s.offset > 0.04 && s.angle > 0.24) return "outside";
    if (s.nearest < 1.05 && hurry > 0.72 && seed > 0.78) return "toe";
    return s.power > 0.82 && (s.speed > 3.8 || seed < 0.32) ? "instep" : "placed";
  }
  if (!s.penalty && range < 15 && hurry > 0.6 && s.nearest < 1.5 && s.height < 1.2 && seed > 0.8)
    return "toe";
  // Kayıtlı hedefi, süreyi ve sonucu koru. Aynı mesafeden gelen
  // vuruşlarda yaklaşma açısı ve baskıya göre bilek ve takip değişsin.
  if (
    !s.penalty &&
    s.seed !== undefined &&
    range >= 10 &&
    range < 26 &&
    s.distance > 8 &&
    s.duration !== undefined
  ) {
    if (s.height < 0.62 && s.angle > 0.22 && s.lateral > 0.7 && s.offset > 0 && flair < 0.48)
      return "outside";
    if (
      s.height >= 0.65 &&
      s.height < 1.9 &&
      s.nearest > 2.2 &&
      hurry < 0.52 &&
      s.angle > 0.14 &&
      flair < 0.38
    )
      return "finesse";
    if (s.height > 1.25 && s.speed > 3 && s.power > 0.78 && s.angle < 0.28 && flair < 0.31)
      return "dip";
    if (s.height < 0.45 && s.speed < 3 && hurry < 0.35 && s.nearest > 2 && flair < 0.45)
      return "placed";
  }
  // Top vuruş bacağının önünde ya da dışındayken uzaktan dış ayak falsosu.
  if (
    !s.penalty &&
    s.distance >= 13 &&
    range < 30 &&
    s.power >= 0.7 &&
    s.height > 0.2 &&
    hurry < 0.85 &&
    s.lateral > -0.4 &&
    flair > (s.lateral > 0.4 ? 0.74 : 0.92)
  )
    return "trivela";
  // Top vuruş bacağının iç yanındaysa ayak içiyle sert falso.
  if (
    !s.penalty &&
    s.distance >= 15 &&
    range < 30 &&
    s.power >= 0.75 &&
    s.height > 0.25 &&
    hurry < 0.75 &&
    s.lateral < 0.9 &&
    flair > 0.26 &&
    flair < 0.56
  )
    return "whip";
  if (
    !s.penalty &&
    s.distance >= 18 &&
    s.power >= 0.8 &&
    s.height > 0.35 &&
    s.angle < 0.45 &&
    hurry < 0.65 &&
    flair < 0.17 &&
    flair > 0
  )
    return "leaf";
  // Çapraza geçen ya da çizgiden içeri kesen: uzak direğe dönen plase.
  if (
    !s.penalty &&
    s.distance >= 12 &&
    range < 27 &&
    hurry < 0.8 &&
    s.height < 2.2 &&
    s.angle > (wide ? 0.12 : 0.2) &&
    seed < (wide ? 0.5 : 0.3)
  )
    return "finesse";
  if (!s.penalty && s.power >= 0.9 && s.height > 1.35 && s.distance >= 9 && seed > 0.45)
    return "rocket";
  if (
    !s.penalty &&
    s.distance >= 17 &&
    s.power >= 0.85 &&
    s.height > 0.3 &&
    seed > 0.35 &&
    seed < 0.75
  )
    return "dip";
  if (s.height <= 0.58 && (s.power >= 0.7 || hurry > 0.45) && !(calm && seed < 0.4)) return "low";
  // Yalnız top vuruş bacağının dışına açılmış ve dönüş için alan daralmışsa.
  if (
    !s.penalty &&
    s.distance >= 4 &&
    s.distance < 23 &&
    s.nearest < 2.4 &&
    s.offset > 0.12 &&
    s.lateral > (wide ? 0.4 : 0.6)
  )
    return "outside";
  if (
    !s.penalty &&
    s.distance >= 21 &&
    s.power >= 0.92 &&
    s.angle < 0.4 &&
    hurry < 0.5 &&
    seed > 0.5
  )
    return "knuckle";
  const near = wide || s.position === "AM" ? 19 : s.position === "ST" ? 16 : 14;
  if (
    (s.penalty && s.power < 0.92) ||
    (calm && s.height < 1.95 && !s.penalty) ||
    (range < near && s.power < 0.97 && hurry < 0.73 && s.height < 1.85)
  )
    return "placed";
  return "instep";
}

/** Uçuşun iki ucu arasında topun yükselişi (m). `rise` yay payı, `u` yolun oranı. */
export function flightLift(kind: StrikeKind | undefined, rise: number, u: number) {
  // Dönmeyen top uzun süre düz gider, son bölümde birden düşer.
  if (kind === "knuckle") return rise * u * (1 - u ** 3.4);
  // Ölü yaprak daha da geç çöker.
  if (kind === "leaf") return rise * u * (1 - u ** 4);
  // Falsolu top barajı aşınca üst dönüşle iner.
  if (kind === "curl" || kind === "finesse" || kind === "trivela" || kind === "whip")
    return rise * u * (1 - u ** 1.7);
  // Üst falso: tepeye geç çıkar, kalecinin önünde birden iner.
  if (kind === "dip") return rise * u * (1 - u ** 2.6);
  return rise * u * (1 - u);
}

const FORCE: Record<string, number> = {
  rocket: 1,
  bicycle: 0.95,
  knuckle: 0.92,
  instep: 0.88,
  volley: 0.88,
  dip: 0.82,
  low: 0.78,
  toe: 0.7,
  penaltyKick: 0.7,
  curl: 0.62,
  outside: 0.6,
  trivela: 0.8,
  whip: 0.74,
  leaf: 0.76,
  finesse: 0.5,
  header: 0.45,
  placed: 0.42,
  tap: 0.25,
  chip: 0,
  panenka: 0,
};
/** Vuruşun ağdaki şiddeti, 0–1: füze ağı sonuna kadar gerer, aşırtma yalnızca okşar. */
export function strikeForce(kind: string | undefined, power: number) {
  return (FORCE[kind ?? ""] ?? 0.55) * Math.min(1, 0.45 + 0.6 * power);
}

/** Yayın büyüklüğü (m): tür, yol ve uçuş süresi. */
export function flightRise(
  kind: StrikeKind | undefined,
  distance: number,
  duration: number,
  power: number,
) {
  switch (kind) {
    case "knuckle":
      return Math.min(4.3, distance * 0.155);
    case "leaf":
      return Math.min(4.8, distance * 0.18);
    case "trivela":
    case "whip":
      return Math.min(2.6, distance * 0.1);
    case "curl":
      return Math.min(4.2, distance * 0.17, 1.85 * duration ** 2);
    case "finesse":
      return Math.min(3.2, distance * 0.13, 1.72 * duration ** 2);
    case "dip":
      return Math.min(3.4, distance * 0.13, 2.2 * duration ** 2);
    case "rocket":
      return Math.min(0.9, distance * 0.045);
    case "panenka":
      return Math.min(3.1, 7 * duration ** 2);
    case "chip":
      return Math.min(13, distance * 0.86, 17 * duration ** 2);
    case "low":
      return Math.min(0.32, distance * 0.023);
    case "tap":
      return distance * 0.03;
    case "toe":
      return distance * 0.055;
    default:
      return Math.min(4.905 * duration ** 2, distance * (0.17 - 0.098 * power), 5.1);
  }
}

/** Dönmeyen topun hava direncindeki küçük yalpası: [yana, yukarı] (m). İki uçta sıfır. */
export function flutter(kind: StrikeKind | undefined, u: number): [number, number] {
  if (kind !== "knuckle" && kind !== "leaf") return [0, 0];
  const w = 16 * u ** 2 * (1 - u) ** 2;
  // Yaprak bir yana süzülüp öteki yana döner; sert vuruş kısa kısa titrer.
  if (kind === "leaf") return [w * 0.52 * Math.sin(7.4 * u - 0.5), w * 0.05 * Math.sin(9 * u)];
  return [
    w * (0.34 * Math.sin(12 * u) - 0.15 * Math.sin(19 * u)),
    w * 0.075 * Math.sin(15.5 * u + 0.8),
  ];
}

/** Topun kendi ekseninde dönüşü. `rate` yuvarlanmaya göre hız, `roll` ileri (+) ya da
 * geri (−) dönüş, `side` düşey eksen payı. */
export function ballSpin(shot: DrivenShot | undefined, air: number) {
  const turn = Math.sign(shot?.bend ?? 0);
  switch (shot?.kind) {
    case "knuckle":
      // 25 metrede yaklaşık yarım tur.
      return { rate: 0.014, roll: 1, side: 0.27 * air };
    case "leaf":
      // Yaprak gibi: ağır ağır, eğik eksende.
      return { rate: 0.05, roll: 1, side: 0.5 * air };
    case "trivela":
    case "whip":
      return { rate: 0.44, roll: 0.6, side: turn * 2.2 };
    case "placed":
    case "outside":
      return { rate: 0.32, roll: 1, side: turn * 1.35 };
    case "finesse":
    case "curl":
      return { rate: 0.42, roll: 0.55, side: turn * 2.1 };
    case "dip":
      return { rate: 1.5, roll: 1, side: 0 };
    case "panenka":
    case "chip":
      return { rate: 0.36, roll: -1, side: 0 };
    case "instep":
      return { rate: 1 - 0.86 * air, roll: 1 - 2 * air, side: turn * 0.25 * air };
    case "toe":
      return { rate: 1 - 0.93 * air, roll: 1, side: 0 };
    default:
      return { rate: 1 - 0.78 * air, roll: 1, side: 0.27 * air };
  }
}

const GOAL_LINE = 52.5;
const POST = 3.66;

/** Falso, topun kale çizgisini geçtiği yeri değiştirmesin: auta giden şut direğin içinden,
 * gol olan şut direğin dışından geçmesin. Gerekirse sapmayı azaltır. `out` verilirse ve kısa
 * düz yol kaleden geçiyorsa topu direğin dışına açacak kadar büker. */
export function fairBend(
  x: number,
  z: number,
  dx: number,
  dz: number,
  bend: number,
  out = false,
): number {
  const dir = Math.sign(dx);
  // Çizgiye varmayan yolda (kurtarış, blok) uçlar zaten sabittir.
  if (!dir || (x + dx) * dir <= GOAL_LINE) return bend;
  const crossing = (k: number) => {
    let lo = 0,
      hi = 1;
    for (let n = 0; n < 18; n++) {
      const u = (lo + hi) / 2;
      const c = k * 4 * u * (1 - u) * (0.58 + 0.84 * u);
      if ((x + dx * u - dz * c) * dir < GOAL_LINE) lo = u;
      else hi = u;
    }
    return z + dz * lo + dx * k * 4 * lo * (1 - lo) * (0.58 + 0.84 * lo);
  };
  const straight = crossing(0);
  const inside = Math.abs(straight) < POST;
  if (out && inside) {
    const turn = Math.sign(z + dz) * dir;
    for (let k = 0.03; k <= 0.36; k += 0.03)
      if (crossing(turn * k) * Math.sign(z + dz) > POST + 0.2) return turn * k;
    return bend;
  }
  const need = Math.min(0.24, Math.abs(POST - Math.abs(straight)));
  for (let k = bend, n = 0; n < 7; n++, k *= 0.72) {
    const at = crossing(k);
    const room = inside ? POST - Math.abs(at) : Math.abs(at) - POST;
    if (room >= need - 1e-6 && (inside || at * straight > 0)) return k;
  }
  return 0;
}

/** Falsonun payını, yolda en az oyuncuya değecek biçimde seçer. Eşitlikte türün kendi kavisi
 * kalır; düz vuruşta yalnızca hafif bir açılma denenir. */
export function clearLane(bend: number, straightish: boolean, touched: (bend: number) => number) {
  const options = straightish
    ? [bend, bend + 0.024, bend - 0.024, bend + 0.042, bend - 0.042]
    : [bend, bend * 0.72, bend * 1.26, bend * 0.45, bend * 0.15];
  let best = bend,
    least = Infinity;
  for (const k of options) {
    const n = touched(k);
    if (n < least) {
      best = k;
      least = n;
    }
    if (!least) break;
  }
  return best;
}

/** Arka reklam panosunun topa yakın yüzü (m, saha ortasından). */
const BOARD = 58.55;
/** Kale arkası tribünün ilk sırası (m). */
const STAND = 60.6;
/** Aut topunun panoya gidip kayıttaki yerine dönmesi (sn). */
export const RUN_OFF = 1.7;

/** Auta giden topun çizgiden sonraki devamı: hızıyla panoya gider, seker ve kayıttaki yerine
 * karışır. Kayıt topu çizginin hemen arkasında durdurduğu için yalnız görüntüde vardır.
 * `after` uçuşun bitişinden geçen süre; dönen değer uç noktaya göre ileri yol, ağırlık, yükseklik. */
export function runOff(
  path: Pick<DrivenShot, "release" | "end" | "x" | "dx" | "dz" | "height" | "over">,
  after: number,
): { travel: number; weight: number; height: number; gone?: boolean } | null {
  if (after < 0 || after >= RUN_OFF) return null;
  const length = Math.hypot(path.dx, path.dz);
  if (path.over !== undefined) {
    // Üstten aut: top filenin üstünden tribüne gider, oyuna yenisi girer.
    const pace = Math.max(13, Math.min(26, (0.85 * length) / (path.end - path.release)));
    const reach = ((STAND - Math.abs(path.x + path.dx)) * length) / Math.abs(path.dx);
    const s = Math.min(after, Math.max(0.05, reach / pace));
    const height = path.height + path.over * s - 4.905 * s * s;
    return { travel: pace * s, weight: 1, height: Math.max(0, height), gone: after > s };
  }
  const speed = Math.min(17, (0.8 * length) / (path.end - path.release));
  // Panoya kadar eldeki yol, topun gidiş doğrultusunda.
  const room = Math.max(0, ((BOARD - Math.abs(path.x + path.dx)) * length) / Math.abs(path.dx));
  const hit = Math.min(room, 9) / speed;
  const travel =
    after < hit
      ? speed * after
      : hit * speed - (0.24 * speed * (1 - Math.exp(-2.2 * (after - hit)))) / 2.2;
  const settle = Math.min(1, Math.max(0, (after - 0.75) / (RUN_OFF - 0.75)));
  // Önce serbest düşüş, sonra çimde giderek alçalan iki sekme.
  let height = 0;
  let from = 0;
  let up = 0;
  let y = path.height;
  for (let n = 0; n < 4; n++) {
    const land = (up + Math.sqrt(up * up + 19.62 * y)) / 9.81;
    if (after < from + land) {
      const s = after - from;
      height = y + up * s - 4.905 * s * s;
      break;
    }
    from += land;
    up = 0.48 * (9.81 * land - up);
    y = 0;
  }
  return {
    travel,
    weight: 1 - settle * settle * (3 - 2 * settle),
    height: Math.max(0, height),
  };
}

/** Takip savuruşunun yüksekliği (m) ve bunun için inişten önce kazanılan süre (maç sn). */
export function followArc(plan: { follow: number; loft: number }) {
  const swing = plan.follow * plan.loft;
  return { height: 0.47 * swing, hold: 0.05 * Math.min(1.25, swing) };
}
