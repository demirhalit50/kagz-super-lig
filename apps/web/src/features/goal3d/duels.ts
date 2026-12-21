import {
  PITCH_LENGTH,
  PITCH_WIDTH,
  type MatchEvent,
  type MatchLineups,
  type PositionFrame,
  type Side,
} from "@kagz/shared";
import { eventCountAt, interpolateFrame, lineupsAt } from "../match/replay";
import { ACTION_LEAD, alignActions, toWorld, type ClipAction } from "./clip";
import { passLane, recordedCrossing } from "./ground-pass";
import { spacePlayers, type Movement } from "./spacing";

type Player = { side: Side; slot: number };
type Point = [number, number];
type Contact = {
  seq?: number;
  kind: "control" | "cut" | "poke";
  at: number;
  until: number;
  player: Player;
  rival?: Player;
  slide?: boolean;
  facing: Point;
  lead?: Point;
  trap?: boolean;
  cushion?: number;
  close?: number;
  foot: number;
};
export interface DuelCue {
  pressure?: {
    x: number;
    z: number;
    load: number;
    impact: number;
    shield: boolean;
    release?: number;
  };
  kind: Contact["kind"] | "press" | "brace" | "stumble" | "reach" | "slide" | "carry";
  weight: number;
  elapsed: number;
  trap?: boolean;
  foot: number;
  yaw: number;
  cushion?: number;
}
const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]];
const length = (a: Point) => Math.hypot(...a);
function unit(a: Point, fallback: Point): Point {
  const n = length(a);
  return n < 0.5 ? fallback : [a[0] / n, a[1] / n];
}
const position = (frame: PositionFrame, p: Player): Point => [
  frame[p.side][2 * p.slot]!,
  frame[p.side][2 * p.slot + 1]!,
];
const lateral = (v: Point, dir: Point) => v[0] * dir[1] - v[1] * dir[0];
const ease = (a: number, b: number, x: number) => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

// Canlı maç ve tekrar aynı temasları kullanır. Yalnızca bu pencerenin
// hizalanmış hareketleri düzenlenir, maç kaydı ve ham olaylar değişmez.
export function planFootwork(
  events: MatchEvent[],
  initial: MatchLineups | null,
  frames: PositionFrame[],
  interval: number,
  start: number,
  end: number,
  raw: ClipAction[],
) {
  const actions = alignActions(raw, frames, interval);
  const passes = new Map<number, ClipAction>();
  for (const a of actions)
    if (a.kind === "kick" && a.variant !== undefined) passes.set(a.variant, a);
  const contacts = planDuels(events, initial, frames, interval, start, end, passes);
  for (const a of passes.values()) {
    if (a.passTarget === undefined || a.passLane || a.variant === undefined) continue;
    const at = a.t + ACTION_LEAD.kick;
    const i = eventCountAt(events, at - 3);
    const hit = contacts.find((c) => c.seq === a.variant);
    let end = hit?.at;
    if (end === undefined) {
      for (let j = i; j < events.length && events[j]!.t <= at + 3; j++) {
        if (events[j]!.seq === a.variant) {
          end = events[j + 1]?.t;
          break;
        }
      }
    }
    if (end !== undefined) a.crossing = recordedCrossing(a, frames, interval, at, end);
  }
  return { actions, contacts };
}

