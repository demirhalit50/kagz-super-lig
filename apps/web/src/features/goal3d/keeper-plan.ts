import type { ClipAction } from "./clip";

// Kaleciye gelen topun görsel yüksekliği kayıtta yoksa, aynı vuruşu her
// kamera ve geri sarmada aynı biçimde göster. Maç motorundan sayı çekilmez.
export interface KeeperPlan {
  style: "wrap" | "smother" | "split" | "reflex" | "palm" | "tip" | "collapse" | "recover";
  // Yanal uzaklığın adımla değil, yatışla veya uzanan bacakla karşılanan kısmı.
  reachShare: number;
  side: number;
  span: number;
}

export function planIntervention(
  a: ClipAction,
  distance: number,
  seconds: number,
  seed: number,
  penalty: boolean,
) {
  const reach = a.reach;
  if (!reach || !a.saveOrigin || !a.toward || a.kind === "concede" || seconds <= 0) return;
  const dir = a.side === "home" ? -1 : 1;
  const delta = dir * (a.toward.z - a.saveOrigin.z);
  const side = Math.abs(delta) > 0.015 ? Math.sign(delta) : seed < 0.5 ? -1 : 1;
  const width = Math.abs(delta);
  const speed = distance / seconds;
  const step = a.sideStep?.offset ?? 0;
  const close = !!a.closeDown && distance < 8.5;
  let style: KeeperPlan["style"];
  let height = reach.height;
  let reachShare = 0;
  if (a.followUp) {
    style = "recover";
    height = Math.min(0.82, height);
  } else if (a.parry) {
    // Kaleciden dönen topun sonraki olayı korunur. Geniş açıda avuç
    // içiyle itme, tam uzanma sınırında parmak ucuyla yön verme.
    if (width > 1.12) {
      style =
        a.spill === undefined &&
        (width >= 2.12 || (a.fingertip && (seed > 0.65 || Math.abs(a.saveOrigin.z) < 0.15)))
          ? "tip"
          : "palm";
      height = style === "tip" ? 1.38 + 0.58 * seed : 0.26 + 1.41 * seed;
    } else {
      style = close && width > 0.52 ? "split" : "reflex";
      height = style === "split" ? 0.09 : 0.68 + 0.75 * seed;
    }
  } else if (!penalty && reach.height < 0.38 && width < 1.05) {
    // Yakın yer topuna yukarı refleks sıçraması yapma.
    style = close && width > 0.54 && speed > 13 ? "split" : "smother";
    height = Math.max(0.055, reach.height);
    reachShare = style === "split" ? Math.min(width, 0.85) : 0;
  } else if (
    (close && distance < 5.7 && seed > 0.48 && width < 0.95) ||
    (penalty && width >= 0.6 && seed > 0.5)
  ) {
    style = "split";
    height = 0.065 + 0.07 * seed;
    reachShare = 1.08;
  } else if (width > 1.02 && (a.kind === "dive" || speed > 19 || penalty)) {
    style = "collapse";
    reachShare = 1;
    height = 0.07 + 0.58 * seed;
  } else if (close || seconds < 0.48 || (speed > 20 && seed > 0.28)) {
    style = "reflex";
    height = 0.69 + seed * 1.22;
    reachShare = Math.min(0.52, width * 0.8);
  } else if (seed < 0.36) {
    style = "smother";
    height = 0.045 + 0.28 * seed;
  } else {
    style = "wrap";
    height = 0.54 + seed * 1.24;
  }
  const share = step ? Math.min(1, reachShare / Math.abs(step)) : 0;
  const span = Math.abs(delta - dir * step * (1 - share));
  return { plan: { style, side, span, reachShare: share }, height };
}

// Dar açıdan atılan golde açık kalan koridoru kullan. Şut zaten
// kaleciden uzaktaysa iç direğe giden tek bir çizgiyi tekrarlama.
export function openFinish(
  goal: number,
  x: number,
  z: number,
  tx: number,
  kx: number,
  kz: number,
  seed: number,
) {
  if (seed >= 0.55 || Math.abs(tx - x) < 2 || Math.abs(goal) < 2.8) return goal;
  const u = Math.max(0, Math.min(1, (kx - x) / (tx - x)));
  const lane = Math.sign(goal) * (1.86 + seed * 1.75);
  const separation = z + (lane - z) * u - kz;
  return Math.abs(separation) > 2.02 &&
    Math.sign(separation) === Math.sign(z + (goal - z) * u - kz) &&
    Math.hypot(tx - x, lane - z) <= Math.hypot(tx - x, goal - z) * 1.03
    ? lane
    : goal;
}
