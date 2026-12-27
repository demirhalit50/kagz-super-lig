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
  return {
    ...style,
    kind,
    run,
    hurry,
    bank: cut * Math.sign(s.lateral),
    // Her vuruşun falsosu biraz başkadır: kimi az, kimi çok döner.
    bend:
      s.foot *
      style.arc *
      unit((s.distance - 2) / 11) *
      (0.85 + 0.4 * (Math.round((((s.seed ?? 0.375) * 3.7) % 1) * 20) / 20)),
    back:
      style.back *
      (1 - 0.32 * hurry) *
      (styleOfPlay === "quick" ? 0.67 : styleOfPlay === "power" ? 1.09 : 1),
    follow:
      style.follow *
      (1 - 0.2 * hurry) *
      (styleOfPlay === "quick" ? 0.8 : styleOfPlay === "power" ? 1.12 : 1),
    plantWidth: style.plantWidth + 0.018 * run,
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