// Motorun olay saati ile topun ayağa gelmesi aynı kareye denk gelmeyebilir.
// Arama yalnızca pencere değişince yapılır. Bütün uzaklıklar kayıt biriminde (dm).
export function planDuels(
  events: MatchEvent[],
  initial: MatchLineups | null,
  frames: PositionFrame[],
  interval: number,
  start: number,
  end: number,
  passes?: ReadonlyMap<number, ClipAction>,
): Contact[] {
  const result: Contact[] = [];
  if (!initial || !frames.length) return result;
  const last = (frames.length - 1) * interval;
  for (let i = eventCountAt(events, start - 7); i < events.length; i++) {
    const e = events[i]!;
    if (e.t > end + 2) break;
    if (!e.side) continue;
    const kind =
      e.type === "dribble"
        ? "cut"
        : e.type === "tackle"
          ? "poke"
          : e.type === "pass" || e.type === "longBall" || e.type === "cross"
            ? "control"
            : null;
    if (!kind) continue;
    const list = lineupsAt(initial, events, i)!;
    const side = e.side,
      other = side === "home" ? "away" : "home";
    const slot = list[side].find(
      (p) => p.playerId === (kind === "control" ? e.targetPlayerId : e.playerId),
    )?.slot;
    if (!slot) continue;
    const player = { side, slot };
    const opp = list[other].find((p) => p.playerId === e.targetPlayerId)?.slot;
    const rival: Player | undefined =
      kind !== "control" && opp ? { side: other, slot: opp } : undefined;
    if (kind === "poke" && !rival) continue;
    // Takımın gerçek pas zinciri. Araya çalım, top kaybı, oyuncu değişikliği
    // veya düdük girerse sonraki vuruştan yön ya da tempo çıkarma.
    const nextEvent = events[i + 1];
    const next = nextEvent?.t ?? Infinity;
    const sent = passes?.get(e.seq);
    const outlet =
      e.type === "pass" &&
      sent?.side === side &&
      sent.slot === list[side].find((p) => p.playerId === e.playerId)?.slot &&
      nextEvent?.type === "pass" &&
      nextEvent.side === side &&
      nextEvent.playerId === e.targetPlayerId &&
      nextEvent.targetPlayerId &&
      nextEvent.targetPlayerId !== e.targetPlayerId &&
      list[side].some((p) => p.playerId === nextEvent.targetPlayerId)
        ? passes?.get(nextEvent.seq)
        : undefined;
    const link =
      outlet?.side === side &&
      outlet.slot === slot &&
      outlet.stance &&
      outlet.preparation &&
      outlet.kick &&
      outlet.drive &&
      outlet.drive.end <= last
        ? outlet
        : undefined;
    const release = link?.preparation?.release ?? next;
    const sentAt = sent?.launch ? sent.t + ACTION_LEAD.kick : e.t;
    const from =
      kind === "control" ? (sent ? Math.max(e.t, sentAt) : e.t) + 0.15 : Math.max(0, e.t - 0.25);
    const until = Math.min(last, release, kind === "control" ? e.t + 6 : e.t + 1.5);
    let best = Infinity,
      at = 0;
    const sample = (time: number) => {
      const f = interpolateFrame(frames, time, interval)!;
      if ((f.ballHeight ?? 0) > 2.5) return;
      const gap = length(minus(f.ball, position(f, player)));
      if (gap > 11) return;
      const pressure = rival ? length(minus(f.ball, position(f, rival))) : 0;
      if (kind === "poke" && pressure > 14) return;
      const score =
        kind === "control"
          ? Math.abs(gap - 5) + 8 * (time - from)
          : kind === "poke"
            ? Math.abs(time - e.t) * 6 +
              Math.abs(gap - 5.9) * 1.25 +
              Math.max(0, pressure - 6) * 0.65
            : Math.abs(time - e.t) * 9 + Math.abs(gap - 5) * 0.45 + Math.min(pressure, 16) * 0.4;
      if (score < best) {
        at = time;
        best = score;
      }
    };
    for (let k = Math.ceil(from * 20); k <= Math.floor(until * 20); k++) sample(k / 20);
    // Son adımda ayakla top arasındaki mesafe 50 ms'de bir krampon
    // boyu değişebilir. Yalnız en iyi aralığı daha sık örnekle.
    if (kind === "poke" && Number.isFinite(best)) {
      const center = at;
      for (let i = -4; i <= 4; i++) {
        const t = center + i / 100;
        if (t >= from && t <= until) sample(t);
      }
    }
    if (!Number.isFinite(best) || at < start - 1 || at > end + 2) continue;
    const f = interpolateFrame(frames, at, interval)!;
    const before = interpolateFrame(frames, at - 0.18, interval)!;
    const after = interpolateFrame(frames, at + 0.45, interval)!;
    const pos = position(f, player);
    const forward: Point = [side === "home" ? 1 : -1, 0];
    const run = unit(minus(position(after, player), pos), forward);
    const incoming = minus(pos, position(before, player));
    const slide =
      kind === "poke" &&
      // Vuruş hemen arkadan geliyorsa kaymak yerine ayakta araya gir.
      next - at >= 0.72 &&
      length(incoming) > 9.5 &&
      length(incoming) < 20 &&
      length(minus(f.ball, pos)) < 10;
    let facing = slide
      ? unit(incoming, run)
      : kind === "control"
        ? unit(minus(before.ball, pos), run)
        : kind === "poke"
          ? unit(minus(f.ball, pos), run)
          : run;
    const across = rival
      ? lateral(minus(position(f, rival), pos), facing)
      : lateral(minus(f.ball, pos), facing);
    let foot =
      Math.abs(across) < 0.5 ? (slot % 2 ? 1 : -1) : Math.sign(across) * (kind === "cut" ? -1 : 1);
    // Koşu yolunda rakip yoksa pası ilk dokunuşla önüne alır.
    // Baskı altında ve durarak karşılamada top ayağa yakın kalır.
    let lead: Point | undefined;
    if (kind === "control") {
      let space = Infinity;
      const opponents = f[other];
      let nearest: Point = [0, 0];
      for (let j = 0; j + 1 < opponents.length; j += 2) {
        const delta: Point = [opponents[j]! - pos[0], opponents[j + 1]! - pos[1]];
        const gap = length(delta);
        if (gap < space) {
          space = gap;
          nearest = delta;
        }
      }
      const stride = length(minus(position(after, player), pos));
      let distance = 4.2 * ease(5, 23, stride) * ease(12, 34, space);
      let direction = run;
      if (
        link?.kick &&
        link.stance &&
        link.preparation &&
        at <= release + 0.001 &&
        release - at <= 2.4 &&
        (before.ballHeight ?? 0) <= 1 &&
        (f.ballHeight ?? 0) <= 1
      ) {
        const wait = release - at;
        const hit = interpolateFrame(frames, release, interval)!;
        const gap = length(minus(hit.ball, position(hit, player)));
        const approach = interpolateFrame(frames, release - 0.18, interval)!;
        const closing = length(minus(approach.ball, position(approach, player))) - gap;
        const returnPass = nextEvent?.targetPlayerId === e.playerId;
        const out: Point = [Math.sin(link.stance.yaw), Math.cos(link.stance.yaw)];
        // Tek pas için yalnız saatin yakın olması yetmez. Top hâlâ
        // yaklaşmalı ve giden pas aynı ayağın erişiminde başlamalı.
        if (wait <= 0.22 && gap <= 9.5 && closing >= 8 && (hit.ballHeight ?? 0) <= 1) {
          const start = Math.max(link.preparation.start, release - 0.12);
          const [fromX, fromZ] = toWorld(...interpolateFrame(frames, start, interval)!.ball);
          link.preparation = {
            ...link.preparation,
            start,
            fromX,
            fromZ,
            ready: release,
            firstTime: true,
          };
          link.kick = { ...link.kick, pass: "first" };
          link.stance.approach = 0.5 * lateral(facing, out);
          if (sent && sent.passTarget === slot)
            sent.passLane = passLane(sent, frames, interval, start, [fromX, fromZ]);
          // Ayrı kontrol olursa top ikinci kez frenlenir.
          continue;
        }
        link.kick = { ...link.kick, pass: returnPass ? "return" : "open" };
        // Açık vücutla karşıla, baskı varsa rakibe uzak ayakla sakla.
        const free = ease(12, 34, space);
        const open = (returnPass ? 0.18 : 0.72) * free;
        facing = unit([facing[0] + open * out[0], facing[1] + open * out[1]], facing);
        const sidePressure = lateral(nearest, facing);
        if (space < 21 && Math.abs(sidePressure) > 2) foot = -Math.sign(sidePressure);
        else if (wait < 0.65) foot = link.kick.foot;
        const turn = 0.65 * free;
        direction = unit(
          [run[0] * (1 - turn) + turn * out[0], run[1] * (1 - turn) + turn * out[1]],
          out,
        );
        distance = returnPass ? 0 : Math.max(distance, 2.6 * free) * ease(0.2, 0.68, wait);
      }
      if (distance > 0) lead = [direction[0] * distance, direction[1] * distance];
    }
    const cushion =
      kind === "control"
        ? ease(6, 31, length(minus(minus(f.ball, before.ball), incoming)))
        : undefined;
    // Pas alıcının merkezinde bitmez. İç yüzün topa değdiği nokta,
    // ilk kontrolün ve yavaşlayan serbest uçuşun ortak ucudur.
    const trap =
      kind === "control" &&
      sent?.passTarget === slot &&
      (before.ballHeight ?? 0) <= 1 &&
      (f.ballHeight ?? 0) <= 1 &&
      length(minus(before.ball, position(before, player))) > 8 &&
      at < release - 0.05;
    if (trap && sent) {
      const reach = 5 + 0.55 * (cushion ?? 0);
      sent.passLane = passLane(
        sent,
        frames,
        interval,
        at,
        toWorld(
          pos[0] + reach * facing[0] + 1.6 * foot * facing[1],
          pos[1] + reach * facing[1] - 1.6 * foot * facing[0],
        ),
      );
    }
    result.push({
      lead,
      trap,
      seq: e.seq,
      // 180 ms'deki bağıl yaklaşma (dm) hızlı pası ve savunmacının
      // adımını belirler. Oyuncuyla birlikte giden topa sert tepki verme.
      cushion,
      close:
        kind === "poke"
          ? ease(
              1,
              12,
              length(minus(before.ball, position(before, player))) - length(minus(f.ball, pos)),
            )
          : undefined,
      kind,
      at,
      slide,
      until: Math.min(link ? release : next, at + (slide ? 1.05 : kind === "cut" ? 5 : 0.75)),
      player,
      rival,
      facing,
      foot,
    });
  }
  return result;
}

