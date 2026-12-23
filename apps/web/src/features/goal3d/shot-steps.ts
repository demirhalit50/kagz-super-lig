import { followArc } from "./shot-kinds";
import type { StrikePlan } from "./technique";

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
function ease(a: number, b: number, t: number) {
  const u = clamp((t - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
}
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

// Yerel eksenler top merkezinden ileri ve vuruş ayağına doğru.
// Devre arasında saha döndüğünde basışlar da aynı doğrultuda döner.
export function approachPlan(depth: number, side: number, runUp: boolean, plan: StrikePlan) {
  const pace = runUp ? 0.82 : clamp((depth - 0.75) / 2.4, 0, 1);
  const speed = 1.38 + pace * 0.59 + plan.follow * 0.24;
  // Süratte topu geçmemek için ilk adımı geliş mesafesine yay.
  const stride = runUp ? 0.89 : clamp((depth - 0.123 - 0.18 * speed) / 2, 0.235, 1.6);
  const slope = runUp
    ? -Math.tan(plan.angle)
    : clamp(
        // Kayıttaki geliş yönünü türün açısına doğru biraz çek.
        side / Math.max(0.95, stride * 2) - 0.3 * Math.tan(plan.angle),
        -0.615,
        0.615,
      );
  return { speed, stride, slope, pace };
}
export type ApproachPlan = ReturnType<typeof approachPlan>;

// İki hız arasında kesintisiz geçiş. Son adımı yavaşlatarak bitirmek,
// destek ayağı sabitken kalçayı da durdurur.
function advance(t: number, from: number, to: number, startSpeed: number, endSpeed: number) {
  const u = clamp(t / to, 0, 1);
  return (
    from * (1 - u) ** 2 * (1 + 2 * u) + to * u * (1 - u) * (startSpeed * (1 - u) - endSpeed * u)
  );
}

export function shotSteps(path: ApproachPlan, plan: StrikePlan, t: number, runUp: boolean) {
  const { speed, stride, slope, pace } = path;
  const plant = -0.18;
  const base = -plan.plantWidth;
  const toe = -plan.plantBack;
  const impact = -0.123;
  const drive = -plant * speed;
  const before = t - plant;
  const rate = stride / 0.28;
  // İlk iki adımın temposunu son uzun adımda vuruş hızına bağla.
  const lead =
    before < -0.28
      ? -stride + rate * (before + 0.28)
      : advance(before + 0.28, -stride, 0.28, rate, speed);
  const { height: rise, hold } = followArc(plan);
  const landing = 0.268 + 0.03 * plan.follow + 0.9 * hold;
  const brake = ease(0.04, landing + 0.17, t);
  const forward = t < plant ? impact - drive + lead : impact + speed * t * (1 - 0.36 * brake);
  const load = ease(-0.37, -0.108, t) * (1 - ease(-0.09, 0.04, t));
  const sway = ease(0.012, 0.175, t) * (1 - ease(0.18, landing + 0.1, t));
  const across =
    base +
    0.123 -
    0.085 * load -
    // Gövde toptan uzağa yaslanır, vuran bacağa yer açar.
    plan.away * ease(-0.33, -0.07, t) * (1 - ease(0.1, landing + 0.14, t)) -
    0.114 * sway +
    0.071 * brake -
    slope * Math.min(0, lead) +
    0.041 *
      Math.sin(((t + 0.59) * Math.PI) / 0.28) *
      ease(-1.24, -0.88, t) *
      (1 - ease(-0.46, plant, t));
  const weight =
    (runUp ? ease(-2.45, -1.57, t) : ease(-1.38, -0.79, t)) * (1 - ease(0.56, 1.34, t));
  const pose = ease(-0.97, -0.74, t) * (1 - ease(landing + 0.09, 0.72, t));
  const angle = -Math.atan(slope) * (1 - ease(-0.5, plant, t));
  // Duran topun gerisinde beklerken depar atma.
  const wait = runUp ? Math.max(0, -1.24 - t) * rate : 0;
  const sprint = ease(0.88, 1.58, stride);

  // Topuk kalkarken ön çivilerin etrafında dön, sonra adımı taşı.
  // Bilek yüksekliği tabandaki en alçak çiviyi de hesaba katar.
  const ankle = (u: number, z: number, lift = 0, pitch = 0, yaw = 0) => {
    const pivot = 0.198 * (1 - Math.cos(pitch)) + 0.098 * Math.sin(pitch);
    return {
      u: u + Math.sin(yaw) * pivot,
      z: z + Math.cos(yaw) * pivot,
      y: 0.105 + lift + 0.207 * Math.sin(pitch) - 0.088 * (1 - Math.cos(pitch)),
      pitch,
      yaw,
    };
  };
  // İlk basış destek ayağı, ikinci vuran ayak. Son basışı topa göre sabitle.
  const first = impact - drive - 2 * stride + 0.1 + 0.16 * pace;
  const second = impact - drive - stride + 0.07 + 0.16 * pace;
  const swing = ease(-0.562 - 0.074 * sprint, plant, t);
  const push = ease(0.073, 0.205, t);
  const recover = ease(0.185, landing + 0.26, t);
  const catchZ = impact + speed * landing * 0.76 + 0.14;
  const support = ankle(
    mix(base + 2 * stride * slope, base, swing) - 0.085 * recover,
    mix(first, toe - 0.14, swing) + (catchZ + 0.52) * recover,
    (0.085 + pace * 0.15) * Math.sin(Math.PI * swing) + 0.13 * Math.sin(Math.PI * recover),
    0.47 * ease(-0.62 - 0.075 * sprint, -0.49 - 0.075 * sprint, t) * (1 - ease(-0.49, -0.26, t)) +
      0.92 * push * (1 - recover),
    mix(-Math.atan(slope), -0.067 - plan.toe, swing),
  );
  const gathering = ease(-0.803 - 0.035 * sprint, -0.46, t);
  const trail = (1 - gathering) * stride * (2 - 0.28 * sprint);
  const set = ankle(
    0.035 + (stride + trail) * slope,
    second - trail,
    (0.1 + 0.12 * pace) * Math.sin(Math.PI * gathering),
    (0.55 + 0.45 * sprint) * (1 - gathering) +
      0.86 * ease(-0.366 - 0.045 * sprint, -0.262 - 0.045 * sprint, t),
    -Math.atan(slope) + 0.095,
  );
  // Vuruşun devamında öne savrulan ayağa in, ağırlığı yeniden iki bacağa yay.
  const down = ease(0.117 + hold, landing, t);
  const catchFoot = ankle(
    mix(-0.158, -0.079, down),
    mix(0.595 * plan.follow + 0.168, catchZ, down),
    (0.12 + rise) * (1 - down),
    0.27 * (1 - down) + 0.52 * ease(landing + 0.09, landing + 0.24, t),
    -0.145,
  );
  return {
    forward: forward + wait,
    across: across - slope * wait,
    angle,
    weight,
    pose,
    sway,
    support,
    hit: t < 0 ? set : catchFoot,
    hitWeight: t < 0 ? 1 - ease(-0.331, -0.205, t) : ease(0.067 + hold, 0.15 + hold, t),
    dip:
      0.032 * (Math.cos(((t + 0.68) * Math.PI) / 0.14) + 1) * 0.5 * (1 - ease(-0.37, plant, t)) +
      0.069 * load +
      0.071 *
        ease(landing - 0.072, landing + 0.032, t) *
        (1 - ease(landing + 0.035, landing + 0.19, t)),
    landing,
  };
}
export type ShotSteps = ReturnType<typeof shotSteps>;
