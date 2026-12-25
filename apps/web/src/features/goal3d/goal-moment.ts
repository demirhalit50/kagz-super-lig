import type { MatchEvent } from "@kagz/shared";
import * as THREE from "three";

/**
 * Şut anında yayın kamerası kaleye yaklaşır (Burak, 2026-12-25): açık oyunda sahanın genişi görünür,
 * şut çıkınca top, kaleci ve kale kadrajı doldurur; golde topun fileye girişi yakından izlenir.
 * Kesme yok, kamera yerinden kaymadan merceği daraltır. Yalnızca maç saatinden bulunur.
 */
const HOLD: Partial<Record<MatchEvent["type"], number>> = {
  // Golden 3 sn sonra yönetmen sevince keser (director.ts).
  goal: 3.2,
  save: 1.3,
  miss: 1,
};
/** Kamera toplanıp geri açılırken geçen süre (maç sn). */
const IN = 0.75;
const OUT = 1.8;

/** 0 geniş kadraj, 1 kaleye kilitli. Bloklanan ya da sonucu olmayan şutta 0. */
export function goalMoment(events: readonly MatchEvent[], t: number): number {
  let weight = 0;
  events.forEach((e, i) => {
    if (e.type !== "shot" || e.t > t || t - e.t > 12) return;
    const result = events.slice(i + 1, i + 4).find((r) => HOLD[r.type] !== undefined);
    if (!result || result.t - e.t > 5) return;
    const until = result.t + HOLD[result.type]!;
    weight = Math.max(
      weight,
      THREE.MathUtils.smoothstep(t, e.t, e.t + IN) *
        (1 - THREE.MathUtils.smoothstep(t, until, until + OUT)),
    );
  });
  return weight;
}

const GOAL_LINE = 52.5;
const POST = 3.72;
const NARROWEST = 9;

/** Verilen yerden bakınca topu ve kaleyi pay bırakarak sığdıran bakış noktası ve dikey açı. */
export function frameGoal(
  eye: THREE.Vector3,
  ball: THREE.Vector3,
  aspect: number,
  widest: number,
  keeper?: THREE.Vector3,
) {
  const x = GOAL_LINE * Math.sign(ball.x || 1);
  let [left, right, low, high] = [Infinity, -Infinity, Infinity, -Infinity];
  const base = Math.atan2(x - eye.x, eye.z);
  const see = (px: number, py: number, pz: number) => {
    const yaw = Math.atan2(px - eye.x, eye.z - pz) - base;
    const pitch = Math.atan2(py - eye.y, Math.hypot(px - eye.x, pz - eye.z));
    left = Math.min(left, yaw);
    right = Math.max(right, yaw);
    low = Math.min(low, pitch);
    high = Math.max(high, pitch);
  };
  for (const z of [-POST, POST]) for (const y of [0, 2.5]) see(x, y, z);
  see(x + 2.4 * Math.sign(x), 1.2, 0);
  see(ball.x, ball.y, ball.z);
  // Kaleci de kadrajda: kurtarışı da çaresizliği de görünür. Çok açılmışsa beklenmez.
  if (keeper && Math.hypot(keeper.x - x, keeper.z) < 9) see(keeper.x, 1, keeper.z);
  const yaw = base + (left + right) / 2;
  const pitch = (low + high) / 2;
  const reach = Math.hypot(x - eye.x, eye.z);
  // Yükseklik payı geniş: sıçrayan kaleci ve yakın direğin dibi kesilmesin.
  const half = Math.max(((high - low) / 2) * 1.55, ((right - left) / 2 / aspect) * 1.4);
  return {
    look: new THREE.Vector3(
      eye.x + Math.sin(yaw) * reach,
      eye.y + Math.tan(pitch) * reach,
      eye.z - Math.cos(yaw) * reach,
    ),
    fov: THREE.MathUtils.clamp(
      THREE.MathUtils.radToDeg(half * 2),
      NARROWEST,
      Math.max(NARROWEST, widest),
    ),
  };
}
