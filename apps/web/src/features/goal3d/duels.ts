import { reception } from "./pass-reception";
import { flairFor, flairPath, type Flair } from "./player-motion";
import {
  PITCH_LENGTH,
  PITCH_WIDTH,
  type MatchEvent,
  type MatchLineups,
  type PositionFrame,
  type Side,
} from "@kagz/shared";
import { eventCountAt, lineupsAt } from "../match/replay";
import { describePlay, heldBetween, playFrame, possession, trackOf } from "./play-track";
import type { DuelAct } from "./duel-pose";
import { TACKLE_SHOVE, type Encounter } from "./encounter";
import { ACTION_LEAD, alignActions, toWorld, type ClipAction } from "./clip";
import { passLane, recordedCrossing } from "./ground-pass";
import { carryHandoff, firstTouch, meetStep, type TouchKind } from "./first-touch";
import { planPasses } from "./pass-kinds";
import { shotSeed } from "./shot-kinds";
import { spacePlayers, type Movement } from "./spacing";

type Player = { side: Side; slot: number };
type Point = [number, number];
type Contact = {
  high?: { time: number; kind: "chest" | "thigh"; yaw: number };
  seq?: number;
  kind: "control" | "cut" | "poke";
  at: number;
  until: number;
  player: Player;
  rival?: Player;
  slide?: boolean;
  facing: Point;
  lead?: Point;
  /** Topun kayıttaki varışından ayağın dokunacağı yere fark (dm). */
  bring?: Point;
  trap?: boolean;
  cushion?: number;
  close?: number;
  foot: number;
  how?: TouchKind;
  open?: number;
  meet?: number;
  /** Sıradaki vuruşun topu kendi yerine almaya başladığı an. */
  settle?: number;
  /** İkilinin buluştuğu sahne (encounter.ts): temas anı ve türü oradan gelir. */
  scene?: Encounter;
};
// Sadece kayıtlı koşu hattı açıksa uzun dokunuşa izin ver.
// Önümüzdeki 4 m boyunca rakipleri ve çizgileri kontrol et (kayıt birimi dm).
export function laneFreedom(frame: PositionFrame, who: Player, dx: number, dz: number) {
  const distance = Math.hypot(dx, dz);
  if (distance < 3 || distance > 24) return 0;
  const [x, z] = position(frame, who);
  const ux = dx / distance,
    uz = dz / distance;
  const endX = x + ux * 40,
    endZ = z + uz * 40;
  let space = Math.min(endX, PITCH_LENGTH - endX, endZ, PITCH_WIDTH - endZ);
  const opponents = frame[who.side === "home" ? "away" : "home"];
  for (let i = 0; i + 1 < opponents.length; i += 2) {
    const rx = opponents[i]! - x,
      rz = opponents[i + 1]! - z;
    const along = Math.max(0, Math.min(40, rx * ux + rz * uz));
    space = Math.min(space, Math.hypot(rx - along * ux, rz - along * uz));
  }
  return ease(12, 32, space);
}

