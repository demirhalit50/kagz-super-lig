// Kendi kalesi x=0. Sadece görev verilmemiş oyuncular, pas alıcısı ve
// müdahale animasyonları hareket katmanında daha önce ayrılır.
const cap = (x: number, l: number, h: number) => Math.max(l, Math.min(h, x));
export function coverInstead(press: number, x: number, y: number, distance2: number) {
  // Çizgide çift sıkıştırma mümkün, merkezde ikinci oyuncu kapatır.
  return press < 4 || x < 0.26 || distance2 > 100 || (Math.abs(y - 0.5) < 0.27 && x < 0.58);
}
export function supportPoint(
  x: number,
  y: number,
  bx: number,
  by: number,
  slotX: number,
  slotY: number,
  short: boolean,
) {
  const wide = Math.abs(by - 0.5) > 0.22;
  const same = (slotY - 0.5) * (by - 0.5) > 0;
  if (wide && bx > 0.61) {
    // Kanatta üç farklı derinlik: geriye çıkarma, ön direk, arka direk.
    if (slotX >= 0.64) {
      x += cap((same ? 0.865 : 0.9) - x, -0.05, 0.09);
      y += cap(0.5 + (same ? 0.105 : -0.09) * Math.sign(by - 0.5) - y, -0.12, 0.12);
    } else if (same && slotX > 0.33 && slotX < 0.61) {
      x += cap(bx - 0.105 - x, -0.065, 0.075);
      y += cap(0.5 + (by - 0.5) * 0.4 - y, -0.1, 0.1);
    }
  } else if (short && slotX > 0.32 && slotX < 0.65 && bx > 0.38) {
    // Tek çizgi yerine biri çapraz ön, diğeri geride iki destek.
    const sign = slotY < 0.5 ? -1 : 1;
    x += cap(bx + (sign < 0 ? 0.055 : -0.085) - x, -0.064, 0.064);
    y += cap(by + sign * 0.16 - y, -0.105, 0.105);
  }
  return [cap(x, 0.02, 0.965), cap(y, 0.04, 0.96)] as const;
}
export function guardRunner(
  x: number,
  y: number,
  bx: number,
  by: number,
  slotY: number,
  runnerX: number,
  runnerY: number,
) {
  const far = (slotY - 0.5) * (by - 0.5) < 0;
  if (bx < 0.32 && Math.abs(by - 0.5) > 0.21 && far) {
    // Ters bek, kanat topu sırasında arka direği terk etmez.
    x = Math.min(x, Math.max(0.066, bx - 0.04));
    y += cap(0.5 - Math.sign(by - 0.5) * 0.105 - y, -0.155, 0.155);
  }
  if (Number.isFinite(runnerX)) {
    const goalY = runnerY + (0.5 - runnerY) * 0.13;
    x += cap(runnerX - 0.023 - x, -0.07, 0.025);
    y += cap(goalY - y, -0.095, 0.095);
  }
  return [cap(x, 0.033, 0.57), cap(y, 0.05, 0.95)] as const;
}
