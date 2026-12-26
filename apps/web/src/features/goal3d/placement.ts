// Yalnızca 3B çizimde, sonucu zaten belli olan şutun varış noktasını seç.
// Koordinatlar devre dönüşünden önceki saha ekseninde, metre cinsinden.
type Aim = {
  seq: number;
  release: number;
  duration: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  keeperX: number;
  keeperZ: number;
};

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// Aynı şutun canlı görüntüsü, tekrar ve ileri sarma aynı hedefi bulur.
// Motorun rastgele sayı akışından tüketme, kadraj veya FPS kullanma.
export function variation(a: Aim) {
  const stamp = Math.round(a.release * 10);
  let n = Math.imul(a.seq + 1, 0x9e3779b1) ^ Math.imul(stamp, 0x85ebca6b);
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  return ((n ^ (n >>> 15)) >>> 0) / 4294967296;
}

export function finishTarget(a: Aim) {
  const dx = a.tx - a.x;
  if (!(Math.abs(dx) > 0.45 && Math.abs(Math.abs(a.tx) - 52.5) < 0.45 && a.duration > 0.08))
    return a.tz;
  const atKeeper = clamp((a.keeperX - a.x) / dx, 0, 1);
  if (!Number.isFinite(atKeeper + a.keeperZ)) return a.tz;
  // Zaten direğin içinden ve kalecinin uzağından geçen vuruşu koru.
  if (
    Math.abs(a.tz) >= 2.86 &&
    Math.abs(a.tz) <= 3.41 &&
    Math.abs(a.z + (a.tz - a.z) * atKeeper - a.keeperZ) >= 1.85
  )
    return a.tz;
  const seed = variation(a);
  // Topun merkeziyle direk arasında 25-80 cm bırak. Çok dar açıda
  // direğin ön yüzüne çarpmamak için giriş açısına göre payı büyüt.
  let best = -Infinity,
    target = a.tz;
  for (const side of [-1, 1]) {
    const slope = (side * 3.2 - a.z) / dx;
    const edge = 3.66 - Math.max(0.25, 0.16 * Math.hypot(1, slope));
    if (edge < 2.5) continue;
    const width = clamp(2.86 + 0.55 * ((seed + (side > 0 ? 0.39 : 0)) % 1), 2.5, edge);
    const candidate = side * width;
    const travel = Math.hypot(dx, candidate - a.z);
    if (travel / a.duration > 47) continue;
    const gap = Math.abs(a.z + (candidate - a.z) * atKeeper - a.keeperZ);
    const angle = Math.abs(Math.atan(slope) - Math.atan((a.tz - a.z) / dx));
    // Öncelik kaleciyi geçmek. İki köşe de açıksa eski yön ve
    // şut açısını gözet, simetrik penaltılarda tek tarafı kayırma.
    const score =
      2.7 * Math.min(2.55, gap) -
      angle * 1.15 +
      side * (0.38 * clamp(a.tz, -1, 1) + (seed - 0.5) * 1.65);
    if (score > best) {
      best = score;
      target = candidate;
    }
  }
  return target;
}

// Kalecide kalan merkez şutunda, eldiven ve topu birlikte yana taşı.
// Yetişemeyeceği bir dalış, ikinci bir sekme veya yeni bir pas üretme.
export function saveStep(a: Aim) {
  if (!(
    Math.abs(a.tz) < 1.22 &&
    Math.abs(a.tz - a.keeperZ) < 0.45 &&
    Math.abs(a.tx - a.keeperX) < 1.2 &&
    Math.abs(a.tx - a.x) > 3.2 &&
    a.duration > 0.46 &&
    a.duration < 2.6
  ))
    return 0;
  const seed = variation(a);
  const side = Math.abs(a.tz) > 0.16 ? Math.sign(a.tz) : seed < 0.5 ? -1 : 1;
  const distance = Math.min(1.48, (a.duration - 0.18) * 2.6, 1.34 + seed * 0.82 - Math.abs(a.tz));
  return distance >= 0.32 && Math.hypot(a.tx - a.x, a.tz + side * distance - a.z) / a.duration < 44
    ? side * distance
    : 0;
}

export interface SideStep {
  start: number;
  hit: number;
  end: number;
  offset: number;
}
export function stepOffset(step: SideStep, t: number) {
  if (t <= step.start || t >= step.end) return 0;
  const u =
    t < step.hit
      ? (t - step.start) / (step.hit - step.start)
      : 1 - clamp((t - step.hit - 0.08) / (step.end - step.hit - 0.08), 0, 1);
  return step.offset * u * u * (3 - 2 * u);
}

/** Kale çizgisi, direk ve üst direk (m). */
const LINE = 52.5;
const BAR = 2.44;