export interface DuelCue {
  flair?: Flair;
  freedom?: number;
  high?: "chest" | "thigh";
  pressure?: {
    x: number;
    z: number;
    load: number;
    impact: number;
    shield: boolean;
    release?: number;
    // İki oyuncunun ortak koşu ve sıkışma oranı (0..1).
    chase?: number;
    squeeze?: number;
  };
  kind: Contact["kind"] | DuelAct | "press" | "brace" | "stumble" | "reach" | "slide" | "carry";
  weight: number;
  elapsed: number;
  trap?: boolean;
  /** Boşa kayan savunmacı: ayağı topa değmez, topu çekmez. */
  miss?: boolean;
  foot: number;
  yaw: number;
  cushion?: number;
  /** İlk dokunuşun yüzeyi ve gövdenin çıkış yönüne açılması (first-touch.ts). */
  how?: TouchKind;
  open?: number;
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

/** `a`–`b` arasında açılan, `c`–`d` arasında sönen ağırlık. */
const swing = (x: number, a: number, b: number, c: number, d: number) =>
  ease(a, b, x) * (1 - ease(c, d, x));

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
  live = false,
) {
  describePlay(frames, events, initial, live);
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
  planPasses(actions, frames, interval);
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
  const { encounters } = trackOf(frames, interval);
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
    const nextEvent = events[i + 1];
    const receiver = reception(e, nextEvent, list);
    const side = receiver?.side ?? e.side,
      other = side === "home" ? "away" : "home";
    const slot =
      receiver?.slot ??
      list[side].find((p) => p.playerId === (kind === "control" ? e.targetPlayerId : e.playerId))
        ?.slot;
    if (!slot) continue;
    const scene =
      kind === "control" ? undefined : encounters.find((v) => v.seq === e.seq && v.kind === e.type);
    // Yetişemeyenin yerine sahneye giren arkadaşı ayağını o uzatır.
    const player: Player = scene?.kind === "tackle" ? scene.defender : { side, slot };
    const opp = list[other].find((p) => p.playerId === e.targetPlayerId)?.slot;
    const rival: Player | undefined =
      scene?.kind === "dribble"
        ? scene.defender
        : kind !== "control" && opp
          ? { side: other, slot: opp }
          : undefined;
    if (kind === "poke" && !rival) continue;
    // Takımın gerçek pas zinciri. Araya çalım, top kaybı, oyuncu değişikliği
    // veya düdük girerse sonraki vuruştan yön ya da tempo çıkarma.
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
    // Başarılı pasın alıcısı tekrar pas veriyorsa olay saati, ayağından
    // çıkışından önce olabilir. Kayıp, faul ve şutlarda pencereyi uzatma.
    const nextKick =
      nextEvent?.type === "pass" &&
      nextEvent.side === side &&
      nextEvent.playerId === e.targetPlayerId &&
      e.type === "pass"
        ? passes?.get(nextEvent.seq)
        : undefined;
    const actual =
      nextKick?.slot === slot && nextKick.side === side ? nextKick.drive?.release : undefined;
    const release =
      link?.preparation?.release ??
      (actual !== undefined && actual > next
        ? Math.min(next + 1.5, actual, events[i + 2]?.t ?? Infinity)
        : next);
    // Top kesildiğinde olay saati 2 Hz örneğinden erken olabilir. Aynı
    // oyuncunun devam hareketine kadar bekle, sonraki vuruşu geçme.
    const continuation = receiver?.cut ? events[i + 2] : nextEvent;
    const follows =
      receiver && continuation?.side === side && continuation.playerId === receiver.id;
    const kick =
      follows && continuation.type === "pass" ? passes?.get(continuation.seq) : undefined;
    const deadline = receiver?.cut
      ? Math.min(
          next + interval,
          kick?.drive?.release ??
            (follows && continuation.type === "dribble"
              ? next + interval
              : (continuation?.t ?? next + interval)),
          events[i + 3]?.t ?? Infinity,
        )
      : follows && continuation.type === "dribble"
        ? Math.min(next + interval, events[i + 2]?.t ?? Infinity)
        : release;
    const sentAt = sent?.launch ? sent.t + ACTION_LEAD.kick : e.t;
    const from = kind === "control" ? Math.max(sentAt, e.t) + 0.15 : Math.max(0, e.t - 0.25);
    const earliest = receiver?.cut ? Math.max(from, next - 0.65) : from;
    const until = Math.min(last, deadline, kind === "control" ? e.t + 6 : e.t + 1.5);
    let best = Infinity,
      at = 0;
    const sample = (time: number) => {
      const f = playFrame(frames, time, interval)!;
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
    if (scene) {
      at = scene.t;
      best = 0;
    } else for (let k = Math.ceil(earliest * 20); k <= Math.floor(until * 20); k++) sample(k / 20);
    // Son adımda ayakla top arasındaki mesafe 50 ms'de bir krampon
    // boyu değişebilir. Yalnız en iyi aralığı daha sık örnekle.
    if (kind === "poke" && !scene && Number.isFinite(best)) {
      const center = at;
      for (let i = -4; i <= 4; i++) {
        const t = center + i / 100;
        if (t >= from && t <= until) sample(t);
      }
    }
    if (!Number.isFinite(best) || at < start - 1 || at > end + 2) continue;
    // Pasın yolu alıcının ayağında biter ve oradan yeniden çıkar: dokunuş aynı anlara bağlanır.
    const kept = kind === "control" ? heldBetween(frames, interval, player, at) : undefined;
    if (
      kept &&
      kept.from <= last &&
      (!receiver?.cut || (kept.from >= earliest && kept.from <= deadline))
    )
      at = kept.from;
    if (
      receiver?.cut &&
      (at >= deadline || (playFrame(frames, at, interval)?.ballHeight ?? 0) > 2.5)
    )
      continue;
    const f = playFrame(frames, at, interval)!;
    const before = playFrame(frames, at - 0.18, interval)!;
    const after = playFrame(frames, at + 0.45, interval)!;
    const pos = position(f, player);
    const forward: Point = [side === "home" ? 1 : -1, 0];
    const run = unit(minus(position(after, player), pos), forward);
    const incoming = minus(pos, position(before, player));
    const slide = scene
      ? scene.style === "slide"
      : kind === "poke" &&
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
    let rivalry: { space: number; nearest: Point; stride: number; exit: Point } | undefined;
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
        const hit = playFrame(frames, release, interval)!;
        const gap = length(minus(hit.ball, position(hit, player)));
        const approach = playFrame(frames, release - 0.18, interval)!;
        const closing = length(minus(approach.ball, position(approach, player))) - gap;
        const returnPass = nextEvent?.targetPlayerId === e.playerId;
        const out: Point = [Math.sin(link.stance.yaw), Math.cos(link.stance.yaw)];
        // Tek pas için yalnız saatin yakın olması yetmez. Top hâlâ
        // yaklaşmalı ve giden pas aynı ayağın erişiminde başlamalı.
        if (wait <= 0.22 && gap <= 9.5 && closing >= 8 && (hit.ballHeight ?? 0) <= 1) {
          const start = Math.max(link.preparation.start, release - 0.12);
          const [fromX, fromZ] = toWorld(...playFrame(frames, start, interval)!.ball);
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
      // Tek pas: top geldiği anda yeniden çıkar. Ayrı bir kontrol topu vuruş yerinden ayırırdı.
      if (kept && kept.until - kept.from < 0.2 && (!link || release - at < 0.6)) {
        const met = playFrame(frames, at, interval)!.ball;
        if (sent?.passTarget === slot)
          sent.passLane = passLane(sent, frames, interval, at, toWorld(...met));
        continue;
      }
      rivalry = { space, nearest, stride, exit: direction };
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
      !receiver?.cut &&
      sent?.passTarget === slot &&
      (before.ballHeight ?? 0) <= 1 &&
      (f.ballHeight ?? 0) <= 1 &&
      length(minus(before.ball, position(before, player))) > 8 &&
      at < release - 0.05;
    const touch =
      trap && rivalry
        ? firstTouch({
            facing,
            exit: rivalry.exit,
            rival: rivalry.nearest,
            space: rivalry.space,
            stride: rivalry.stride,
            push: lead ? length(lead) : 0,
            foot,
            cushion: cushion ?? 0,
            seed: shotSeed(f.ball[0], f.ball[1], at),
          })
        : undefined;
    if (trap && sent) {
      const met = (touch?.meet ?? 0) * meetStep(0);
      const reach = 5 + 0.55 * (cushion ?? 0);
      sent.passLane = passLane(
        sent,
        frames,
        interval,
        at,
        toWorld(
          pos[0] + (reach + met) * facing[0] + 1.6 * foot * facing[1],
          pos[1] + (reach + met) * facing[1] - 1.6 * foot * facing[0],
        ),
      );
    }
    // Düşen uzun pası, ayak kontrolünden önce erişebildiği ilk yükseklikte karşıla.
    // Şuta çevrilen ortalar ve ilk vuruşun kendisi ayrı planda kalır.
    let high: Contact["high"];
    if (
      kind === "control" &&
      e.type === "longBall" &&
      !trap &&
      next - at > 0.42 &&
      nextEvent?.type !== "shot"
    ) {
      const inbound = playFrame(frames, at - 0.34, interval)!;
      const dir = minus(inbound.ball, pos);
      for (let j = 0; j <= 24; j++) {
        const time = at - 0.36 + j * 0.015;
        if (time < e.t + 0.18) continue;
        const sample = playFrame(frames, time, interval)!;
        const h = (sample.ballHeight ?? 0) / 10;
        if (h < 0.64 || h > 1.46 || h >= (inbound.ballHeight ?? 0) / 10) continue;
        const chest = h > 1.13;
        const delta = minus(sample.ball, position(sample, player));
        if (length(delta) > (chest ? 9.2 : 10.1) || length(dir) < 4) continue;
        if (delta[0] * dir[0] + delta[1] * dir[1] < -1) continue;
        high = { time, kind: chest ? "chest" : "thigh", yaw: Math.atan2(...dir) };
        break;
      }
    }
    // Sekerek ya da taşınarak gelen topta ayağın dokunacağı yerin kayda göre farkı.
    const reach = 5.6 + 0.55 * (cushion ?? 0);
    const bring: Point | undefined =
      kept && !receiver?.cut && !trap && Math.abs(kept.from - at) < 0.001
        ? [
            pos[0] + reach * facing[0] + 1.6 * foot * facing[1] - f.ball[0],
            pos[1] + reach * facing[1] - 1.6 * foot * facing[0] - f.ball[1],
          ]
        : undefined;
    result.push({
      high,
      lead,
      bring,
      trap,
      ...touch,
      settle: link?.preparation?.start ?? release - 0.25,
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
      until: Math.min(
        // Olay, topun ayaktan gerçekten çıktığı andan önce yazılmış olabilir.
        scene
          ? scene.release
          : receiver?.cut
            ? deadline
            : link
              ? release
              : kept
                ? kept.until
                : deadline,
        at + (slide ? 1.05 : kind === "cut" ? 5 : 0.75),
      ),
      player,
      rival,
      facing,
      foot,
      scene,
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
  // Temiz müdahale sonrası topu kaybeden oyuncu dış tabana
  // basıp yana çıkar. Çıkışı olay temasındaki eksene sabitle.
  let shifted = frame;
  if (motion?.frames.length)
    for (const c of contacts) {
      if (c.kind !== "poke" || c.scene || !c.rival || t < c.at || t >= c.until) continue;
      const age = t - c.at;
      const end = Math.min(0.92, c.until - c.at);
      const weight =
        ease(0, Math.min(0.24, end * 0.45), age) * (1 - ease(Math.min(0.27, end * 0.5), end, age));
      if (!weight) continue;
      const f = playFrame(motion.frames, c.at, motion.interval)!;
      const delta = minus(position(f, c.rival), position(f, c.player));
      if (length(delta) > 15 || length(minus(f.ball, position(f, c.rival))) > 14) continue;
      const { side, slot } = c.rival;
      const j = 2 * slot;
      const direction = unit(delta, [c.facing[1] * c.foot, -c.facing[0] * c.foot]);
      // Hemen vuruş gelirse itiş de kısalır: yarım metre bir anda gidip gelmez.
      const step =
        mirror * weight * Math.min(1, end / 0.8) * (c.slide ? 6.4 : 3.5 + 1.8 * (c.close ?? 0));
      if (shifted === frame)
        shifted = { ...frame, home: frame.home.slice(), away: frame.away.slice() };
      shifted[side][j] = Math.max(0, Math.min(PITCH_LENGTH, frame[side][j]! + step * direction[0]));
      shifted[side][j + 1] = Math.max(
        0,
        Math.min(PITCH_WIDTH, frame[side][j + 1]! + step * direction[1]),
      );
    }
  // Alıcı topu beklemez, ona doğru bir adım atar.
  for (const c of contacts) {
    const step = c.meet ? mirror * c.meet * meetStep(t - c.at) : 0;
    if (!step) continue;
    if (shifted === frame)
      shifted = { ...frame, home: frame.home.slice(), away: frame.away.slice() };
    const team = shifted[c.player.side],
      j = 2 * c.player.slot;
    team[j] = team[j]! + step * c.facing[0];
    team[j + 1] = team[j + 1]! + step * c.facing[1];
  }
  // Aynı topa kapanan üç savunmacının hepsini müdahaleye sokma.
  // İlk rakibe ve yaklaşan temasa dokunmadan diğerlerini pas yoluna aç.
  if (carrier?.slot && motion?.frames.length && height < 0.4) {
    // Açılma topla birlikte başlar ve biter: top ayaktan çıkınca bir anda sönüp sıçratmasın.
    const held = possession(motion.frames, motion.interval, t);
    // Olay topun ayaktan çıkmasından önce yazılmış olabilir: kayıtta kimdeyse onun çevresi açılır.
    const owner = held?.who ?? carrier;
    const side = owner.side === "home" ? "away" : "home";
    const [cx, cz] = position(frame, owner);
    const span =
      held === undefined
        ? 1
        : held
          ? ease(held.from, held.from + 0.8, t) * (1 - ease(held.until - 0.8, held.until, t))
          : 0;
    if (span && Math.hypot(cx - frame.ball[0], cz - frame.ball[1]) < 13) {
      for (let j = 2; j < frame[side].length; j += 2) {
        const x = frame[side][j]!,
          z = frame[side][j + 1]!,
          dx = x - cx,
          dz = z - cz;
        const d = Math.hypot(dx, dz);
        if (!(d > 3 && d < 40 && x > 0 && z > 0)) continue;
        let free = 1;
        for (const c of contacts)
          if (
            (c.player.side === side && c.player.slot === j / 2) ||
            (c.rival?.side === side && c.rival.slot === j / 2)
          ) {
            free = Math.min(
              free,
              1 - ease(c.at - 0.75, c.at - 0.31, t) * (1 - ease(c.until, c.until + 0.42, t)),
            );
          }
        let nearer = 40;
        for (let k = 2; k < frame[side].length; k += 2)
          if (j !== k) {
            const id = motion.lineups?.[side].find((p) => p.slot === k / 2)?.playerId;
            if (id && motion.sentOff?.has(id)) continue;
            nearer = Math.min(nearer, Math.hypot(frame[side][k]! - cx, frame[side][k + 1]! - cz));
          }
        const room =
          span *
          free *
          ease(3, 8, d) *
          ease(0, 20, d - nearer) *
          (1 - ease(10, 25, nearer)) *
          (1 - ease(14, 40, d)) *
          (1 - ease(6, 13, Math.hypot(cx - frame.ball[0], cz - frame.ball[1])));
        if (room <= 0) continue;
        if (shifted === frame)
          shifted = { ...frame, home: frame.home.slice(), away: frame.away.slice() };
        const move = (room * Math.min(11, Math.max(0, 34 - d))) / d;
        shifted[side][j] = Math.max(0, Math.min(PITCH_LENGTH, shifted[side][j]! + move * dx));
        shifted[side][j + 1] = Math.max(
          0,
          Math.min(PITCH_WIDTH, shifted[side][j + 1]! + move * dz),
        );
      }
    }
  }
  let view = spacePlayers(shifted, t, mirror, motion);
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
    seq,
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
    high,
    close = 0,
    how,
    open,
    settle = Infinity,
    bring,
    scene,
  } of contacts) {
    const dt = t - at;
    if (bring && dt < 0) {
      // Ayağın yeri kayıttakinden farklıysa fark, gelen topun yoluna yayılır: top önce varıp
      // beklemez, kendi hızıyla ayağa gelir.
      const near = ease(-0.4, 0, dt) * (1 - ease(0.35, 1.5, height));
      dx += near * mirror * bring[0];
      dz += near * mirror * bring[1];
      total += near;
    }
    if (high) {
      const age = t - high.time;
      const weight = ease(-0.29, -0.035, age) * (1 - ease(0.02, 0.2, age));
      if (weight > 0 && height <= 4.8 && weight > (cues[player.side][player.slot]?.weight ?? 0)) {
        cues[player.side][player.slot] = {
          kind: "control",
          high: high.kind,
          foot,
          elapsed: age,
          weight,
          yaw: high.yaw + (swapped ? Math.PI : 0),
        };
      }
    }
    if (
      (!low && !(slide && dt >= 0)) ||
      dt < (kind === "poke" ? -1.45 : scene ? -0.65 : -0.35) ||
      t >= until
    )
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
    const entry =
      kind === "cut" && rival && seq !== undefined && motion?.profiles
        ? motion.lineups?.[player.side].find((p) => p.slot === player.slot)
        : undefined;
    const skill = entry && motion?.profiles?.get(entry.playerId);
    const flair =
      entry && skill && seq !== undefined && scene?.style !== "knock" && scene?.style !== "stop"
        ? flairFor(entry.playerId, entry.position, seq, at, skill.dribbling)
        : undefined;
    function pose(p: Player, action: DuelCue["kind"], weight: number, sign: number, d: Point) {
      if (weight > (cues[p.side][p.slot]?.weight ?? 0))
        cues[p.side][p.slot] = {
          kind: action,
          flair: action === "cut" ? flair : undefined,
          trap: trap && action === "control",
          miss: action === "slide" && !slide,
          cushion,
          how,
          open,
          weight,
          foot: sign,
          elapsed: dt,
          yaw: Math.atan2(...d),
        };
    }
    /** Buluşma sahnesinin gövdeleri: hamle, ters ayakta kalma, savrulma (duel-pose.ts). */
    function stagePoses(e: Encounter, u: number, own: Player, foe: Player, sign: number) {
      const heading: Point = [mirror * e.dirX, mirror * e.dirY];
      if (e.kind === "tackle") {
        // Omuz omuza girişte ikisi de önce yüklenir, topu kaptıran savrulur.
        const away: Point = [-heading[0], -heading[1]];
        if (e.style === "shoulder") {
          const lean = ease(-0.7, -0.3, u) * (1 - ease(-0.12, 0.05, u));
          pose(foe, "brace", lean, -sign, away);
        }
        const loose = ease(-0.06, 0.1, u) * (1 - ease(TACKLE_SHOVE, TACKLE_SHOVE + 0.45, u));
        pose(foe, "stagger", loose, e.side, away);
        return;
      }
      if (!flair && e.style === "scissors")
        pose(own, "scissors", swing(u, -0.62, -0.46, -0.1, 0), sign, dir);
      if (e.style === "stop" && !cues[own.side][own.slot]) {
        // Dur-kalk: top tabanın altında durur, savunmacı donunca yeniden çıkar.
        const weight = swing(u, -0.42, -0.28, 0.02, 0.14);
        pose(own, "control", weight, sign, dir);
        const cue = cues[own.side][own.slot];
        if (cue) Object.assign(cue, { trap: true, how: "sole", elapsed: u + 0.12 });
      }
      const at = position(frame, own);
      const face = unit(minus(at, position(frame, foe)), [-dir[0], -dir[1]]);
      const push: Point = [mirror * e.pushX, mirror * e.pushY];
      // Uzatılan bacak hamlenin yanındadır; yüzü topa dönükken yan ters okunur.
      const leg = Math.sign(lateral(push, face)) || sign;
      if (e.bite === "slide")
        pose(foe, "slide", swing(u, -0.3, -0.04, 0.5, 0.95), leg, [
          0.75 * push[0] + 0.5 * face[0],
          0.75 * push[1] + 0.5 * face[1],
        ]);
      else {
        // Gövde hamle boyunca aynı yöne bakar; rakip geçince peşinden dönmez, önce toparlanır.
        const front: Point = [-heading[0] + 0.35 * push[0], -heading[1] + 0.35 * push[1]];
        const kind = e.bite === "reach" ? "lunge" : "wrongfoot";
        pose(foe, kind, swing(u, -0.26, -0.03, 0.5, 0.85), leg, front);
      }
    }
    if (w > 0 && !slide && !(!flair && scene?.style === "scissors" && dt < 0))
      pose(player, kind, w, foot, dir);
    if (slide) {
      // Top uzaklaşsa bile kayış ve toparlanma hareketi tamamlanır.
      const slideWeight = fade * ease(-0.36, -0.04, dt) * (1 - ease(0.26, 0.89, dt));
      pose(player, "slide", slideWeight, foot, dir);
    }
    if (scene && rival) {
      stagePoses(scene, dt, player, rival, foot);
    } else if (nearby && rival && other) {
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
    if (slide && !scene && rival && dt >= 0) {
      // Savunmacı kayıp geçince rakip hemen dikilmesin.
      const recoil = fade * ease(0, 0.12, dt) * (1 - ease(0.16, 0.58, dt));
      pose(rival, "stumble", recoil, -foot, [-dir[0], -dir[1]]);
    }
    if (kind === "cut" && dt > 0.25) {
      // İlk çalımdan sonra ayak temasını koşu döngüsü belirler.
      pose(player, "carry", touch * ease(0.25, 0.58, dt), foot, dir);
    }
    // Kontrol pozu biterken top alıcının önünde kalır, sürme temasına oradan geçer.
    const hold =
      trap && dt > 0 ? touch * (1 - carryHandoff(dt)) * (1 - ease(settle - 0.35, settle, t)) : 0;
    const pull = Math.max(w, hold);
    if (!pull || (bring && dt < 0)) continue;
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
    const trick = flair ? flairPath(flair, dt) : undefined;
    const offset =
      foot * (trick?.side ?? (kind === "cut" ? -3.65 + 9.3 * ease(-0.055, 0.215, dt) : 1.6));
    const depth = reach - (trick?.back ?? 0);
    const goal: Point = [
      base[0] + dir[0] * depth + dir[1] * offset,
      base[1] + dir[1] * depth - dir[0] * offset,
    ];
    if (lead) {
      const step = mirror * ease(0, 0.23, dt);
      goal[0] += step * lead[0];
      goal[1] += step * lead[1];
    }
    const scale =
      pull *
      Math.max(
        contact,
        trap || bring ? 1 : 0,
        Math.min(1, 5 / Math.max(0.01, length(minus(goal, frame.ball)))),
      );
    dx += scale * (goal[0] - frame.ball[0]);
    dz += scale * (goal[1] - frame.ball[1]);
    total += pull;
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
      let freedom = 0;
      for (const time of [frame.t - 0.16, frame.t + 0.16]) {
        const sample = playFrame(motion.frames, time, motion.interval)!;
        const sampled = position(sample, carrier);
        if (time > frame.t) {
          const here = position(frame, carrier);
          freedom = laneFreedom(
            frame,
            carrier,
            mirror * (sampled[0] - PITCH_LENGTH / 2) + PITCH_LENGTH / 2 - here[0],
            mirror * (sampled[1] - PITCH_WIDTH / 2) + PITCH_WIDTH / 2 - here[1],
          );
        }
        const relative = minus(sample.ball, sampled);
        const drift = Math.hypot(relative[0] * mirror - delta[0], relative[1] * mirror - delta[1]);
        weight *= (1 - ease(0.8, 4, drift)) * (1 - ease(1, 3, sample.ballHeight ?? 0));
      }
      // İlk dokunuşun topu bıraktığı yerden sürmeye sıçramadan geç.
      for (const c of contacts)
        if (c.trap && c.player.side === side && c.player.slot === slot && t > c.at && t < c.at + 1)
          weight *= carryHandoff(t - c.at);
      if (weight > 0)
        cues[side][slot] = {
          kind: "carry",
          freedom,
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
        const before = playFrame(motion.frames, frame.t - 0.18, motion.interval)!;
        const prior = length(minus(position(before, rival), position(before, carrier)));
        const impact = ease(0.65, 5, (prior - best) / 1.8);
        // Aynı temasın iki oyuncusunda da ilk darbe ve ayrılma
        // evresini aynı iki kayıt örneğinden bul.
        const after = playFrame(motion.frames, frame.t + 0.2, motion.interval)!;
        const nextGap = length(minus(position(after, rival), position(after, carrier)));
        const release = ease(0.7, 5.2, (nextGap - best) / 2) * (1 - impact);
        // Aynı hızda omuz omuza koşan çiftin bacaklarını duran
        // boğuşma pozunda dondurma. Konum sıçramalarını dışarıda tut.
        const run = (p: Player) => minus(position(after, p), position(before, p));
        const a = run(carrier),
          b = run(rival);
        const common = Math.min(length(a), length(b));
        const chase =
          Math.max(length(a), length(b)) > 50
            ? 0
            : ease(4, 16, common) *
              ease(0.25, 0.88, (a[0] * b[0] + a[1] * b[1]) / Math.max(1, length(a) * length(b)));
        const squeeze = 1 - ease(5.8, 9.5, best);
        const load = low * (1 - ease(7.4, 12, best)) * (1 - ease(8, 13, gap));
        function engage(p: Player, sign: number) {
          const cue: DuelCue = cues[p.side][p.slot] ?? {
            kind: "press",
            elapsed: 0,
            weight: 0,
            foot: 1,
            yaw: 0,
          };
          cue.pressure = {
            x: sign * dx,
            z: sign * dz,
            load,
            impact,
            release,
            chase,
            squeeze,
            shield: sign > 0,
          };
          cues[p.side][p.slot] = cue;
        }
        engage(carrier, 1);
        engage(rival, -1);
      }
    }
  }
  // Topsuz iki rakip de omuz omuza koşabilir. Baskıyı yalnız
  // en yakın iki oyuncuya ver, ikiliye hayali bir top kapma atama.
  if (motion?.frames.length && carrier) {
    for (let j = 2; j < view.home.length; j += 2) {
      if (cues.home[j / 2]) continue;
      const x = view.home[j]!,
        z = view.home[j + 1]!;
      if (Math.hypot(x - view.ball[0], z - view.ball[1]) > 220 || !x || !z) continue;
      let best = 13.5,
        r = 0;
      for (let k = 2; k < view.away.length; k += 2) {
        const d = Math.hypot(x - view.away[k]!, z - view.away[k + 1]!);
        if (d < best && d > 1 && !cues.away[k / 2]) {
          best = d;
          r = k;
        }
      }
      if (!r || Math.hypot(view.away[r]! - view.ball[0], view.away[r + 1]! - view.ball[1]) < 15)
        continue;
      const valid = (s: Side, i: number) => {
        const id = motion.lineups?.[s].find((p) => p.slot === i / 2)?.playerId;
        return !id || !motion.sentOff?.has(id);
      };
      if (!valid("home", j) || !valid("away", r)) continue;
      const prior = playFrame(motion.frames, frame.t - 0.2, motion.interval)!;
      const old = Math.hypot(
        prior.home[j]! - prior.away[r]!,
        prior.home[j + 1]! - prior.away[r + 1]!,
      );
      const load = 0.78 * (1 - ease(8.2, 13.5, best));
      if (load < 0.02 || old > 38) continue;
      for (const side of ["home", "away"] as const) {
        const s = side === "home" ? 1 : -1;
        cues[side][(s === 1 ? j : r) / 2] = {
          kind: "press",
          elapsed: 0,
          weight: 0,
          foot: 1,
          yaw: 0,
          pressure: {
            x: (s * (view.away[r]! - x)) / best,
            z: (s * (view.away[r + 1]! - z)) / best,
            load,
            impact: ease(1, 10, old - best),
            release: ease(1, 6, best - old),
            shield: side === carrier.side,
          },
        };
      }
    }
  }
  return { frame: view, cues };
}
