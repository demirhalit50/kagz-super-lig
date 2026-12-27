// Uzaklık metre, hücum yönü daima rakip kaleye. Merkezde savunma
// yaklaştıkça son dokunuşu kısalt, çizgiye inen kanadı kısıtlama.
export function approachDepth(depth: number, width: number, room: number, carry: boolean) {
  const central = Math.max(0, Math.min(1, (18 - Math.abs(width)) / 8));
  const pressure = Math.max(0, Math.min(1, (7 - room) / 6));
  const prepare = (carry ? 11.8 : 10.3) + pressure * 2.4 - Math.min(1.3, Math.abs(width) * 0.09);
  return depth + central * Math.max(0, prepare - depth);
}

export function finishWindow(distance: number, clear: boolean, touch: number, shoot: number) {
  if (distance < 15) return { shot: clear ? 3.1 : 1.95, carry: 0.04 };
  if (distance < 22) return { shot: clear ? 1.65 + shoot : 1.22, carry: clear ? 0.25 : 0.13 };
  if (distance <= 26) return { shot: clear ? 1.24 + shoot : 0.85, carry: 0.32 + touch * 0.2 };
  return { shot: 1, carry: 0.8 };
}

// Yakın direk, çapraz ve ayak içi plase. Aynı giriş aynı yönü üretir.
export function finishSide(lateral: number, distance: number, time: number) {
  const turn = Math.abs(Math.sin(time * 12.9898 + lateral * 3.71) * 43758.5453) % 1;
  const direction = lateral < 0 ? -1 : 1;
  const far = turn < (Math.abs(lateral) > 4 ? 0.63 : 0.5);
  const reach =
    turn > 0.95
      ? 0.7
      : Math.min(
          3.27,
          2.12 + Math.min(0.4, distance / 60) + 0.76 * Math.abs(Math.sin(time * 1.74)),
        );
  return (far ? -direction : direction) * reach;
}

// Kendi kalesine geri oynarken kaleci topu çizgide beklemez.
// Rakipten gelen topu alan kalecinin kurtarış konumunu değiştirme.
export function receptionX(
  x: number,
  length: number,
  depth: number,
  target: number,
  holder: number,
) {
  const home = target < 11;
  const backPass = holder >= 0 && holder < 11 === home;
  const outlet = target % 11 !== 0 ? 10 : backPass ? 8.5 : 0;
  return home
    ? Math.max(outlet, Math.min(x, length - depth))
    : Math.max(depth, Math.min(x, length - outlet));
}

// Önünde açık bir omuz varsa alıcı düz koşmak yerine o tarafa kırabilir.
export function diagonalTarget(
  y: number,
  aim: number,
  advance: number,
  span: number,
  speed: number,
) {
  if (advance < 5 || Math.abs(y - aim) > 3 || span * speed < Math.hypot(advance, 5)) return null;
  const across = Math.abs(y - 34) > 4 ? Math.sign(34 - y) : Math.sign(aim - y) || 1;
  return y + across * 4.9;
}
