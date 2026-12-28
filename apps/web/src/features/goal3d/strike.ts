import { flightLift, flightRise, flutter, type StrikeKind } from "./shot-kinds";

// Topu kontrol eden ayağın konumu ile şutun başlangıcı aynı noktadır.
// Konumlar kayıt yönünde metre, saatler maç saniyesi.
export interface Preparation {
  runUp: boolean;
  firstTime?: boolean;
  start: number;
  ready: number;
  release: number;
  fromX: number;
  fromZ: number;
  x: number;
  z: number;
  /** Hareketli topta vuruş noktasının kayda göre farkı ve bu farkın yayılmaya başladığı an. */
  glide?: { from: number; dx: number; dz: number };
}

// Bir gösterim karesi kadar süren temasın ilk kısmı kramponun topa
// ulaşması, son kısmı topun ayaktan ayrılmasıdır.
export const IMPACT = 0.018;

export function prepareBall(p: Preparation, t: number, sign: number): [number, number] {
  if (t >= p.ready) return [sign * p.x, sign * p.z];
  const u = Math.max(0, (t - p.start) / (p.ready - p.start));
  // Kayıttaki bir sonraki örnek şutun hızını da içeriyor olabilir.
  // Kontrollü geliş tek yönde yavaşlar, sekme veya geriye salınım yapmaz.
  // Tek pasta top durmadan, geliş hızıyla ayağa değer.
  const s = p.firstTime ? u : u * (2 - u);
  return [sign * (p.fromX + (p.x - p.fromX) * s), sign * (p.fromZ + (p.z - p.fromZ) * s)];
}
/** Ayaktan çıkan şutun saha düzlemindeki iki ucu ve görsel uçuşu.
 * Süre ile sonuç kayıttan gelir. Rakamlar metre ve maç saniyesidir. */
export interface DrivenShot {
  kind?: StrikeKind;
  /** Auta giden top uçuş bitince panoya doğru yoluna devam eder. */
  missed?: boolean;
  /** Üst direğin üstünden auta giden topun çizgideki dikey hızı (m/sn). */
  over?: number;
  cross?: {
    start: number;
    x: number;
    z: number;
    from: number;
    height: number;
    /** Falsolu ortada topun `start` anındaki hızı (m/sn): yol kavisini bozmadan alına iner. */
    pace?: { x: number; y: number; z: number };
  };
  release: number;
  end: number;
  x: number;
  z: number;
  dx: number;
  dz: number;
  drag: number;
  settle: number;
  bend: number;
  height: number;
  lift: number;
  angle: number;
}

export function drivePath(
  release: number,
  end: number,
  x: number,
  z: number,
  dx: number,
  dz: number,
  height: number,
  power: number,
  bend: number,
  kind?: StrikeKind,
): DrivenShot {
  const distance = Math.hypot(dx, dz);
  const duration = end - release;
  // v' = -k v². Hızlı kayıtta sürükleme ekleyerek ilk hızı
  // gereksiz büyütme. Yatay uzaklık ve varış anı değişmez.
  const mean = distance / duration;
  const drag = Math.min(
    0.68,
    distance *
      (kind === "placed" || kind === "finesse" || kind === "curl" || kind === "whip"
        ? 0.014
        : 0.014 + 0.011 * power),
    Math.max(0, Math.log(38 / mean) * 1.8),
  );
  // Motorun seyrek örneklerinde bekleme de uçuş süresine girebilir.
  // Yükselişi yatay ilerlemeye bağla. Sert vuruş daha düz çıkar.
  // Çok yakında, topa erişilen kare ile eldivenin durduğu kare
  // arasındaki beklemeyi uçuşun sonuna yay. İlk hızın büyümesini sınırla.
  const settle = Math.max(0, Math.min(0.78, (11 - mean) / 8));
  const lift = flightRise(kind, distance, duration, power);
  return {
    kind,
    release,
    end,
    x,
    z,
    dx,
    dz,
    drag,
    settle,
    bend,
    height,
    lift,
    angle: Math.atan2(height + lift, distance),
  };
}

export function driveProgress(path: DrivenShot, t: number) {
  const duration = path.end - path.release;
  const contact = Math.min(IMPACT, duration * 0.05);
  const s = Math.min(1, Math.max(0, (t - path.release - contact) / (duration - contact)));
  const u = s + path.settle * s * (1 - s) * (2 - s);
  return path.drag > 0 ? Math.log1p(u * Math.expm1(path.drag)) / path.drag : u;
}

/** `a`dan `b`ye, verilen ilk hızla başlayan sabit ivmeli geçiş. */
const bow = (a: number, b: number, v: number, u: number) => a + v * u + (b - a - v) * u * u;

