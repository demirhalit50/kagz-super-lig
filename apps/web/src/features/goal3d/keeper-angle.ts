import { PITCH_LENGTH, PITCH_WIDTH, type PositionFrame, type Side } from "@kagz/shared";

/**
 * Kalecinin yer tutuşu (Burak, 2027-01-01: "kalecileri daha ciddi geliştir"). Kayıtta kaleci şut
 * anında açının ortasından 1–3 metre uzakta kalabiliyor, karşı karşıya kalınca çizgide bekliyordu.
 * Burada top ile iki direğin arasındaki açının ortasında durur, şutör yaklaştıkça açıyı kapatmak
 * için çıkar, dar açıda yakın direği kapatır. Kayıt, olaylar ve skor değişmez.
 * Ölçüler desimetre.
 */
const MID = PITCH_WIDTH / 2;
const POST = 36.6;
/** Topun bundan uzağında kayıttaki yeri geçerlidir. */
const NEAR = 260;
const FAR = 400;
/** Kayıttaki yerinden en çok bu kadar ayrılır. */
const MOST = 48;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const smooth = (a: number, b: number, v: number) => {
  const u = clamp((v - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};

/** Şutörle kaleci arasında savunmacı kalmadıysa 1, kalabalıksa 0. */
function open(f: PositionFrame, side: Side, x: number, y: number) {
  const gx = side === "home" ? 0 : PITCH_LENGTH;
  const length = Math.hypot(gx - x, MID - y) || 1;
  const ux = (gx - x) / length;
  const uy = (MID - y) / length;
  let free = 1;
  const team = f[side];
  for (let j = 2; j + 1 < team.length; j += 2) {
    const ahead = (team[j]! - x) * ux + (team[j + 1]! - y) * uy;
    const across = Math.abs((team[j]! - x) * uy - (team[j + 1]! - y) * ux);
    free = Math.min(free, 1 - smooth(-4, 8, ahead) * (1 - smooth(18, 36, across)));
  }
  return free;
}

/** Top `(x, y)`deyken kalecinin durması gereken yer ve bu yerin ağırlığı. */
function spot(f: PositionFrame, side: Side, x: number, y: number) {
  const right = side === "away";
  // Kendi kalesi solda olacak biçimde çevrilir.
  const bx = Math.max(25, right ? PITCH_LENGTH - x : x);
  const by = y - MID;
  const distance = Math.hypot(bx, by);
  const a = Math.hypot(bx, by + POST);
  const b = Math.hypot(bx, by - POST);
  // Açıortay, kale çizgisini direklere uzaklık oranında böler.
  const cut = -POST + (2 * POST * a) / (a + b);
  const rush = (1 - smooth(110, 200, distance)) * open(f, side, x, y);
  const depth = Math.min(
    12 + 0.085 * distance + rush * clamp(0.4 * distance, 0, 52),
    0.45 * distance,
  );
  const length = Math.hypot(bx, by - cut) || 1;
  const px = Math.max(7, (bx / length) * depth);
  const py = clamp(cut + ((by - cut) / length) * depth, -34, 34);
  return {
    x: right ? PITCH_LENGTH - px : px,
    y: MID + py,
    w: 1 - smooth(NEAR, FAR, distance),
  };
}

/** Kayıttaki bir karede kalecinin yerine eklenecek yol. */
export function keeperStep(f: PositionFrame, side: Side): readonly [number, number] {
  const [x, y] = f.ball;
  const kx = f[side][0]!;
  const ky = f[side][1]!;
  // Top kendisindeyse ya da oyun dışındaysa kayıttaki yerindedir.
  const own = smooth(22, 60, Math.hypot(x - kx, y - ky));
  const goal = side === "home" ? x : PITCH_LENGTH - x;
  const dead = smooth(0, 14, goal) * smooth(0, 10, Math.min(y, PITCH_WIDTH - y));
  // Kalesinden çıkmış kaleci (korner, uzun top) kendi işindedir.
  const home = 1 - smooth(70, 120, side === "home" ? kx : PITCH_LENGTH - kx);
  if (!own || !dead || !home) return [0, 0];
  const s = spot(f, side, x, y);
  const gap = Math.hypot(s.x - kx, s.y - ky);
  const w = s.w * own * dead * home * Math.min(1, MOST / Math.max(1, gap));
  return [w * (s.x - kx), w * (s.y - ky)];
}

const steps = new WeakMap<PositionFrame, Record<Side, readonly [number, number]>>();
function stepsOf(f: PositionFrame) {
  let found = steps.get(f);
  if (!found) steps.set(f, (found = { home: keeperStep(f, "home"), away: keeperStep(f, "away") }));
  return found;
}

/** Aynı yol `t` anında: kaleci topu izler ama onunla birlikte zıplamaz (kübik B-eğrisi). */
export function keeperShift(
  frames: PositionFrame[],
  interval: number,
  side: Side,
  t: number,
): readonly [number, number] {
  const at = t / interval;
  const i = Math.floor(at);
  const u = at - i;
  const weights = [
    (1 - u) ** 3 / 6,
    (3 * u ** 3 - 6 * u * u + 4) / 6,
    (-3 * u ** 3 + 3 * u * u + 3 * u + 1) / 6,
    u ** 3 / 6,
  ];
  let dx = 0;
  let dy = 0;
  weights.forEach((w, k) => {
    const [x, y] = stepsOf(frames[clamp(i - 1 + k, 0, frames.length - 1)]!)[side];
    dx += w * x;
    dy += w * y;
  });
  return [dx, dy];
}
