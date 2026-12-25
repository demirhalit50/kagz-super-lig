/**
 * Oyuncunun ekrandaki hız sınırı (m/maç sn). Kayıt yarım saniyede bir örneklenir; vuruşa yetişme,
 * mücadele ve pas düzeltmeleri üst üste binince oyuncu birkaç karede 15 m/sn'yi geçip "kayıyordu".
 * Sınırı aşan adım kısalır, açılan fark sonraki karelerde kapanır.
 */
const SPRINT = 9;
/** Topun dibinde ayak topa yetişsin: temas anındaki fark görünür olurdu. */
const LUNGE = 13;
const NEAR_BALL = 1.5;
/** Bundan büyük fark düzeltme değil yer değiştirmedir (yeniden diziliş): olduğu gibi geçilir. */
const CUT = 5;

export function stride(
  from: { x: number; z: number },
  x: number,
  z: number,
  dt: number,
  ball: { x: number; z: number },
): [number, number] {
  const gap = Math.hypot(x - from.x, z - from.z);
  const near = Math.hypot(x - ball.x, z - ball.z) < NEAR_BALL;
  const reach = (near ? LUNGE : SPRINT) * dt;
  if (gap <= reach || gap > CUT || dt <= 0) return [x, z];
  return [from.x + ((x - from.x) * reach) / gap, from.z + ((z - from.z) * reach) / gap];
}
