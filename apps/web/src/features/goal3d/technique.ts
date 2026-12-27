import { finishStyle } from "./finishing";
import { chooseKind, STYLES, type StrikeContext } from "./shot-kinds";
import type { DrivenShot } from "./strike";

export type { StrikeContext, StrikeKind } from "./shot-kinds";

const unit = (v: number) => Math.min(1, Math.max(0, v));

// Görsel profil. Mevki, koşu ve topun son konumu kayıtlı veridir.
// Duruş değerleri radyan, destek ayağının topa uzaklığı metredir.
export function strikePlan(s: StrikeContext) {
  const pressure = unit((2.15 - s.nearest) / 1.4);
  const run = s.freeKick || s.penalty ? 0 : unit(s.speed / 7);
  const cut = run * unit(Math.abs(s.lateral) / 3.5);
  const hurry = s.freeKick || s.penalty ? 0 : unit(0.7 * pressure + 0.55 * cut + 0.22 * run);
  const styleOfPlay = finishStyle(s);
  const base = chooseKind(s, hurry);
  // Duran top, özel falso ve kaleci üstünden aşırma planlarını koru.
  const ordinary = base === "placed" || base === "instep" || (base === "toe" && s.nearest > 0.95);
  const kind =
    styleOfPlay === "lift"
      ? "chip"
      : !ordinary
        ? base
        : styleOfPlay === "guide"
          ? s.distance > 11
            ? "finesse"
            : "placed"
          : styleOfPlay === "power"
            ? "instep"
            : styleOfPlay === "quick" && s.height < 1.12
              ? "placed"
              : base;
  const style = STYLES[kind];
  // Kayıtlı vuruş türünü ve uçuşu koru. Vuruşa geliş, destek tabanı
  // ve bacağın devam hareketi aynı türde bile farklılaşır.
  const release = strikeMotion(s, hurry);
  return {
    ...style,
    kind,
    run,
    hurry,
    bank: Math.max(-1, Math.min(1, cut * Math.sign(s.lateral) + release.lean)),
    // Her vuruşun falsosu biraz başkadır: kimi az, kimi çok döner.
    bend:
      s.foot *
      style.arc *
      unit((s.distance - 2) / 11) *
      (0.85 + 0.4 * (Math.round((((s.seed ?? 0.375) * 3.7) % 1) * 20) / 20)),
    back:
      style.back *
      release.load *
      (1 - 0.32 * hurry) *
      (styleOfPlay === "quick" ? 0.67 : styleOfPlay === "power" ? 1.09 : 1),
    follow:
      style.follow *
      release.finish *
      (1 - 0.2 * hurry) *
      (styleOfPlay === "quick" ? 0.8 : styleOfPlay === "power" ? 1.12 : 1),
    plantWidth: style.plantWidth + 0.018 * run + release.width,
    plantBack: style.plantBack - 0.012 * run,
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
  const uncertainty = p.kind === "knuckle" || p.kind === "leaf" ? 1 : unit(Math.abs(bias) / 2);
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

export function strikeMotion(s: StrikeContext, hurry: number) {
  const side = Math.sign(s.lateral) || s.foot;
  if (s.penalty || s.freeKick || s.seed === undefined)
    return { load: 1, finish: 1, width: 0, lean: 0 };
  if (hurry > 0.61 || s.nearest < 1.12)
    return { load: 0.74, finish: 0.72, width: 0.018, lean: -side * 0.12 };
  if (Math.abs(s.lateral) > 2.7)
    return { load: 0.88, finish: 1.12, width: 0.024, lean: side * 0.14 };
  if (s.height < 0.6 && s.power > 0.66) return { load: 1.08, finish: 0.78, width: 0.012, lean: 0 };
  if (s.distance > 17 && s.speed > 3.6)
    return { load: 1.13, finish: 1.16, width: 0.02, lean: -side * 0.08 };
  if (s.seed < 0.38) return { load: 0.91, finish: 1.08, width: 0.014, lean: side * 0.09 };
  return { load: 1, finish: 0.94, width: -0.005, lean: 0 };
}