// Kayıt değişmez. Görsel temaslar geri sarma ve ağır çekimde aynı maç saatinden türetilir.
export function groundPlay(
  frame: PositionFrame,
  contacts: Contact[],
  t: number,
  height: number,
  swapped = false,
  motion?: Movement,
  carrier?: Player | null,
) {
  const cues: { home: (DuelCue | undefined)[]; away: (DuelCue | undefined)[] } = {
    home: [],
    away: [],
  };
  const mirror = swapped ? -1 : 1;
  let view = spacePlayers(frame, t, mirror, motion);
  const low = 1 - ease(0.12, 0.35, height);
  let total = 0,
    dx = 0,
    dz = 0;
  const mutable = () => {
    if (view === frame) view = { ...frame, home: frame.home.slice(), away: frame.away.slice() };
    return view;
  };
  for (const {
    kind,
    at,
    until,
    player,
    rival,
    facing,
    foot,
    slide,
    lead,
    trap,
    cushion = 0,
    close = 0,
  } of contacts) {
    const dt = t - at;
    if ((!low && !(slide && dt >= 0)) || dt < (kind === "poke" ? -1.45 : -0.35) || t >= until)
      continue;
    const dir: Point = [mirror * facing[0], mirror * facing[1]];
    const pos = position(frame, player);
    const gap = length(minus(frame.ball, pos));
    const fade = 1 - ease(Math.max(at, until - 0.18), until, t);
    const contact = trap ? ease(-0.13, -0.012, dt) * (1 - ease(0.018, 0.18, dt)) : 0;
    const touch = low * fade * Math.max(contact, 1 - ease(9, 14, gap));
    const other = rival ? position(frame, rival) : undefined;
    const nearby = other ? low * fade * (1 - ease(9, 16, length(minus(other, pos)))) : 0;
    const strike =
      kind === "poke"
        ? ease(-0.27 + 0.1 * close, -0.012, dt) * (1 - ease(0.04, 0.34 - 0.09 * close, dt))
        : ease(-0.32, -0.04, dt) * (1 - ease(0.06, kind === "control" ? 0.39 : 0.53, dt));
    const onBall = other ? 1 - ease(10, 15, length(minus(frame.ball, other))) : 0;
    const w = touch * strike * (kind === "poke" ? nearby * onBall : 1);
    function pose(p: Player, action: DuelCue["kind"], weight: number, sign: number, d: Point) {
      if (weight > (cues[p.side][p.slot]?.weight ?? 0))
        cues[p.side][p.slot] = {
          kind: action,
          trap: trap && action === "control",
          cushion,
          weight,
          foot: sign,
          elapsed: dt,
          yaw: Math.atan2(...d),
        };
    }
    if (w > 0 && !slide) pose(player, kind, w, foot, dir);
    if (slide) {
      // Top uzaklaşsa bile kayış ve toparlanma hareketi tamamlanır.
      const slideWeight = fade * ease(-0.36, -0.04, dt) * (1 - ease(0.26, 0.89, dt));
      pose(player, "slide", slideWeight, foot, dir);
    }
    if (nearby && rival && other) {
      const towards = unit(minus(position(view, player), position(view, rival)), [
        -dir[0],
        -dir[1],
      ]);
      const holderDir = kind === "poke" ? unit(minus(frame.ball, other), towards) : dir;
      const side = Math.sign(lateral(towards, holderDir)) || foot;
      if (kind === "poke") {
        const brace = nearby * ease(-1.45, -1, dt) * (1 - ease(-0.3, 0.06, dt)) * onBall;
        pose(rival, "brace", brace, side, holderDir);
        pose(
          player,
          "brace",
          brace * 0.75,
          -side,
          Math.abs(lateral(towards, holderDir)) > 0.65 ? holderDir : dir,
        );
        pose(
          rival,
          "stumble",
          nearby * ease(-0.07, 0.14, dt) * (1 - ease(0.21, 0.7, dt)),
          side,
          towards,
        );
      } else {
        const shield =
          nearby * touch * ease(0.18, 0.55, dt) * ease(0.35, 0.85, Math.abs(lateral(towards, dir)));
        pose(player, "brace", shield, -side, dir);
        pose(rival, "brace", shield * 0.75, side, dir);
        // Çalımda savunmacı ilk omuz hareketine geç yanıt verir.
        const bite = ease(-0.17, 0.075, dt) * (1 - ease(0.1, 0.36, dt));
        pose(rival, "reach", nearby * bite * onBall * touch, foot, towards);
      }
    }
    if (slide && rival && dt >= 0) {
      // Savunmacı kayıp geçince rakip hemen dikilmesin.
      const recoil = fade * ease(0, 0.12, dt) * (1 - ease(0.16, 0.58, dt));
      pose(rival, "stumble", recoil, -foot, [-dir[0], -dir[1]]);
    }
    if (kind === "cut" && dt > 0.25) {
      // İlk çalımdan sonra ayak temasını koşu döngüsü belirler.
      pose(player, "carry", touch * ease(0.25, 0.58, dt), foot, dir);
    }
    if (!w) continue;
    const base = position(view, player);
    // İç ayak topu emer. Çalımda önce ters tarafa gösterip dışa açar, müdahalede ayak topu iter.
    const reach =
      kind === "control"
        ? trap
          ? 5 + 0.55 * cushion - (1.25 + 0.84 * cushion) * ease(0, 0.2 - 0.05 * cushion, dt)
          : 5.6 + 0.55 * cushion - (2.3 + 1.12 * cushion) * ease(-0.018, 0.21 - 0.046 * cushion, dt)
        : kind === "cut"
          ? 4.6 + 2 * ease(0, 0.28, dt)
          : 5.5 + 1.6 * ease(0, 0.17, dt);
    const offset = foot * (kind === "cut" ? -2.75 + 7.4 * ease(-0.055, 0.215, dt) : 1.6);
    const goal: Point = [
      base[0] + dir[0] * reach + dir[1] * offset,
      base[1] + dir[1] * reach - dir[0] * offset,
    ];
    if (lead) {
      const step = mirror * ease(0, 0.23, dt);
      goal[0] += step * lead[0];
      goal[1] += step * lead[1];
    }
    const scale =
      w * Math.max(contact, Math.min(1, 5 / Math.max(0.01, length(minus(goal, frame.ball)))));
    dx += scale * (goal[0] - frame.ball[0]);
    dz += scale * (goal[1] - frame.ball[1]);
    total += w;
  }
  // Pasın alındığı anda başlayan çalımda iki düzeltme arasında sıçrama olmasın.
  if (
    total &&
    frame.ball[0] >= 0 &&
    frame.ball[0] <= PITCH_LENGTH &&
    frame.ball[1] >= 0 &&
    frame.ball[1] <= PITCH_WIDTH
  ) {
    mutable().ball = [
      Math.max(0, Math.min(PITCH_LENGTH, frame.ball[0] + dx / Math.max(1, total))),
      Math.max(0, Math.min(PITCH_WIDTH, frame.ball[1] + dz / Math.max(1, total))),
    ];
  }
  // Pas çıkar çıkmaz taşıyıcı alıcıya geçebilir. Topun oyuncuyla birlikte
  // ilerlediğini iki yanda da doğrula. Süreksiz kayıtta ve havada bağ kurma.
  if (carrier?.slot && low && motion?.frames.length && !cues[carrier.side][carrier.slot]) {
    const { side, slot } = carrier;
    const id = motion.lineups?.[side].find((p) => p.slot === slot)?.playerId;
    const delta = minus(frame.ball, position(frame, carrier));
    const gap = length(delta);
    if (
      gap < 10 &&
      !(id && motion.sentOff?.has(id)) &&
      frame.ball[0] > 0 &&
      frame.ball[0] < PITCH_LENGTH &&
      frame.ball[1] > 0 &&
      frame.ball[1] < PITCH_WIDTH
    ) {
      let weight = low * (1 - ease(7, 10, gap));
      for (const time of [frame.t - 0.16, frame.t + 0.16]) {
        const sample = interpolateFrame(motion.frames, time, motion.interval)!;
        const relative = minus(sample.ball, position(sample, carrier));
        const drift = Math.hypot(relative[0] * mirror - delta[0], relative[1] * mirror - delta[1]);
        weight *= (1 - ease(0.8, 4, drift)) * (1 - ease(1, 3, sample.ballHeight ?? 0));
      }
      if (weight > 0)
        cues[side][slot] = {
          kind: "carry",
          foot: slot % 2 ? 1 : -1,
          weight,
          elapsed: 0,
          yaw: Math.atan2(...delta),
        };
    }
  }
  // Topu saklayan oyuncuyla en yakın rakibi aynı temas doğrultusunu paylaşır.
  // Merkezler ayrıldıktan sonra ölç, kayıt üst üste binse bile yön ters dönmesin.
  if (low && motion?.frames.length && carrier?.slot) {
    const side = carrier.side,
      other = side === "away" ? "home" : "away";
    const [x, z] = position(view, carrier);
    const active = (p: Player) => {
      const id = motion.lineups?.[p.side].find((v) => v.slot === p.slot)?.playerId;
      return !id || !motion.sentOff?.has(id);
    };
    const gap = Math.hypot(view.ball[0] - x, view.ball[1] - z);
    if (gap < 13 && active(carrier)) {
      let best = 12,
        slot = 0;
      for (let j = 2; j + 1 < view[other].length; j += 2) {
        const d = Math.hypot(view[other][j]! - x, view[other][j + 1]! - z);
        if (d < best && d > 0.01 && active({ side: other, slot: j / 2 })) {
          best = d;
          slot = j / 2;
        }
      }
      if (
        slot &&
        cues[other][slot]?.kind !== "slide" &&
        cues[side][carrier.slot]?.kind !== "slide"
      ) {
        const rival = { side: other, slot } as Player;
        const [rx, rz] = position(view, rival);
        const dx = (rx - x) / best,
          dz = (rz - z) / best;
        const before = interpolateFrame(motion.frames, frame.t - 0.18, motion.interval)!;
        const prior = length(minus(position(before, rival), position(before, carrier)));
        const impact = ease(0.65, 5, (prior - best) / 1.8);
        // Aynı temasın iki oyuncusunda da ilk darbe ve ayrılma
        // evresini aynı iki kayıt örneğinden bul.
        const after = interpolateFrame(motion.frames, frame.t + 0.2, motion.interval)!;
        const nextGap = length(minus(position(after, rival), position(after, carrier)));
        const release = ease(0.7, 5.2, (nextGap - best) / 2) * (1 - impact);
        const load = low * (1 - ease(7.4, 12, best)) * (1 - ease(8, 13, gap));
        function engage(p: Player, sign: number) {
          const cue: DuelCue = cues[p.side][p.slot] ?? {
            kind: "press",
            elapsed: 0,
            weight: 0,
            foot: 1,
            yaw: 0,
          };
          cue.pressure = { x: sign * dx, z: sign * dz, load, impact, release, shield: sign > 0 };
          cues[p.side][p.slot] = cue;
        }
        engage(carrier, 1);
        engage(rival, -1);
      }
    }
  }
  return { frame: view, cues };
}
