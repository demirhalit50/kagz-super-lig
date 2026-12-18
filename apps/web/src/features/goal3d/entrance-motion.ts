import type { Side } from "@kagz/shared";

export const EXIT_SECONDS = 7;
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));

/** Metre cinsinden. İki sıra tünel ağzını geçince ayrılır, en öndekiler çizgide hafif hızlanır. */
export function entranceStep(side: Side, rank: number, seconds: number) {
  const sign = side === "home" ? -1 : 1;
  const seed = (rank + 1) * 4.78 + sign * 1.7;
  const pace = 1.5 + 0.027 * Math.cos(seed);
  const forward = seconds * pace - 1.15 - rank * 1.38 + 0.09 * Math.sin(seed);
  const z = forward + 0.075 * Math.max(0, forward - 3) ** 2;
  const split = Math.max(0, z - 0.3);
  const x = sign * (0.9 + 0.028 * split ** 2) + 0.06 * Math.sin(seed + seconds * 1.3);
  const yaw = Math.atan(sign * 0.056 * split);
  // GLB'de basan ayağın bir çevrimdeki hızı yürüyüşte ~1,38 m, koşuda ~5,2 m.
  // Koşuya geçerken adımı uzat, iki klibin sol ayak temasını aynı fazda tut.
  const accel = Math.max(0, forward - 3);
  const stride = 1.38 + 0.025 * Math.cos(seed);
  const length = ((1 + 0.15 * accel) * Math.hypot(1, 0.056 * split)) / (1 / stride + 0.026 * accel);
  const glance = ease(z - 0.3) * (1 - ease(z - 2.5));
  return {
    x,
    z,
    yaw,
    glance: sign * glance * (0.27 + 0.13 * Math.sin(seed)),
    cycle: (forward / stride + 0.013 * accel ** 2 + seed + 50) % 1,
    jog: clamp((length - stride) / (5.2 - stride)),
  };
}
