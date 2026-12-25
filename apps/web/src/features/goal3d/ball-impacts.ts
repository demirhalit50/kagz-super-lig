import { legSpot, type Leg } from "./play-track";

/** Topun çime çarptığı ya da yerden sert vurulduğu an: yer dünya ölçüsünde (m), saat maç saniyesi. */
export interface Impact {
  t: number;
  x: number;
  z: number;
  /** Çarpmadan sonra gittiği yön (birim) ve şiddet (0–1). */
  dx: number;
  dz: number;
  force: number;
  /** Ayakla vuruş (yanal ezilme) ya da çimde sekme (dikey ezilme). */
  kick: boolean;
}

/** Çimden kalkan yaprak ve damlaların havada kaldığı en uzun süre (sn). */
export const DEBRIS_SECONDS = 0.75;
const GRAVITY = 9.81;

const cache = new WeakMap<Leg, Impact[]>();

/** Bir uçuşun çimle ve ayakla teması. Yalnız kayıttan türer: geri sarma aynı izi verir. */
export function legImpacts(leg: Leg): Impact[] {
  const known = cache.get(leg);
  if (known) return known;
  const out: Impact[] = [];
  const length = Math.hypot(leg.b.x - leg.a.x, leg.b.y - leg.a.y) / 10;
  const add = (t: number, force: number, kick: boolean) => {
    const [x, y] = legSpot(leg, t);
    const [nx, ny] = legSpot(leg, t + 0.05);
    const step = Math.max(0.001, Math.hypot(nx - x, ny - y));
    const [dx, dz] = [(nx - x) / step, (ny - y) / step];
    out.push({ t, x: (x - 525) / 10, z: (y - 340) / 10, dx, dz, force, kick });
  };
  const pace = (length * (1 + leg.drag)) / leg.travel;
  if (leg.a.who && !leg.fetch && pace > 11 && !(leg.loft && leg.loft.from > 0.2))
    add(leg.a.t, Math.min(1, pace / 26), true);
  if (leg.loft) {
    let t = leg.loft.land;
    for (const hop of [...leg.loft.hops, 0]) {
      // Sekmenin süresi, çimden kalkış hızını verir.
      if (t >= leg.b.t - 0.04) break;
      const up = hop ? (GRAVITY * hop) / 2 : 0;
      if (up > 0.7) add(t, Math.min(1, 0.2 + up / 6), false);
      t += hop;
    }
  }
  cache.set(leg, out);
  return out;
}

/** `t`den az önceki temaslar, en yenisi başta (en çok `most`). */
export function recentImpacts(legs: readonly Leg[], t: number, most = 2): Impact[] {
  // Uçuşlar saat sırasındadır: `t`den sonra başlayanlara bakma.
  let lo = 0,
    hi = legs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (legs[mid]!.a.t <= t) lo = mid + 1;
    else hi = mid;
  }
  const found: Impact[] = [];
  for (let k = lo - 1; k >= Math.max(0, lo - 3) && found.length < most; k--) {
    const list = legImpacts(legs[k]!);
    for (let i = list.length - 1; i >= 0 && found.length < most; i--)
      if (list[i]!.t <= t && t - list[i]!.t < DEBRIS_SECONDS) found.push(list[i]!);
  }
  return found;
}

/** Temasta topun ezilme payı: çok kısa, vuruşta daha belirgin. `age`: temastan geçen süre. */
export function squashAt(age: number, force: number, kick: boolean) {
  const span = kick ? 0.075 : 0.06;
  if (age < 0 || age >= span) return 0;
  const u = age / span;
  return (kick ? 0.26 : 0.2) * force * (1 - u * u * (3 - 2 * u));
}
