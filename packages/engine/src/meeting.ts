// Metre ve saniye. Top çıkarken alıcının mevcut hızıyla yön değiştirmesi,
// frenlemesi ve hedefe yaklaşırken yavaşlaması da zaman alır.
export function meetingPoint(
  x: number,
  y: number,
  vx: number,
  vy: number,
  speed: number,
  accel: number,
  aimX: number,
  aimY: number,
  seconds: number,
  dt: number,
  arrive: number,
): [number, number] {
  for (let remaining = seconds; remaining > 1e-6; remaining -= dt) {
    const h = Math.min(dt, remaining);
    const dx = aimX - x,
      dy = aimY - y;
    const drive = Math.min(1 / arrive, speed / Math.max(0.001, Math.sqrt(dx * dx + dy * dy)));
    const ax = dx * drive - vx,
      ay = dy * drive - vy;
    const push = Math.min(1, (accel * h) / Math.max(0.001, Math.sqrt(ax * ax + ay * ay)));
    vx += ax * push;
    vy += ay * push;
    x += vx * h;
    y += vy * h;
  }
  return [x, y];
}
