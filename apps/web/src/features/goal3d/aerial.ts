import { PITCH_LENGTH, PITCH_WIDTH, type PositionFrame, type Side } from "@kagz/shared";
import type { ClipAction } from "./clip";
import { drivePath } from "./strike";

export interface Delivery {
  shot: number;
  end: number;
  height: number;
  block: boolean;
  miss: boolean;
  cross: boolean;
  markers: { slot: number; position: string }[];
}

type Point = { x: number; z: number };
export type AirKind = "header" | "volley" | "scissor";
interface Run extends Point {
  slot: number;
  yaw: number;
  start: number;
  from: Point;
  exit: Point;
  recover: number;
  jump: number;
  approach?: Point;
  returnLane?: Point;
}
export interface AirPlay {
  x: number;
  z: number;
  height: number;
  kind: AirKind;
  release: number;
  foot: number;
  striker: Run;
  marker?: Run;
}

const point = (p: readonly number[], i = 0): Point => ({
  x: (p[2 * i]! - PITCH_LENGTH / 2) / 10,
  z: (p[2 * i + 1]! - PITCH_WIDTH / 2) / 10,
});
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const smooth = (a: number, b: number, t: number) => {
  const v = clamp((t - a) / (b - a));
  return v * v * (3 - 2 * v);
};
type Sample = (t: number) => PositionFrame;

// Duran top ve şutun olay saatleri aynı olabilir. Orta inerken alıcıya
// ulaştığı örneği bul. Kalecinin veya blokun temasını geçme.
export function reception(
  a: ClipAction,
  delivery: Delivery,
  frames: PositionFrame[],
  interval: number,
  limit: number,
) {
  let best = Infinity,
    hit: PositionFrame | undefined;
  const { shot } = delivery;
  for (let i = Math.max(0, Math.ceil((shot - 0.85) / interval)); i < frames.length; i++) {
    const f = frames[i]!;
    if (f.t > Math.min(shot + 1.35, limit - 0.09)) break;
    const gap = dist(point(f.ball), point(f[a.side], a.slot));
    if (!Number.isFinite(gap) || gap > 3.7) continue;
    const cost = gap + 0.7 * Math.abs(f.t - shot) + Math.max(0, (f.ballHeight ?? 0) / 10 - 1.8);
    if (cost < best) {
      hit = f;
      best = cost;
    }
  }
  // Yükseklik kanıtı yoksa eski maçın vuruş zamanına dokunma.
  if (!hit) return;
  for (let j = 1; j * interval <= 2.2; j++) {
    const prev = frames[Math.round(hit.t / interval) - j];
    if (!prev) break;
    if (prev.ballHeight) return hit.t;
    if (j > 1) break;
  }
}

function run(
  at: Sample,
  side: Side,
  slot: number,
  to: Point,
  yaw: number,
  jump: number,
  release: number,
  lead: number,
  fall = false,
): Run {
  // Uzak markajda daha erken çık. Henüz yetişemeyen savunmacıyı
  // hücumcunun üstüne ışınlamak yerine kalan mesafeden şutu kapat.
  let start = Math.max(0, release - lead);
  let from = point(at(start)[side], slot);
  while (start > 0 && release - start < 2.9 && dist(from, to) > 6.4 * (release - start)) {
    start = Math.max(0, start - 0.24);
    from = point(at(start)[side], slot);
  }
  const d = dist(from, to);
  const ratio = Math.min(1, (6.5 * (release - start)) / Math.max(d, 0.01));
  const x = from.x + (to.x - from.x) * ratio,
    z = from.z + (to.z - from.z) * ratio;
  // Kayıt oyuncuyu çoktan başka bir noktaya taşımış olabilir. İnişten
  // sonra yetişebileceği ilk noktada normal koşu hattına dön.
  let recover = fall ? 1.63 : 1.08;
  let exit = point(at(release + recover)[side], slot);
  while (recover < 2.45 && dist(exit, { x, z }) > 5.65 * (recover - (fall ? 0.77 : 0.25))) {
    recover += 0.24;
    exit = point(at(release + recover)[side], slot);
  }
  return { slot, start, from, exit, recover, yaw, jump: ratio < 0.99 ? 0 : jump, x, z };
}

