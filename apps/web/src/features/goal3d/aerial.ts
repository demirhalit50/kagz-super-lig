import { PITCH_LENGTH, PITCH_WIDTH, type PositionFrame, type Side } from "@kagz/shared";
import type { ClipAction } from "./clip";
import type { PlayFrame } from "./play-track";
import { missTarget } from "./placement";
import { drivePath, sendOut } from "./strike";

export interface Delivery {
  shot: number;
  // Hedefi belli bir ortadan sonra kayıtlı top noktasına koşu.
  servedAt?: number;
  recoverAtBall?: boolean;
  end: number;
  height: number;
  block: boolean;
  miss: boolean;
  preserveFlight: boolean;
  cross: boolean;
  longThrow?: boolean;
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
  /** Kayıtlı uçuş korunuyorsa yalnız savunmacı yönlendirilir. */
  striker?: Run;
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
  if (delivery.preserveFlight) return;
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
  // Hızlı orta iki yarım saniyelik örneğin arasından geçebilir.
  // Birbirini izleyen iki karede alıcıya göre en yakın noktayı dene.
  if (!hit) {
    const start = Math.max(0, Math.floor((shot - 0.85) / interval));
    for (let i = start; i + 1 < frames.length; i++) {
      const f = frames[i]!,
        g = frames[i + 1]!;
      if (f.t > Math.min(shot + 1.35, limit - 0.09)) break;
      const offset = (r: PositionFrame, j: number) =>
        (r.ball[j]! - r[a.side][2 * a.slot + j]!) / 10;
      const x = offset(f, 0),
        z = offset(f, 1);
      const dx = offset(g, 0) - x,
        dz = offset(g, 1) - z;
      const u = clamp(-(x * dx + z * dz) / Math.max(0.001, dx * dx + dz * dz));
      const t = f.t + u * interval;
      if (t < shot - 0.85 || t > Math.min(shot + 1.35, limit - 0.09)) continue;
      const gap = Math.hypot(x + u * dx, z + u * dz);
      const cost = gap + 0.7 * Math.abs(t - shot);
      if (gap < 5.6 && cost < best) {
        best = cost;
        hit = { ...f, t };
      }
    }
  }
  // Yükseklik kanıtı yoksa eski maçın vuruş zamanına dokunma.
  if (!hit) return;
  for (let j = 1; j * interval <= 2.2; j++) {
    const prev = frames[Math.round(hit.t / interval) - j];
    if (!prev) break;
    if (prev.ballHeight) return hit.t;
    if (j > 2) break;
  }
}

