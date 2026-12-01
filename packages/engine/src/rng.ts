/**
 * Seed'li, deterministik rastgele sayı üretici.
 *
 * - `cyrb128`: string seed → 128 bit durum
 * - `xoshiro128**`: hızlı, kaliteli 32 bit üretici
 *
 * Motordaki TÜM rastgelelik buradan gelir. `Math.random()` yasaktır (ESLint).
 * Yalnızca tamsayı aritmetiği ve bölme kullanılır; platformlar arası aynı diziyi üretir.
 */

/** String'i 4 adet 32 bitlik tamsayıya özetler (cyrb128). */
export function cyrb128(str: string): [number, number, number, number] {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

export class Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  constructor(seed: string) {
    [this.a, this.b, this.c, this.d] = cyrb128(seed);
    // Tamamı sıfır durum xoshiro için geçersizdir.
    if ((this.a | this.b | this.c | this.d) === 0) this.a = 1;
  }

  /** xoshiro128**: 32 bitlik işaretsiz tamsayı. */
  nextUint32(): number {
    const result = Math.imul(rotl(Math.imul(this.b, 5), 7), 9) >>> 0;
    const t = this.b << 9;
    this.c ^= this.a;
    this.d ^= this.b;
    this.b ^= this.c;
    this.a ^= this.d;
    this.c ^= t;
    this.d = rotl(this.d, 11);
    return result;
  }

  /** [0, 1) aralığında sayı. */
  next(): number {
    return this.nextUint32() / 4294967296;
  }

  /** [min, max] aralığında tamsayı (iki uç dahil). */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  /** [min, max) aralığında ondalıklı sayı. */
  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  /** p olasılıkla true. */
  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error("Boş listeden seçim yapılamaz");
    return items[Math.floor(this.next() * items.length)]!;
  }

  /** Ağırlıklı seçim. Ağırlıklar negatif olamaz; toplam 0 ise ilk eleman döner. */
  weighted<T>(items: readonly T[], weights: readonly number[]): T {
    let total = 0;
    for (const w of weights) total += Math.max(0, w);
    if (total <= 0) return items[0]!;
    let r = this.next() * total;
    for (let i = 0; i < items.length; i++) {
      r -= Math.max(0, weights[i] ?? 0);
      if (r < 0) return items[i]!;
    }
    return items[items.length - 1]!;
  }

  /**
   * Yaklaşık normal dağılım (12 tekdüze sayının toplamı, Irwin–Hall).
   * Trigonometri/log kullanmadığı için platformlar arası birebir aynıdır.
   */
  normal(mean = 0, sd = 1): number {
    let s = 0;
    for (let i = 0; i < 12; i++) s += this.next();
    return mean + (s - 6) * sd;
  }

  /** Bu üreticinin akışını bozmadan, etikete bağlı bağımsız bir alt üretici. */
  fork(label: string): Rng {
    return new Rng(`${this.nextUint32()}:${label}`);
  }
}

function rotl(x: number, k: number): number {
  return (x << k) | (x >>> (32 - k));
}

/**
 * Durumsuz, deterministik 32 bit karma (görsel gürültü için).
 * Aynı girdiler her zaman aynı sonucu verir.
 */
export function hash32(...values: number[]): number {
  let h = 0x811c9dc5;
  for (const v of values) h = mix32(h, v);
  return h >>> 0;
}

function mix32(h: number, v: number): number {
  h = Math.imul(h ^ (v | 0), 0x01000193);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  return h ^ (h >>> 12);
}

/** `hashUnit(a, b, c, d)` ile aynı sonuç; dizi oluşturmadan (sık çağrılan görsel gürültü için). */
export function hashUnit4(a: number, b: number, c: number, d: number): number {
  const h = mix32(mix32(mix32(mix32(0x811c9dc5, a), b), c), d) >>> 0;
  return (h / 4294967295) * 2 - 1;
}

/** hash32 sonucunu [-1, 1] aralığına çevirir. */
export function hashUnit(...values: number[]): number {
  return (hash32(...values) / 4294967295) * 2 - 1;
}