// İki koşu kesişiyorsa savunmacı, hücumcunun gidiş yönüne dik
// küçük bir yay çizer. Temas ve kayıtla birleşme noktaları değişmez.
function lane(marker: Run, striker: Run, end: "from" | "exit") {
  const x = marker.x - striker.x,
    z = marker.z - striker.z;
  const dx = marker[end].x - striker[end].x - x,
    dz = marker[end].z - striker[end].z - z;
  const d = Math.hypot(dx, dz);
  if (d < 0.01) return;
  const u = -(x * dx + z * dz) / (d * d);
  if (!(u > 0 && u < 1)) return;
  const offset = (z * dx - x * dz) / d;
  const width = 0.82 - Math.abs(offset);
  if (width <= 0) return;
  const side = ((Math.sign(offset) || 1) * Math.min(1, width / Math.max(0.3, 4 * u * (1 - u)))) / d;
  return { x: -dz * side, z: dx * side };
}

export function planAir(
  a: ClipAction,
  delivery: Delivery,
  release: number,
  save: ClipAction["flight"],
  at: Sample,
  interval: number,
) {
  const f = at(release);
  const player = point(f[a.side], a.slot),
    ball = point(f.ball);
  let end = save?.end ?? delivery.end;
  if (!save && delivery.block) end = Math.min(end, release + interval);
  // Aut olayı, çizgi geçişini gösteren ilk konum karesinden önce gelebilir.
  // Aradaki tek çizimi (15 kare/sn yayında 200 ms) temasa ayırabilmek
  // için bu durumda uçuşu topun gerçekten dışarıda olduğu karede bitir.
  if (!save && delivery.miss && end < release + interval) {
    const x = at(release + interval).ball[0];
    if (x <= 0 || x >= PITCH_LENGTH) end = release + interval;
  }
  if (!save && end < release + 0.16) end = release + interval;
  if (end - release < 0.08 || end - release > 2.6 || at(end).t < end - 0.01) return;
  const target = point(at(end).ball);
  target.x += save?.extra ?? 0;
  target.z += save?.deflection ?? 0;
  // Seyrek karede top bazen alıcının önüne düşer. Çıkışın ve gelişin
  // ortak ucunu alıcıya yakın tut. Varış noktası kayıttan gelir.
  const d = dist(player, ball);
  const fraction = Math.min(1, 0.82 / Math.max(0.01, d));
  const x = player.x + (ball.x - player.x) * fraction,
    z = player.z + (ball.z - player.z) * fraction;
  const length = dist({ x, z }, target);
  if (!(length > 0.4) || length / (end - release) > 52) return;
  const yaw = Math.atan2(target.x - x, target.z - z);
  const sin = Math.sin(yaw),
    cos = Math.cos(yaw);
  let top = at(Math.max(0, release - interval));
  for (let i = 2; i * interval <= 2.2; i++) {
    const sample = at(Math.max(0, release - i * interval));
    if ((sample.ballHeight ?? 0) > (top.ballHeight ?? 0)) top = sample;
    if (!sample.ballHeight) break;
  }
  if (!(release > 0) || !top.ballHeight || release - top.t < 0.12) return;
  const origin = point(top.ball);
  const incoming = dist(origin, { x, z });
  const lateral = ((origin.x - x) * cos - (origin.z - z) * sin) / Math.max(0.1, incoming);
  const foot = lateral < 0 ? -1 : 1;
  const other = a.side === "home" ? "away" : "home";
  let choice:
    | { slot: number; position: string; gap: number; score: number; side: number; closing: boolean }
    | undefined;
  let space = Infinity;
  for (const p of delivery.markers) {
    const pos = point(f[other], p.slot);
    const gap = dist(pos, player);
    if (!Number.isFinite(gap)) continue;
    space = Math.min(space, gap);
    const prev = point(at(Math.max(0, release - 0.6))[other], p.slot);
    const closing = dist(prev, player) > gap + 0.65;
    const score =
      gap - (p.position === "CB" ? 1.15 : p.position === "DM" ? 0.48 : 0) - (closing ? 0.45 : 0);
    if (!choice || score < choice.score)
      choice = {
        ...p,
        gap,
        score,
        closing,
        side: Math.sign((pos.x - x) * cos - (pos.z - z) * sin) || -foot,
      };
  }
  // Teknik ve çeviklik motorun "volley" seçimine zaten dahildir.
  // Yalnızca boş, yüksek ve çapraz gelen ortada yana yatarak bitir.
  const striker = a.position === "ST";
  const scissor =
    Number.isFinite(space) &&
    delivery.cross &&
    (striker || a.position === "LW" || a.position === "RW") &&
    space > (striker ? 3.3 : 4.2) &&
    Math.abs(lateral) > 0.65 &&
    (top.ballHeight ?? 0) >= 28 &&
    incoming > 12 &&
    length < 19;
  const kind: AirKind = a.kind === "header" ? "header" : scissor ? "scissor" : "volley";
  const head = kind === "header";
  const high = kind === "scissor";
  const height = head ? 1.85 + Math.min(0.22, (top.ballHeight ?? 0) * 0.006) : high ? 1.7 : 0.89;
  const back = head ? 0.24 : high ? 0.66 : 0.87;
  const side = head ? 0 : foot * (high ? 0.51 : 0.22);
  const center = { x: x - back * sin - side * cos, z: z - back * cos + side * sin };
  const actor = run(
    at,
    a.side,
    a.slot,
    center,
    yaw,
    head ? 0.39 : high ? 0.38 : 0,
    release,
    1.12,
    high,
  );
  if (dist(actor, center) > 0.01) return;
  let marker: Run | undefined;
  if (choice) {
    const press = choice.position === "CB" || choice.closing;
    const width = (head ? (press ? 0.58 : 0.68) : high ? 1.27 : 0.99) * choice.side;
    const ahead = head ? (press ? 0.16 : 0.29) : 1.04;
    const mark = {
      x: center.x + ahead * sin + width * cos,
      z: center.z + ahead * cos - width * sin,
    };
    marker = run(
      at,
      other,
      choice.slot,
      mark,
      yaw + Math.PI + choice.side * 0.45,
      head ? (press ? 0.37 : 0.26) : 0,
      release,
      Math.min(2.55, Math.max(1.14, 0.78 + choice.gap / 5)),
    );
    marker.approach = lane(marker, actor, "from");
    marker.returnLane = lane(marker, actor, "exit");
  }
  const path = drivePath(
    release,
    end,
    x,
    z,
    target.x - x,
    target.z - z,
    delivery.height,
    head ? 0.68 : 0.91,
    0,
  );
  path.cross = { start: top.t, x: origin.x, z: origin.z, from: (top.ballHeight ?? 0) / 10, height };
  a.drive = path;
  a.air = { x, z, height, kind, release, foot, striker: actor, marker };
}

