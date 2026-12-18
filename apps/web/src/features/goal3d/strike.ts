/** Ayaktan çıkan şutun saha düzlemindeki iki ucu ve görsel uçuşu.
 * Süre ile sonuç kayıttan gelir. Rakamlar metre ve maç saniyesidir. */
export interface DrivenShot {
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
): DrivenShot {
  const distance = Math.hypot(dx, dz);
  const duration = end - release;
  // v' = -k v². Hızlı kayıtta sürükleme ekleyerek ilk hızı
  // gereksiz büyütme. Yatay uzaklık ve varış anı değişmez.
  const mean = distance / duration;
  const drag = Math.min(
    0.68,
    distance * (0.014 + 0.011 * power),
    Math.max(0, Math.log(38 / mean) * 1.8),
  );
  // Motorun seyrek örneklerinde bekleme de uçuş süresine girebilir.
  // Yükselişi yatay ilerlemeye bağla. Sert vuruş daha düz çıkar.
  // Çok yakında, topa erişilen kare ile eldivenin durduğu kare
  // arasındaki beklemeyi uçuşun sonuna yay. İlk hızın büyümesini sınırla.
  const settle = Math.max(0, Math.min(0.78, (11 - mean) / 8));
  const lift = Math.min(4.905 * duration ** 2, distance * (0.17 - 0.098 * power), 5.1);
  return {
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
  const s = Math.min(1, Math.max(0, (t - path.release) / (path.end - path.release)));
  const u = s + path.settle * s * (1 - s) * (2 - s);
  return path.drag > 0 ? Math.log1p(u * Math.expm1(path.drag)) / path.drag : u;
}

export function driveHeight(path: DrivenShot, t: number) {
  const u = driveProgress(path, t);
  return u * (path.height + path.lift * (1 - u));
}

export function drivePosition(path: DrivenShot, t: number, sign: number): [number, number] {
  const u = driveProgress(path, t);
  const curve = path.bend * 4 * u * (1 - u) * (0.58 + 0.84 * u);
  return [
    sign * (path.x + path.dx * u - path.dz * curve),
    sign * (path.z + path.dz * u + path.dx * curve),
  ];
}