export function driveHeight(path: DrivenShot, t: number) {
  const c = path.cross;
  if (c && t < path.release) {
    const u = Math.max(0, (t - c.start) / (path.release - c.start));
    if (c.pace) return Math.max(0, bow(c.from, c.height, c.pace.y * (path.release - c.start), u));
    // Ortanın tepesinden alnın veya kramponun yüksekliğine in.
    const arch = Math.min(
      4.905 * (path.release - c.start) ** 2,
      Math.abs(c.from - c.height) + 0.65,
    );
    return c.from + (c.height - c.from) * u + arch * u * (1 - u);
  }
  const u = driveProgress(path, t);
  return (
    (c?.height ?? 0) * (1 - u) +
    u * path.height +
    flightLift(path.kind, path.lift, u) +
    flutter(path.kind, u)[1]
  );
}

export function drivePosition(path: DrivenShot, t: number, sign: number): [number, number] {
  const c = path.cross;
  if (c && t < path.release) {
    const u = Math.max(0, (t - c.start) / (path.release - c.start));
    if (c.pace) {
      const seconds = path.release - c.start;
      return [
        sign * bow(c.x, path.x, c.pace.x * seconds, u),
        sign * bow(c.z, path.z, c.pace.z * seconds, u),
      ];
    }
    const s = u + 0.14 * u * (1 - u);
    return [sign * (c.x + (path.x - c.x) * s), sign * (c.z + (path.z - c.z) * s)];
  }
  const u = driveProgress(path, t);
  // Girdap sapması iki uçta da konumu ve ilk teğeti korur. Geri
  // sarıldığında ve diğer yarı saha görünümünde aynı izi verir.
  const curve =
    flutter(path.kind, u)[0] / Math.hypot(path.dx, path.dz) +
    path.bend * 4 * u * (1 - u) * (0.58 + 0.84 * u);
  return [
    sign * (path.x + path.dx * u - path.dz * curve),
    sign * (path.z + path.dz * u + path.dx * curve),
  ];
}

/** Aut şutunu uçuştan sonra da sürdürür. `over`: üst direğin üstünden gider. */
export function sendOut(path: DrivenShot, over: boolean) {
  path.missed = true;
  if (!over) return;
  // Bu top inmeyi beceremedi: kavisi basıktır, çizgiyi geçerken dik düşmez.
  path.lift *= 0.4;
  path.angle = Math.atan2(path.height + path.lift, Math.hypot(path.dx, path.dz));
  const fall = (driveHeight(path, path.end) - driveHeight(path, path.end - 0.04)) / 0.04;
  path.over = Math.max(-1.5, Math.min(7, fall));
}

// 1× yayında bir gerçek saniye yaklaşık üç (2,7) maç saniyesidir. İki çizim arasında
// temasın tamamı atlanırsa yalnız 3D görünümde bir kareyi temasa ayır.
// Gecikme kaleciye/bloka varmadan söner. Geri sarma ve aramada geçmiş
// kullanılmaz. Zamanında çizilmiş karelerin saatine dokunma.
export function contactClock() {
  let last: number | undefined;
  let instant: { at: number; release: number } | undefined;
  let delay: { at: number; finish: number; path: DrivenShot; shot: boolean } | undefined;
  return (
    actions: readonly {
      drive?: DrivenShot;
      preparation?: Preparation;
      target?: { time: number };
    }[],
    now: number,
    snap: boolean,
  ) => {
    const previous = last;
    last = now;
    if (snap || previous === undefined || now < previous || now - previous > 0.25) {
      delay = undefined;
      instant = undefined;
      return;
    }
    if (instant?.at === now) return { t: instant.release, height: 0 };
    instant = undefined;
    if (delay && now >= delay.finish) delay = undefined;
    if (!delay && now > previous) {
      for (const a of actions) {
        const p = a.drive;
        if (!p) {
          // Direk ve kayıttan izlenen diğer şutlarda yeni yörünge kurma.
          // Top bir sonraki karede kayıtlı izine döneceği için yalnız
          // atlanan temas karesini göster, sekmeyi geciktirme.
          const release = a.preparation?.release;
          if (
            a.target &&
            release !== undefined &&
            previous < release - 0.012 &&
            now >= release &&
            now < a.target.time - 0.03
          ) {
            instant = { at: now, release };
            return { t: release, height: 0 };
          }
          continue;
        }
        if (
          (!a.preparation && !p.cross) ||
          previous >= p.release - 0.012 ||
          now <= p.release + 0.012
        )
          continue;
        const finish = Math.min(p.release + 0.46, p.end - 0.03);
        if (now >= finish) continue;
        delay = { at: now, finish, path: p, shot: !!a.target || !!p.cross };
        break;
      }
    }
    if (!delay) return;
    const { at, finish, path, shot } = delay;
    const u = (now - at) / (finish - at);
    const t = path.release + (now - at) + (at - path.release) * u * u * (3 - 2 * u);
    return { t, height: shot ? driveHeight(path, t) : 0 };
  };
}
