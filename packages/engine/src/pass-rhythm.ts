import type { TeamInstructions } from "@kagz/shared";
import type { PersonalStyle } from "./play-style";
import { BALL_SPEED, type Keyframe } from "./positions";

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

interface Reception {
  order?: PersonalStyle;
  technique: number;
  space: number;
  distance: number;
  returnPass: boolean;
  forward: boolean;
  counter: boolean;
  /** Pasörün kendi kalesinden uzaklığı (saha boyunun oranı). */
  depth: number;
}

// Sonuçlanmış açık oyun pasının görüntüsü. Yeni alıcı, sonuç veya kura yok.
export function passRhythm(ins: TeamInstructions, r: Reception) {
  const pace = (ins.tempo - 3) / 2;
  const short = (3 - ins.passingStyle) / 2;
  const rush = r.counter && ins.transition === "direct" && r.forward;
  const hold = r.counter && ins.transition === "hold";
  const build = r.depth < 1 / 3 ? ins.buildUp : undefined;
  const finish = r.depth >= 2 / 3 ? ins.finalThird : undefined;
  const direct = r.forward && (rush || finish === "throughBall" || build === "long");
  const combine = finish === "workIntoBox" || build === "short";
  const prefersPass = r.order?.focus === "passMore" || ins.dribbling === "less";
  const free = ins.dribbling === "free" && !prefersPass;
  const skill = clamp((r.technique - 10) / 9, -1, 1);
  const pressure = clamp((4 - r.space) / 3, 0, 1);
  // Topu tek dokunuşla aktarmak için kısa bağlantı ve zaman gerekir.
  // Baskı özellikle ilk kontrolü zayıf oyuncuyu zorlar.
  const combination =
    pace * 0.56 +
    short * 0.35 +
    skill * 0.24 +
    (r.returnPass ? 0.29 : 0) +
    (prefersPass ? 0.17 : free ? -0.18 : 0) +
    (rush ? 0.14 : hold ? -0.45 : 0) +
    (combine ? 0.18 : build === "long" ? -0.25 : 0) -
    0.32 * pressure * (1 - skill) -
    Math.max(0, r.distance - 18) / 24;
  return {
    link:
      combination > 0.54 &&
      r.technique >= 7 &&
      r.space > 0.85 &&
      r.distance >= 4 &&
      r.distance <= 31,
    // Ortalama yerden pas hızı m/s, kontrol mesafesi metre.
    speed:
      BALL_SPEED.pass * (1 + 0.108 * pace - 0.045 * short + (direct ? 0.055 : hold ? -0.05 : 0)),
    touch: clamp(
      1.5 +
        0.26 * pace -
        0.32 * short -
        (hold ? 0.33 : 0) +
        (direct ? 0.34 : combine ? -0.22 : 0) +
        (free ? 0.2 : 0) -
        0.64 * pressure -
        0.18 * skill,
      0.38,
      2.24,
    ),
  };
}

// Sıradaki pas aynı oyuncunun; arada taşıma, düdük veya top kaybı yok.
export function nextGroundPass(k: Keyframe, next?: Keyframe) {
  return (
    !!next &&
    next.side === k.side &&
    next.phase === "open" &&
    next.speed === BALL_SPEED.pass &&
    !next.place &&
    !next.stray &&
    !next.block &&
    !next.via &&
    next.holder > 0 &&
    next.holder !== k.holder &&
    next.kickAt !== undefined &&
    Math.abs(next.kickAt - k.t) < 0.01
  );
}