export function mirrorAir(p: AirPlay): AirPlay {
  const opposite = (p?: Point) => p && { x: -p.x, z: -p.z };
  const flip = (r: Run) => ({
    ...r,
    approach: opposite(r.approach),
    returnLane: opposite(r.returnLane),
    x: -r.x,
    z: -r.z,
    from: { x: -r.from.x, z: -r.from.z },
    exit: { x: -r.exit.x, z: -r.exit.z },
    yaw: r.yaw + Math.PI,
  });
  return { ...p, x: -p.x, z: -p.z, striker: flip(p.striker), marker: p.marker && flip(p.marker) };
}

export function airStep(
  actions: readonly ClipAction[],
  side: Side,
  slot: number,
  t: number,
  x: number,
  z: number,
) {
  for (const a of actions) {
    const play = a.air;
    if (!play) continue;
    const defending = side !== a.side;
    const run = defending ? play.marker : play.striker;
    if (!run || run.slot !== slot || t < run.start || play.release <= run.start) continue;
    const phase = t - play.release;
    const fall = play.kind === "scissor" && !defending;
    if (phase >= run.recover) continue;
    const u = clamp((t - run.start) / (play.release - run.start));
    // Frenlemenin çoğu son iki adımda, temas sırasında hızı düşük tut.
    const travel = u + 0.18 * u * (1 - u ** 4);
    const delay = fall ? 0.72 : 0.16;
    const v = clamp((phase - delay) / (run.recover - delay));
    const leave = v * v * (1.56 - 0.56 * v);
    const blend =
      smooth(run.start, run.start + 0.13, t) * (1 - smooth(run.recover - 0.24, run.recover, phase));
    const step = (axis: "x" | "z", current: number) => {
      const goal = run[axis],
        from = run.from[axis];
      const path =
        phase < 0 ? from + (goal - from) * travel : goal + (run.exit[axis] - goal) * leave;
      const curve = phase < 0 ? run.approach : run.returnLane;
      const m = phase < 0 ? travel : leave;
      return current + blend * (path - current + (curve ? curve[axis] * 4 * m * (1 - m) : 0));
    };
    return {
      cx: step("x", x),
      cz: step("z", z),
      x: play.x,
      z: play.z,
      height: play.height,
      yaw: run.yaw,
      kind: play.kind,
      defending,
      phase,
      foot: play.foot,
      jump: run.jump,
      weight:
        smooth(-0.53, -0.29, phase) * (1 - smooth(fall ? 0.79 : 0.36, fall ? 1.22 : 0.7, phase)),
    };
  }
}
export type AirStep = NonNullable<ReturnType<typeof airStep>>;