// Düşük örnekleme hızında top yere inmiş ve şut öncesi bekliyor
// görünebilir. Yalnız doğru alıcıya yapılan, havada olduğu kanıtlı
// ortayı birleştir. Kayıtlı vuruşun saati ve yatay noktası sabit.
export function recoverHeader(a: ClipAction, d: Delivery, at: Sample, interval: number) {
  if (a.kind !== "header" || !d.cross || d.preserveFlight || d.servedAt === undefined || d.block)
    return false;
  const t = d.shot;
  if (t - d.servedAt < 0.65 || t - d.servedAt > 3 || d.end <= t || at(d.end).t < d.end - 0.001)
    return false;
  const hit = at(t);
  const ball = point(hit.ball);
  const gap = dist(ball, point(hit[a.side], a.slot));
  if (!(gap > 0 && gap <= 10) || dist(point(at(t - interval).ball), ball) > 0.65) return false;
  for (let i = 1; i * interval <= Math.min(2.2, t - d.servedAt); i++) {
    const incoming = at(t - i * interval);
    if ((incoming.ballHeight ?? 0) >= 10 && dist(point(incoming.ball), ball) > 1) return true;
  }
  return false;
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
  // Kayıttaki depar çoktan başladıysa erken bir kareden kesmek koşuyu
  // uzatabilir. Son adımlarda yetişilen bir başlangıç varsa onu kullan.
  if (dist(from, to) > 6.5 * (release - start)) {
    for (let t = lead - 0.2; t >= 0.5; t -= 0.2) {
      if (t >= release) continue;
      const later = point(at(release - t)[side], slot);
      if (dist(later, to) > 6.4 * t) continue;
      start = release - t;
      from = later;
      break;
    }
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
  /** Kaçan şutun kayıtta kale çizgisini geçtiği an ve yer (m). */
  exit?: { t: number; x: number; z: number },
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
  if (exit && delivery.miss && !save) end = exit.t;
  if (end - release < 0.08 || end - release > 2.6 || at(end).t < end - 0.01) return;
  // Kayıt bazen isabetsiz vuruştan önce topu kısa süre sabit tutar.
  // Şut alıcının arkasında bitmesin, ilk çıkış karesini ara.
  if (delivery.miss && !save) {
    for (let i = 1; i <= 2; i++) {
      const e = at(end + i * interval);
      if (e.t > end + 1.01 || e.t - release > 2.6) break;
      if (e.ball[0] <= 0 || e.ball[0] >= PITCH_LENGTH) {
        const left = player.x < 0;
        const target = point(at(end).ball);
        if ((target.x - player.x) * (left ? -1 : 1) < 0.5) end = e.t;
        break;
      }
    }
  }
  const target = point(at(end).ball);
  target.x += save?.extra ?? 0;
  if (save?.placed) target.z = save.z + save.dz;
  target.z += save?.deflection ?? 0;
  const out =
    exit && delivery.miss && !save
      ? missTarget(
          { seq: a.variant ?? 0, release, x: player.x, z: player.z, tx: exit.x, tz: exit.z },
          delivery.height,
          a.kind === "header",
        )
      : undefined;
  if (exit && out) {
    target.x = exit.x;
    target.z = out.z;
  }
  // Seyrek karede top bazen alıcının önüne düşer. Çıkışın ve gelişin
  // ortak ucunu alıcıya yakın tut. Varış noktası kayıttan gelir.
  const d = dist(player, ball);
  const fraction = delivery.recoverAtBall ? 1 : Math.min(1, 0.82 / Math.max(0.01, d));
  const contact = player.x + (ball.x - player.x) * fraction;
  const z = player.z + (ball.z - player.z) * fraction;
  // Uzun taçta topu çizgiye kadar bekleme. Gelen yay, kafa, markaj ve
  // çıkan uçuş aynı buluşma noktasını kullanır. Koşu erişimi aşağıda sınanır.
  const dir = a.side === "home" ? 1 : -1;
  const depth = PITCH_LENGTH / 20 - dir * contact;
  const retreat =
    delivery.longThrow && !delivery.cross && Math.hypot(depth, z) < 6
      ? Math.min(1.8, 6.3 - depth)
      : 0;
  const x = contact - dir * retreat;
  const length = dist({ x, z }, target);
  if (!(length > 0.4) || length / (end - release) > 52) return;
  const yaw = Math.atan2(target.x - x, target.z - z);
  const sin = Math.sin(yaw),
    cos = Math.cos(yaw);
  let top = at(Math.max(0, release - interval));
  for (let i = 2; i * interval <= 2.2; i++) {
    const sample = at(Math.max(0, release - i * interval));
    if ((sample.ballHeight ?? 0) > (top.ballHeight ?? 0)) top = sample;
    if (!sample.ballHeight && (top.ballHeight || i >= 3)) break;
  }
  if (!(release > 0) || !top.ballHeight || release - top.t < 0.12) return;
  if (delivery.recoverAtBall && delivery.servedAt !== undefined) {
    // Gerçek örnekler arasında tepeyi geriye doğru kaydırma. İlk
    // yükselişten sonraki inişi tek bir kesintisiz yayla tamamla.
    for (let t = Math.ceil(delivery.servedAt / interval) * interval; t < release; t += interval) {
      const sample = at(t);
      if ((sample.ballHeight ?? 0) > (top.ballHeight ?? 0)) top = sample;
    }
    if (top.t < delivery.servedAt || release - top.t < 0.12) return;
  }
  const origin = point(top.ball);
  const incoming = dist(origin, { x, z });
  const lateral = ((origin.x - x) * cos - (origin.z - z) * sin) / Math.max(0.1, incoming);
  const foot = lateral < 0 ? -1 : 1;
  const other = a.side === "home" ? "away" : "home";
  const space = delivery.markers.reduce(
    (r, p) => Math.min(r, dist(point(f[other], p.slot), player)),
    Infinity,
  );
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
  // Kafa vuruşunda gelen ve çıkan yönler farklı. Alın normalini
  // hız değişimine doğru çevirerek topun kafanın içinden geçmesini önle.
  let facing = yaw;
  if (head && delivery.recoverAtBall && incoming > 0.1) {
    const ix = (x - origin.x) / incoming,
      iz = (z - origin.z) / incoming;
    facing = Math.atan2(sin - 0.84 * ix, cos - 0.84 * iz);
    center.x = x - back * Math.sin(facing);
    center.z = z - back * Math.cos(facing);
  }
  const actor = run(
    at,
    a.side,
    a.slot,
    center,
    facing,
    head ? 0.39 : high ? 0.38 : 0,
    release,
    delivery.recoverAtBall ? Math.min(1.8, release - delivery.servedAt!) : 1.12,
    high,
  );
  if (dist(actor, center) > 0.01) return;
  if (
    delivery.recoverAtBall &&
    (actor.start < delivery.servedAt! || dist(actor.exit, actor) > 5.65 * (actor.recover - 0.25))
  )
    return;
  const path = drivePath(
    release,
    end,
    x,
    z,
    target.x - x,
    target.z - z,
    out?.height ?? delivery.height,
    head ? 0.68 : 0.91,
    0,
  );
  path.cross = { start: top.t, x: origin.x, z: origin.z, from: (top.ballHeight ?? 0) / 10, height };
  const now = (top as PlayFrame).loft;
  const next = at(top.t + 0.04) as PlayFrame;
  if (now && next.loft && top.t + 0.04 < release) {
    // Falsolu orta tepeden alına kendi hızı ve kavisiyle iner. Alıcıdan
    // uzağa giden hız, topun geri dönmemesi için kısılır.
    const to = point(next.ball);
    const seconds = release - top.t;
    let vx = (to.x - origin.x) / 0.04,
      vz = (to.z - origin.z) / 0.04;
    // Alıcı kavisin dışında kaldıysa top son metrelerde keskin dönmesin.
    const ux = (x - origin.x) / Math.max(0.1, incoming),
      uz = (z - origin.z) / Math.max(0.1, incoming);
    const along = Math.max((0.6 * incoming) / seconds, vx * ux + vz * uz);
    const across = Math.max(-0.5 * along, Math.min(0.5 * along, vz * ux - vx * uz));
    vx = along * ux - across * uz;
    vz = along * uz + across * ux;
    const limit = (1.7 * incoming) / Math.max(0.1, Math.hypot(vx, vz) * seconds);
    if (limit < 1) {
      vx *= limit;
      vz *= limit;
    }
    const y = (next.loft.height - now.height) / 0.04;
    path.cross.from = now.height;
    path.cross.pace = { x: vx, y, z: vz };
  }
  if (out && (out.over || Math.abs(out.z) > 4.4)) sendOut(path, out.over);
  a.drive = path;
  a.air = { x, z, height, kind, release, foot, striker: actor };
}

// Direk veya eksik yükseklik kaydı forvetin eski klibini gerektirse de
// savunma eşleşmesini kur. Uzak stoper yerine yetişen ikinci adayı dene.
export function markAir(a: ClipAction, delivery: Delivery, release: number, at: Sample) {
  if ((!a.air && a.kind !== "header") || release <= 0) return;
  const f = at(release);
  const player = point(f[a.side], a.slot);
  const other = a.side === "home" ? "away" : "home";
  const actor = a.air?.striker;
  const center = actor ?? player;
  const { x, z } = a.air ?? player;
  const foot = a.air?.foot ?? 1;
  const head = a.kind === "header",
    high = a.air?.kind === "scissor";
  const yaw = actor?.yaw ?? Math.atan2(((x < 0 ? -1 : 1) * PITCH_LENGTH) / 20 - x, -z);
  const sin = Math.sin(yaw),
    cos = Math.cos(yaw);
  const candidates = [];
  for (const p of delivery.markers) {
    const pos = point(f[other], p.slot);
    const gap = dist(pos, center);
    if (!Number.isFinite(gap)) continue;

    const prev = point(at(Math.max(0, release - 0.6))[other], p.slot);
    const closing = dist(prev, center) > gap + 0.65;
    const score =
      gap - (p.position === "CB" ? 1.15 : p.position === "DM" ? 0.48 : 0) - (closing ? 0.45 : 0);
    candidates.push({
      ...p,
      gap,
      score,
      closing,
      side: Math.sign((pos.x - x) * cos - (pos.z - z) * sin) || -foot,
    });
  }
  let best: Run | undefined;
  let bestGap = Infinity;
  for (const choice of candidates.sort((a, b) => a.score - b.score)) {
    const press = choice.position === "CB" || choice.closing;
    const width = (head ? (press ? 0.58 : 0.68) : high ? 1.27 : 0.99) * choice.side;
    const ahead = head ? (press ? 0.16 : 0.29) : 1.04;
    const mark = {
      x: center.x + ahead * sin + width * cos,
      z: center.z + ahead * cos - width * sin,
    };
    const marker = run(
      at,
      other,
      choice.slot,
      mark,
      yaw + Math.PI + choice.side * 0.45,
      head ? (press ? 0.37 : 0.26) : 0,
      release,
      Math.min(2.55, Math.max(1.14, 0.78 + choice.gap / 5)),
    );
    const gap = dist(marker, mark);
    if (gap < bestGap) {
      best = marker;
      bestGap = gap;
    }
    if (!head || marker.jump) break;
  }
  if (!best) return;
  if (actor) {
    best.approach = lane(best, actor, "from");
    best.returnLane = lane(best, actor, "exit");
  }
  if (!a.air) a.air = { kind: "header", release, foot, x, z, height: 0 };
  a.air.marker = best;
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
  return {
    ...p,
    x: -p.x,
    z: -p.z,
    striker: p.striker && flip(p.striker),
    marker: p.marker && flip(p.marker),
  };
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
    // Uzaktan koşan alıcı, inişten sonra kayıt hattına yaklaşırken
    // tekrar hızlanmasın. Dönüş eğrisinin son hızı sıfıra iner.
    const leave = a.delivery?.recoverAtBall ? v * v * (3 - 2 * v) : v * v * (1.56 - 0.56 * v);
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
    // Mücadele ekseni her iki oyuncunun gerçek sıçrama yerinden gelir.
    const rival = defending ? play.striker : play.marker;
    let shoulder = 0;
    if (play.kind === "header" && rival && rival.jump && run.jump) {
      const dx = rival.x - run.x,
        dz = rival.z - run.z;
      const across = dx * Math.cos(run.yaw) - dz * Math.sin(run.yaw);
      shoulder =
        Math.sign(across) *
        smooth(0.09, 0.35, Math.abs(across)) *
        (1 - smooth(0.68, 1.04, Math.hypot(dx, dz)));
    }
    return {
      shoulder,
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
