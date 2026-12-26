/**
 * Direkten içeri giren goller ve kalecinin direğe çeldiği toplar (Burak isteği, 2026-12-26). Sonuç
 * motordan gelir ve değişmez: gol yine gol, kurtarış yine kornerdir; yalnızca topun yolu değişir.
 * Motorun direkten dönen şutlarıyla (kaçan şutların %5,5'i) birlikte bütün şutların yaklaşık %3'ü
 * direğe değer; gerçek maç ortalaması da böyledir.
 */
export const IN_OFF_SHARE = 0.03;
export const SAVED_ONTO_POST_SHARE = 0.08;

export type FramePart = "post" | "bar";

/** Olayın sırasından (`seq`) 0–1: canlı yayın, tekrar ve geri sarma aynı sonucu bulur. */
export function lot(seq: number, salt: number): number {
  let n = Math.imul(seq + 1, 0x9e3779b1) ^ Math.imul(salt + 7, 0x85ebca6b);
  n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
  n = Math.imul(n ^ (n >>> 12), 0x297a2d39);
  return ((n ^ (n >>> 15)) >>> 0) / 4294967296;
}

/** Direğin iç yüzüne ve üst direğin altına değen topun merkezi (m). */
const POST_SPOT = 3.52;
const BAR_SPOT = 2.17;

interface Goalbound {
  x: number;
  z: number;
  tx: number;
  keeperX: number;
  keeperZ: number;
}

/**
 * Golün direkten girip girmediği ve topun kale çizgisindeki yeri. Top iç yüze ancak dışa doğru
 * giderken değer; açı uygun değilse ya da kaleci o yandaysa üst direğin altına vurur.
 */
export function inOffFrame(
  seq: number,
  at: Goalbound,
  tz: number,
): { part: FramePart; z: number; height?: number } | undefined {
  if (lot(seq, 1) >= IN_OFF_SHARE) return;
  if (lot(seq, 2) < 0.7)
    for (const side of tz < 0 ? [-1, 1] : [1, -1]) {
      const slope = (side * POST_SPOT - at.z) / Math.abs(at.tx - at.x);
      const beside = at.z + (side * POST_SPOT - at.z) * ((at.keeperX - at.x) / (at.tx - at.x));
      if (side * slope < 0.02 || side * slope > 0.75 || Math.abs(beside - at.keeperZ) < 1.4)
        continue;
      return { part: "post", z: side * POST_SPOT };
    }
  return { part: "bar", z: tz, height: BAR_SPOT };
}

/** Direğe değen topun kaleye giriş hızı (m/sn): `[derine, yukarı, yana]`. */
export function glance(
  part: FramePart,
  [vd, vy, vz]: readonly [number, number, number],
  z: number,
): [number, number, number] {
  // Yan direğin içinden: top hızının çoğuyla karşı yan ağa gider.
  if (part === "post")
    return [Math.max(5, vd * 0.42), vy * 0.5, -Math.sign(z) * Math.max(7, vd * 0.45)];
  // Üst direğin altından: çizginin arkasına sertçe iner, seker, ağa gider.
  return [Math.max(4.5, vd * 0.24), -Math.max(8, vd * 0.42), vz * 0.5];
}

/** Çelinen topun direğe değdiği an ve yer: eldivenden çıkıştan sonraki saniye, dünya ölçüsü. */
export function ontoPost(seq: number, x: number, z: number, height: number) {
  if (lot(seq, 3) >= SAVED_ONTO_POST_SHARE) return;
  const [side, out] = [Math.sign(x), Math.sign(z)];
  const post = {
    x: side * 52.3,
    z: out * 3.68,
    height: Math.min(1.7, Math.max(0.25, height - 0.1)),
  };
  const gap = Math.hypot(post.x - x, post.z - z);
  if (Math.abs(z) > 3.4 || Math.abs(x) > 52.1 || gap > 5) return;
  return { ...post, after: Math.max(0.12, gap / 12) };
}

/** Direkten seken çelmenin sahaya geri açılması (m); `since`: temastan sonraki saniye. */
export function backOff(since: number) {
  const u = Math.min(1, Math.max(0, since / 1.1));
  // Temasta sert açılır, dönüşü yumuşaktır.
  return 5.6 * u * (1 - u) ** 2 * 1.9;
}
