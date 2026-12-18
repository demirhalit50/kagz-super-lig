import type { DrivenShot } from "./strike";

export type StrikeKind = "instep" | "placed" | "outside" | "low" | "knuckle";

export interface StrikeContext {
  position?: string;
  foot: number;
  power: number;
  distance: number;
  height: number;
  freeKick: boolean;
  penalty: boolean;
  // Enine hız ve topun gövdeye göre açıklığı vuran ayağa doğru pozitif.
  speed: number;
  lateral: number;
  offset: number;
  nearest: number;
  angle: number;
}

const unit = (v: number) => Math.min(1, Math.max(0, v));

function choose(s: StrikeContext, hurry: number): StrikeKind {
  const wide = ["LW", "RW", "LM", "RM"].includes(s.position ?? "");
  if (s.freeKick) {
    // Yakındaki baraj çarpışması uçuş mesafesini kısaltabilir.
    if (s.distance < 12) return "instep";
    return s.distance >= 24 && s.power >= 0.9 && s.angle < 0.1 ? "knuckle" : "placed";
  }
  if (s.height <= 0.58 && (s.power >= 0.7 || hurry > 0.45)) return "low";
  // Yalnız top vuruş bacağının dışına açılmış ve dönüş için alan daralmışsa.
  if (
    !s.penalty &&
    s.distance >= 4 &&
    s.distance < 21 &&
    s.nearest < 1.9 &&
    s.offset > 0.26 &&
    s.lateral > (wide ? 0.65 : 1.05)
  )
    return "outside";
  const range = wide || s.position === "AM" ? 19 : s.position === "ST" ? 16 : 14;
  if (
    (s.penalty && s.power < 0.92) ||
    (s.distance < range && s.power < 0.97 && hurry < 0.73 && s.height < 1.85)
  )
    return "placed";
  return "instep";
}

// Görsel profil. Mevki, koşu ve topun son konumu kayıtlı veridir.
// Duruş değerleri radyan, destek ayağının topa uzaklığı metredir.
export function strikePlan(s: StrikeContext) {
  const pressure = unit((2.15 - s.nearest) / 1.4);
  const run = s.freeKick || s.penalty ? 0 : unit(s.speed / 7);
  const cut = run * unit(Math.abs(s.lateral) / 3.5);
  const hurry = s.freeKick || s.penalty ? 0 : unit(0.7 * pressure + 0.55 * cut + 0.22 * run);
  const kind = choose(s, hurry);
  const inside = kind === "placed",
    outside = kind === "outside";
  const dead = kind === "knuckle",
    low = kind === "low";
  const arc = inside ? -0.039 : outside ? 0.031 : dead ? 0 : -0.005;
  return {
    run,
    hurry,
    bank: cut * Math.sign(s.lateral),
    bend: s.foot * arc * unit((s.distance - 2) / 14),
    back: (inside ? 0.76 : outside ? 0.79 : 1) * (1 - 0.32 * hurry),
    follow: (dead ? 0.38 : inside ? 0.74 : low ? 0.69 : 1) * (1 - 0.2 * hurry),
    ...bootFace(kind),
    plantWidth: (inside ? 0.286 : outside ? 0.222 : 0.244) + 0.026 * run,
    plantBack: (low ? -0.018 : inside ? 0.013 : 0.026) - 0.015 * run,
  };
}
export function bootFace(kind: StrikeKind) {
  const inside = kind === "placed",
    outside = kind === "outside",
    dead = kind === "knuckle";
  return {
    kind,
    opening: inside ? 1.24 : outside ? -0.51 : dead ? 0.035 : 0.12,
    pitch: inside ? 0.075 : outside ? 0.39 : kind === "low" ? 0.42 : dead ? 0.47 : 0.53,
  };
}
export type StrikePlan = ReturnType<typeof strikePlan>;

// Kaleci ilk çıkış doğrultusuna yüklenir. Falsoda ve az dönen topta
// son karar daha geç verilir. Eldivenin varış zamanı değişmez.
export function readStrike(
  p: DrivenShot,
  side: number,
  hit: number,
  start: number,
  second: boolean,
) {
  const angle = Math.atan2(Math.abs(p.dz), Math.abs(p.dx));
  const bias = Math.abs(p.dx) * p.bend * 2.32;
  const uncertainty = p.kind === "knuckle" ? 1 : unit(Math.abs(bias) / 2);
  const delay = second ? 0.095 : 0.135 + 0.058 * uncertainty + 0.025 * unit(angle);
  const reactAt = Math.max(start, p.release + Math.min(delay, (hit - p.release) * 0.55));
  // İlk teğetin kalecinin yerel soluna düşen bileşeni. Kaleci şuta karşı bakar.
  const trackAt = p.release + delay;
  return {
    reactAt,
    read: {
      trackAt,
      preload: second ? 0 : unit((start - trackAt) / 0.32),
      adjust: Math.max(-1, Math.min(1, bias * 0.52)) * side,
      angle: unit(angle / 0.75),
      uncertainty,
    },
  };
}