/**
 * Kaçan şutun auta çıktığı yer. Kayıt bütün autları kale ortasından 6,8 m yana koyar; gerçekte
 * isabetsiz şutların yarıya yakını üst direğin üstünden gider, yandan gidenler de her uzaklıktan
 * geçer. Yalnız görüntüdür: aut, autun olduğu taraf ve sonraki olaylar aynı kalır. `tz` kayıttaki
 * yandır; dönen değer uçuşun ucundaki en ve yüksekliktir.
 */
export function missTarget(
  a: Pick<Aim, "seq" | "release" | "x" | "z" | "tx" | "tz">,
  height: number,
  head = false,
): { z: number; height: number; over: boolean } {
  const dx = a.tx - a.x;
  const part = (LINE * Math.sign(a.tx) - a.x) / dx;
  // Dibinden ya da çizgiye paralel vurulan top kayıttaki yolunda kalır.
  if (!(part > 0.3 && part <= 1) || Math.abs(dx) < 3) return { z: a.tz, height, over: false };
  const seed = variation(a as Aim);
  const roll = (n: number) => (seed * n) % 1;
  const far = Math.hypot(LINE - Math.abs(a.x), a.z);
  // Uzaktan ve kafayla vuruş daha sık yükselir.
  const over = roll(17.3) < clamp(0.24 + 0.009 * far + (head ? 0.05 : 0), 0.24, 0.46);
  const side = Math.sign(a.tz) || 1;
  let line: number;
  let y: number;
  if (over) {
    line = side * (-1.4 + 4.6 * roll(53.9));
    y = BAR + 0.45 + roll(91.7) ** 1.7 * Math.min(4, 0.7 + 0.16 * far);
  } else {
    line = side * (4.15 + 3.4 * roll(53.9) ** 1.4);
    // Yandan gidenlerin bir bölümü de yüksektir.
    y = roll(91.7) > 0.78 ? 2.3 + 6 * (roll(91.7) - 0.78) : 0.15 + 2.2 * roll(91.7);
  }
  return {
    z: clamp(a.z + (line - a.z) / part, -13, 13),
    height: over ? y / Math.max(0.6, part) : y,
    over,
  };
}

// Alçak, bel hizası ve üst köşe. Yanal tercihten bağımsız örnekle.
// Çok kısa uçuşta ve zaten yükselmiş hava topunda mevcut yayı koru.
// Sert şutta üst köşenin payı büyür: jenerik gol topun çatala gitmesidir.
export function finishHeight(a: Aim, original: number, power = 0.75) {
  if (a.duration < 0.32 || Math.abs(a.tz) >= 2.75) return original;
  const r = (variation(a) * 31.7) % 1;
  const far = Math.hypot(a.tx - a.x, a.tz - a.z) >= 9;
  const top = power >= 0.85 && far ? 0.38 : 0.58;
  const low = top - 0.26;
  const height =
    r < low
      ? 0.15 + (0.35 * r) / low
      : r < top
        ? 0.68 + 2.2 * (r - low)
        : 1.69 + (0.41 * (r - top)) / (1 - top);
  return 0.88 * height + 0.12 * original;
}

// Yalnız kornere çelindiği bilinen ve gerçekten köşede biten kayıt.
// İlk yarım saniyede kale direğinin dışından geç, sonra çizgi dışında
// yavaşla. Duran top yerleşimine yaklaşırken tam kayıt konumuna dön.
export function tipToCorner(
  x: number,
  z: number,
  height: number,
  age: number,
  duration: number,
  cornerX: number,
  cornerZ: number,
  up = 2.95,
) {
  const side = Math.sign(x),
    out = Math.sign(z);
  if (!(
    duration >= 2.6 &&
    duration < 8 &&
    age >= 0 &&
    age < duration &&
    side * cornerX > 51 &&
    out * cornerZ > 31 &&
    Math.abs(x) > 44 &&
    Math.abs(x) < 52.4 &&
    Math.abs(z) > 1
  ))
    return;
  const smooth = (u: number) => {
    u = clamp(u, 0, 1);
    return u * u * (3 - 2 * u);
  };
  const u = age / duration;
  const along = Math.log1p(3.4 * u) / Math.log(4.4);
  const lateral = z + (cornerZ - z) * along;
  // Top direği geçmeden çizgiyi kesemez.
  const depth = Math.min(smooth(age / 0.92), smooth((Math.abs(lateral) - 3.2) / 2.5));
  const bx = x + (side * 53.55 - x) * depth;
  const gravity = 9.81;
  const fall = (up + Math.sqrt(up * up + 2 * gravity * height)) / gravity;
  let h = height + up * age - 0.5 * gravity * age * age;
  let dt = age - fall,
    velocity = (gravity * fall - up) * 0.49;
  for (let i = 0; i < 3 && dt >= 0; i++) {
    h = velocity * dt - 0.5 * gravity * dt * dt;
    dt -= (2 * velocity) / gravity;
    velocity *= 0.47;
  }
  return {
    x: bx + (cornerX - bx) * smooth((u - 0.74) / 0.26),
    z: lateral,
    height: Math.max(0, h),
    blend: 1 - smooth((u - 0.83) / 0.17),
  };
}
