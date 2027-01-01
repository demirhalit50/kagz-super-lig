/** Topun süzülmüş hızına göre yayında bakış hedefini takip et. */
export function broadcastPan(dt: number, speed: number) {
  const t = Math.max(0, Math.min(1, (speed - 4) / 15));
  const rate = 5.3 + 3.7 * t * t * (3 - 2 * t);
  return 1 - Math.exp(-Math.max(0, dt) * rate);
}

/** Ayak yerden uzaklaşırken gölgenin kenarı yayılır, merkezi solar. */
export function contactSpread(weight: number) {
  return 1.35 - 0.35 * weight;
}
