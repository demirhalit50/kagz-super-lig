import { attackingRuns, openWing, type Attacker } from "./attacking-runs";
import {
  PITCH_LENGTH as L,
  PITCH_WIDTH as W,
  type MatchEvent,
  type MatchLineups,
  type PositionFrame,
  type Side,
} from "@kagz/shared";
import { eventCountAt, lineupsAt, sentOffIds } from "../match/replay";
import { staged } from "./encounter";
import { ongoing, trackOf } from "./play-track";

// Kayıt birimi dm. Yalnızca topsuz koşuların güzergâhı değişir. Temas, top, kaleci,
// duran top dizilişi ve maç olayları kayıttaki konumlarını korur.
const OPEN = new Set(["pass", "dribble", "cross", "longBall", "interception", "tackle"]);
const MID = W / 2;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
type Runner = Attacker;
const back = (p: Runner) => ["CB", "LB", "RB", "LWB", "RWB"].includes(p.role);
const centre = (p: Runner) => p.role === "CB" || p.role === "DM";

// Kaleye uzaklık x, enine konum y. İki takım için de x=0 savunulan kale.
function targets(
  f: PositionFrame,
  attack: Side,
  lineup: MatchLineups,
  removed: ReadonlySet<string>,
  recovery: number,
  event: MatchEvent,
  previous: MatchEvent | undefined,
  phase: number,
) {
  const defend = attack === "home" ? "away" : "home";
  const sign = defend === "home" ? 1 : -1;
  const depth = (x: number) => (sign === 1 ? x : L - x);
  const bx = depth(f.ball[0]),
    by = f.ball[1];
  const delta = {
    home: new Float64Array(22),
    away: new Float64Array(22),
    active: { home: 0, away: 0 },
  };
  const team = (side: Side) => {
    const list: Runner[] = [];
    for (const p of lineup[side]) {
      if (!p.slot || removed.has(p.playerId)) continue;
      const j = p.slot * 2;
      const x = depth(f[side][j]!),
        y = f[side][j + 1]!;
      if (!(x > 0 && x < L && y > 0 && y < W)) continue;
      delta.active[side] |= 1 << j;
      list.push({ id: p.playerId, j, x, y, gap: Math.hypot(x - bx, y - by), role: p.position });
    }
    return list;
  };
  const defenders = team(defend),
    attackers = team(attack);
  const shift = (side: Side, p: Runner, x: number, y: number, limit: number) => {
    const dx = x - p.x,
      dy = y - p.y;
    const k = Math.min(1, limit / Math.max(1, Math.hypot(dx, dy)));
    delta[side][p.j] = sign * dx * k;
    delta[side][p.j + 1] = dy * k;
  };

  // Hücumda iki stoperin birden ileri sürüklenmesini önle. Bek bindirmesini
  // kesmeden, merkezdeki ikilinin arasını daraltıp birini daha derinde tut.
  const weight = clamp((650 - bx) / 200, 0, 1);
  const pair = attackers
    .filter((p) => p.role === "CB")
    .sort((a, b) => b.x - a.x)
    .slice(0, 2);
  if (pair.length === 2) {
    const far = Math.abs(pair[0]!.y - by) > Math.abs(pair[1]!.y - by) ? pair[0] : pair[1];
    const mid = MID + (by - MID) * 0.16;
    for (const p of pair) {
      const y = clamp(p.y, mid - 92, mid + 92);
      const x = Math.max(p.x, Math.min(615, bx + 210) + (p === far ? 32 : 0));
      shift(attack, p, x, y, weight * 36);
    }
  }
  // Son adamın arkasına yapay koşu çizme. Koşu yolunda hem ilk karşılayanı
  // hem de aynı cebe yönelen takım arkadaşını hesaba kat.
  if (defenders.length < 3) return delta;
  const line = defenders
    .filter(back)
    .map((p) => p.x)
    .sort((a, b) => a - b);
  const onside = Math.min(bx, Math.max(0, (line[0] ?? bx) + 12), L / 2);
  const options = attackers.filter(
    (p) => !back(p) && p.role !== "DM" && p.gap > 38 && p.gap < 340 && p.x > 60 && p.x < bx + 225,
  );
  const reserved: [number, number][] = [];
  for (const p of options.sort((a, b) => a.x - b.x)) {
    const wideRole = ["LW", "RW", "LM", "RM"].includes(p.role);
    // Kanat topun olduğu tarafa bindirir. Karşı kanat çapraz arka
    // direğe, en yakın merkez oyuncusu ise geri pas açısına yönelir.
    const wideAttack = clamp((Math.abs(by - MID) - 64) / 95, 0, 1);
    const far = wideRole && (p.y - MID) * (by - MID) < 0;
    const supporting = p.role === "CM" && p.x > bx && p.gap < 175;
    const advance = supporting ? 12 : p.x >= bx ? 67 : wideRole ? 58 : 42;
    const forward = Math.min(p.x, Math.max(onside, p.x - advance));
    let targetX = forward;
    let best = -Infinity,
      lane = p.y;
    for (const x of [forward, p.x, Math.min(L - 40, p.x + (supporting ? 34 : 0))])
      for (const offset of [0, -29, 29, -62, 62]) {
        const y = clamp(p.y + offset, 29, W - 29);
        let space = 95,
          marker = 100;
        for (const d of defenders) {
          marker = Math.min(marker, Math.hypot(d.x - x, d.y - y));
          const u = clamp(
            ((d.x - bx) * (x - bx) + (d.y - by) * (y - by)) /
              Math.max(1, (x - bx) ** 2 + (y - by) ** 2),
            0.25,
            1,
          );
          space = Math.min(
            space,
            Math.hypot(x - d.x, y - d.y),
            19 + Math.hypot(bx + u * (x - bx) - d.x, by + u * (y - by) - d.y),
          );
        }
        for (const q of attackers)
          if (q !== p) space = Math.min(space, Math.hypot(q.x - x, q.y - y) * 0.75);
        for (const [rx, ry] of reserved) space = Math.min(space, Math.hypot(rx - x, ry - y) * 0.55);
        const width = Math.abs(y - MID);
        const score =
          space +
          1.35 * Math.min(61, marker) -
          Math.abs(offset) * 0.08 +
          (p.x - x) * (p.x >= bx ? 0.75 : 0.28) +
          (wideRole && bx > 235 ? width * 0.11 : -width * 0.055) -
          (far ? wideAttack * clamp((410 - bx) / 200, 0, 1) * Math.abs(width - 56) * 0.78 : 0) -
          (supporting ? 0.46 * Math.abs(x - bx - 72) + 0.32 * Math.abs(Math.abs(y - by) - 70) : 0);
        if (score > best) {
          best = score;
          lane = y;
          targetX = x;
        }
      }
    // Koşunun önünde yakın bir markaj varsa derinliği rakibin
    // hangi omzundan geçildiği belirlemesin. Enine açılmayı sınırla.
    if (defenders.some((d) => Math.hypot(d.x - p.x, d.y - p.y) < 32)) {
      targetX = Math.max(forward, p.x - 36);
      lane = p.y + clamp(lane - p.y, -36, 36);
    }
    reserved.push([targetX, lane]);
    shift(attack, p, targetX, lane, Math.min(70, Math.max(0, (p.gap - 38) * 0.76)));
  }
  // Sabit bir pas zincirinde aynı tarafı kullan. Merkezde seyrek olarak
  // daha boş kenarı aç, top çizgiye gidince üç ayrı pas açısı oluştur.
  const flank = Math.abs(by - MID) > 122;
  const openSide = event.type === "pass" ? openWing(bx, by, defenders) : 0;
  const switchOut = !flank && bx > 205 && bx < 550 && openSide !== 0;
  if ((flank && bx < 420) || switchOut) {
    const wing = flank ? Math.sign(by - MID) : openSide;
    const available = attackers.filter(
      (p) =>
        !defenders.some((d) => Math.hypot(d.x - p.x, d.y - p.y) < 32) &&
        p.gap > 42 &&
        p.x < bx + 260 &&
        p.x > 42 &&
        p.role !== "CB",
    );
    const take = (roles: string[], x: number, y: number, limit: number, half = 0) => {
      let best: Runner | undefined,
        cost = Infinity;
      for (const p of available) {
        if (!roles.includes(p.role) || half * (p.y - MID) < 0) continue;
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < cost) {
          cost = d;
          best = p;
        }
      }
      if (!best) return;
      const ahead = Math.max(Math.min(onside, best.x), x);
      shift(attack, best, ahead, clamp(y, 23, W - 23), Math.min(limit, (best.gap - 36) * 0.75));
      available.splice(available.indexOf(best), 1);
    };
    const wide = ["LM", "RM", "LW", "RW", "LWB", "RWB", "LB", "RB"];
    if (switchOut) {
      take(wide, bx - 55, MID + wing * 260, 78, wing);
      take(["CM", "AM", "DM"], bx + 35, MID + wing * 107, 45);
    } else {
      take(wide, bx - 32, by + wing * 48, 68, wing);
      take(["ST", "CF", "AM"], Math.max(72, bx - 74), MID + wing * 42, 73);
      take(["LW", "RW", "LM", "RM", "ST", "CF"], Math.max(94, bx - 46), MID - wing * 61, 74, -wing);
      take(["CM", "DM", "AM"], Math.max(173, bx + 52), MID + wing * 54, 56);
    }
  }
  const elapsed = f.t - event.t;
  const weightRun = clamp((elapsed + 0.25) / 1.1, 0, 1) * clamp((6 - elapsed) / 1.5, 0, 1);
  for (const run of attackingRuns(attackers, defenders, bx, by, onside, event, previous, elapsed)) {
    const p = run.player;
    const blend = (index: number, value: number) =>
      delta[attack][index]! * (1 - weightRun) + weightRun * value;
    delta[attack][p.j] = blend(p.j, sign * (run.x - p.x));
    delta[attack][p.j + 1] = blend(p.j + 1, run.y - p.y);
  }
  const anchor = line[Math.floor((line.length - 1) / 2)];
  const press = defenders.sort((a, b) => a.gap - b.gap)[0]!;
  // Presçi topa giderken diğerleri aynı hat üzerinde kayar. Son çizgiyi
  // öne zorlamak yerine önce ileride kalanları o çizgiye döndür.
  for (const p of defenders) {
    if (p === press) continue;
    const tuck = recovery * (p.x > bx - 45 ? 1 : 0.4);
    let x = p.x - tuck * (p.role === "ST" ? 16 : 50);
    if (back(p) && anchor !== undefined && line.length >= 3) {
      x = Math.min(x, anchor + 19);
      if (
        p.x < anchor - 40 &&
        bx > anchor + 125 &&
        !attackers.some((a) => a.x < p.x + 55 && Math.abs(a.y - p.y) < 90)
      )
        x = Math.min(anchor - 24, p.x + 14);
    }
    const y = p.y + tuck * (MID - p.y) * 0.21;
    shift(defend, p, x, y, 26 + 28 * tuck);
  }
  // Yüksek blokta baskı kırılınca koşu koridorunu kapat. Yalnız enine
  // kayma yaparak ofsayt çizgisinin derinliğini ve pas anını koru.
  if (anchor !== undefined && line.length >= 3 && phase > 0 && bx > anchor + 110) {
    const high = phase * clamp((anchor - 265) / 120, 0, 1) * clamp((bx - 520) / 130, 0, 1);
    const close = clamp((60 - press.gap) / 40, 0, 1);
    if (high > 0) {
      const used = new Set<number>();
      for (const p of defenders) {
        if (p === press || !back(p) || p.gap < 65 || p.x > anchor + 85) continue;
        let lane = 0,
          best = 125;
        for (const a of attackers) {
          if (used.has(a.j) || a.x < onside || a.x > anchor + 140) continue;
          const cost = Math.abs(p.y - a.y) + Math.abs(p.x - a.x) * 0.4;
          if (cost < best) {
            best = cost;
            lane = a.j;
          }
        }
        const mark = lane ? attackers.find((a) => a.j === lane) : undefined;
        if (mark) used.add(lane);
        const slide = clamp(by - p.y, -105, 105) * 0.21;
        const cover = mark ? (mark.y - p.y) * 0.64 : (MID - p.y) * 0.14;
        const dy = high * clamp(close * slide + (1 - close) * cover, -25, 25);
        if (
          !defenders.some(
            (d) => d !== p && Math.abs(d.x - p.x) < 40 && Math.abs(d.y - p.y - dy) < 42,
          )
        )
          delta[defend][p.j + 1] = clamp(delta[defend][p.j + 1]! + dy, -34, 34);
      }
      // Baskıdaki top sahibine çapraz çıkış açısı ver.
      const outlet = attackers
        .filter((a) => ["DM", "CM"].includes(a.role) && a.gap > 55 && a.gap < 190 && a.x > bx - 95)
        .sort((a, b) => a.gap - b.gap)[0];
      if (outlet && close > 0) {
        const y = clamp(by + Math.sign(outlet.y - by || MID - by || 1) * 100, 48, W - 48);
        if (!defenders.some((d) => Math.hypot(d.x - outlet.x, d.y - y) < 42))
          delta[attack][outlet.j + 1] =
            delta[attack][outlet.j + 1]! + high * close * clamp(y - outlet.y, -27, 27);
      }
    }
  }
  if (!weight) return delta;

  // Birinci oyuncu baskıya gider. İkinciyi topa olan mesafeye göre değil,
  // presin arkasındaki iç koridora ne kadar çabuk yetişeceğine göre seç.
  const wide = clamp(Math.abs(by - MID) / 240, 0, 1);
  const cx = Math.max(32, bx - clamp(bx * 0.29, 32, 72));
  const cy = by + (MID - by) * (0.28 + 0.17 * wide);
  const cost = (p: Runner) =>
    Math.hypot(cx - p.x, cy - p.y) +
    0.55 * Math.max(0, p.x - bx) -
    (centre(p) ? 20 : back(p) ? 10 : 0);
  const candidates = defenders
    .slice(1)
    .filter((p) => p.gap > 22 && (back(p) || centre(p) || p.role === "CM"));
  // Arkadan yetişmeye çalışan presçi artık top ile kale arasında değilse
  // önündeki en yakın bek/stoper karşılar. Son adamı tek başına öne çekme.
  const goalSide = candidates.filter((p) => p.x < bx && back(p));
  const step =
    goalSide.length >= 2 && (press.x > bx + 12 || press.gap > 64)
      ? goalSide
          .filter((p) => p.gap < 210 && Math.abs(p.y - by) < 95)
          .sort((a, b) => a.gap - b.gap)[0]
      : undefined;
  if (step) {
    const support = clamp((press.gap - 18) / 42, 0, 1);
    shift(defend, step, Math.max(24, bx - 28), by + (MID - by) * 0.08, weight * support * 81);
  }
  const cover = candidates.filter((p) => p !== step).sort((a, b) => cost(a) - cost(b))[0];
  if (!cover) return delta;
  // Geriye kaçan stoperi kademeye çıkarmak için son hattı bozma.
  shift(defend, cover, Math.min(cx, cover.x + 18), cy, weight * 62);

  // Ceza alanına girenleri kale tarafından karşıla. En derin koşu öncelikli,
  // her koşucuya en fazla bir markajcı. Ters bek uzak direğe, ön libero yayı kapatır.
  const assigned = new Set([press, cover]);
  if (step) assigned.add(step);
  const runners = attackers
    .filter((p) => p.gap > 35 && p.x < Math.min(400, bx + 110) && Math.abs(p.y - MID) < 190)
    .sort((a, b) => a.x - b.x);
  for (const runner of runners) {
    let best: Runner | undefined;
    let distance = 145;
    for (const p of candidates) {
      if (assigned.has(p)) continue;
      const d = Math.hypot(p.x - runner.x, p.y - runner.y);
      if (d < distance) {
        best = p;
        distance = d;
      }
    }
    if (!best) continue;
    assigned.add(best);
    shift(
      defend,
      best,
      Math.max(24, runner.x - 20),
      runner.y + (MID - runner.y) * 0.12,
      weight * 44,
    );
  }
  // Çizgiye inildiğinde yayı boşaltma. Önce ceza alanı koşucuları paylaşılır,
  // yalnızca boştaki bir orta saha geriye çıkarılan pasın yoluna kayar.
  if (bx < 160 && Math.abs(by - MID) > 138) {
    const late = attackers
      .filter((p) => p.x >= 158 && p.x <= 246 && Math.abs(p.y - MID) < 115 && !runners.includes(p))
      .sort((a, b) => a.gap - b.gap)[0];
    if (late) {
      const x = late.x + (bx - late.x) * 0.16;
      const y = late.y + (by - late.y) * 0.16;
      const gap = (p: Runner) => Math.hypot(p.x - x, p.y - y);
      const screen = candidates
        .filter((p) => !assigned.has(p) && (p.role === "DM" || p.role === "CM") && gap(p) < 105)
        .sort((a, b) => gap(a) - gap(b))[0];
      if (screen) {
        assigned.add(screen);
        shift(defend, screen, x, y, weight * 42);
      }
    }
  }
  for (const p of candidates) {
    if (assigned.has(p)) continue;
    const weakSide = (p.y - MID) * (by - MID) < 0;
    if (back(p)) {
      const spread = weakSide ? 135 - 60 * wide : 165 + 50 * wide;
      const y = clamp(p.y, MID - spread, MID + spread);
      const retreat = Math.min(p.x + sign * delta[defend][p.j]!, Math.max(46, cx - 18));
      shift(defend, p, retreat, y, Math.max(26, weight * (weakSide ? 50 : 36), recovery * 48));
    } else if (p.role === "DM") {
      shift(defend, p, Math.min(p.x, Math.max(166, bx + 28)), MID + (by - MID) * 0.2, weight * 38);
    }
  }
  return delta;
}

// Topsuz koşucunun rakibin içinden geçip son anda seken düz rotası
// yerine boş omzuna doğru yay çiz. Koşuyu savunma arkasına uzatma.
// Buradaki dm cinsinden ek pay aşağıda aynı süre ve temas sınırlarından geçer.
function curveRuns(
  prev: PositionFrame,
  f: PositionFrame,
  next: PositionFrame,
  attack: Side,
  shape: ReturnType<typeof targets>,
) {
  const other = attack === "home" ? "away" : "home";
  for (const side of sides) {
    const opp = side === attack ? other : attack;
    for (let j = 2; j < 22; j += 2) {
      if (!(shape.active[side] & (1 << j))) continue;
      const x = f[side][j]!,
        z = f[side][j + 1]!;
      const vx = next[side][j]! - x,
        vz = next[side][j + 1]! - z;
      const ux = x - prev[side][j]!,
        uz = z - prev[side][j + 1]!;
      const speed = Math.hypot(vx, vz);
      if (!(speed > 6 && speed < 43 && Math.hypot(ux, uz) < 43)) continue;
      const free = clamp((Math.hypot(f.ball[0] - x, f.ball[1] - z) - 31) / 34, 0, 1);
      if (!free) continue;
      // Dönüşte köşeyi yumuşat, duruş ve kalkışta geri salınım yaratma.
      const bend = clamp((ux * vz - uz * vx) / speed, -17, 17) * 0.34;
      let room = 0;
      for (let k = 2; k < 22; k += 2) {
        if (!(shape.active[opp] & (1 << k))) continue;
        const dx = f[opp][k]! - x,
          dz = f[opp][k + 1]! - z;
        const along = (dx * vx + dz * vz) / speed;
        if (along < 0 || along > 52) continue;
        const across = (dz * vx - dx * vz) / speed;
        if (Math.abs(across) > 21) continue;
        const width = (21 - Math.abs(across)) * (1 - Math.abs(along - 19) / 34);
        const sign =
          Math.abs(across) > 1
            ? Math.sign(across)
            : Math.sign((f.ball[1] - z) * vx - (f.ball[0] - x) * vz);
        room -= sign * width;
      }
      // Bir adım önce yüklen, keskin dönüşte iç köşeyi daralt.
      // Hücumda yön düzeltmesi ofsayt çizgisine fazladan mesafe eklemez.
      const previousSpeed = Math.hypot(ux, uz);
      const change = clamp((speed - previousSpeed) / 17, -1, 1);
      const decel = clamp((previousSpeed * speed - ux * vx - uz * vz) / 480, 0, 1);
      const hold = free * (4.5 * change + 6.4 * decel);
      const swing =
        free *
        clamp((speed - 6) / 9, 0, 1) *
        clamp(1.4 * bend + room * (side === attack ? 1.24 : 0.69), -20, 20);
      const dx = (-vz * swing - vx * hold) / speed;
      shape[side][j] =
        shape[side][j]! + (side !== attack || (side === "home" ? dx < 0 : dx > 0) ? dx : 0);
      shape[side][j + 1] = shape[side][j + 1]! + (vx * swing - vz * hold) / speed;
    }
  }
}
const sides = ["home", "away"] as const;
// Pas çıkınca ceza sahasındaki alıcıya kale tarafından yaklaş. Topun
// o anki en yakın oyuncusu değişse bile aynı markajcı omuzda kalır.
function closeDown(
  events: MatchEvent[],
  initial: MatchLineups,
  frames: PositionFrame[],
  second: number,
) {
  const plans = [];
  for (let i = Math.max(0, eventCountAt(events, second) - 1); i < events.length; i++) {
    const pass = events[i]!,
      next = events[i + 1];
    if (pass.t > second + 1) break;
    if (
      !next ||
      next.t <= second ||
      !pass.side ||
      next.side !== pass.side ||
      !(
        (next.type === "shot" && next.shotKind === "foot") ||
        next.type === "dribble" ||
        next.type === "pass"
      )
    )
      continue;
    const attacker =
      pass.type === "pass" ? pass.targetPlayerId : pass.type === "dribble" ? pass.playerId : null;
    if (!attacker || attacker !== next.playerId || next.t - pass.t < 1.6 || next.t - pass.t > 9)
      continue;
    const restart = events[i - 1]?.type;
    if (
      restart === "throwIn" ||
      restart === "corner" ||
      restart === "freeKick" ||
      restart === "kickoff"
    )
      continue;
    const team = pass.side,
      side: Side = team === "home" ? "away" : "home",
      dir = team === "home" ? 1 : -1;
    const lineup = lineupsAt(initial, events, i)!;
    const slot = lineup[team].find((p) => p.playerId === attacker)?.slot;
    const f = frames[Math.floor(pass.t * 2)];
    if (!slot || !f) continue;
    const a = slot * 2,
      x = f[team][a]!,
      y = f[team][a + 1]!;
    const depth = dir === 1 ? L - x : x;
    if (depth < 30 || depth > 340 || Math.abs(y - MID) > 195) continue;
    const off = sentOffIds(events, i);
    let best = 157,
      marker = 0;
    for (const p of lineup[side]) {
      if (!p.slot || off.has(p.playerId)) continue;
      const j = p.slot * 2;
      const front = dir * (f[side][j]! - x);
      const score =
        Math.hypot(front, f[side][j + 1]! - y) +
        Math.max(0, -front) * 0.6 +
        (p.position === "CB" ? 0 : 9);
      if (score < best) {
        marker = j;
        best = score;
      }
    }
    if (!marker) continue;
    // Pası kovalayan ilk oyuncudan bağımsız olarak savunma hattı iç omzu kapatır.
    const shoulder = Math.sign(f[side][marker + 1]! - y) || dir;
    plans.push({ team, side, dir, a, marker, shoulder, start: pass.t, end: next.t });
  }
  return plans;
}

// Aynı saniye penceresi geri sarıldığında ve kameralar değiştiğinde aynı yolu verir.
// 0,5 saniyelik örneklere yayılmış geçiş, rol değişince ani yön değişimini bastırır.
export function planCover(
  events: MatchEvent[],
  initial: MatchLineups | null,
  frames: PositionFrame[],
  interval: number,
  second: number,
) {
  const unchanged = (f: PositionFrame) => f;
  if (!initial || !events.length || interval !== 0.5 || !frames.length) return unchanged;
  const start = Math.max(0, second * 2 - 4),
    end = Math.min(frames.length - 1, second * 2 + 6);
  const path = new Map<number, ReturnType<typeof targets>>();
  const lanes = new Map<number, { side: Side; offset: Float64Array }>();
  let cursor = 0;
  let players = initial;
  let removed: ReadonlySet<string> = new Set();
  for (let i = start; i <= end; i++) {
    const f = frames[i]!;
    const count = eventCountAt(events, f.t);
    if (count !== cursor) {
      players = lineupsAt(initial, events, count)!;
      removed = sentOffIds(events, count);
      cursor = count;
    }
    const event = events[count - 1];
    if (
      !event?.side ||
      !OPEN.has(event.type) ||
      f.ball[0] <= 0 ||
      f.ball[0] >= L ||
      f.ball[1] <= 0 ||
      f.ball[1] >= W
    )
      continue;
    // Aynı zaman damgasındaki top kapma ve pas tek geçiştir. Duran
    // topun ardından önceki hücumun geri koşusunu taşımayız.
    let recovery = 0;
    for (let k = count - 2; k >= 0; k--) {
      const prev = events[k]!;
      const change = events[k + 1]!.t;
      if (f.t - change > 5 || !OPEN.has(prev.type)) break;
      if (prev.side && prev.side !== event.side) {
        recovery = clamp((f.t - change) / 0.65, 0, 1) * clamp((5 - (f.t - change)) / 2, 0, 1);
        break;
      }
    }
    const shape = targets(
      f,
      event.side,
      players,
      removed,
      recovery,
      event,
      events[count - 2],
      clamp(Math.min(f.t - event.t, (events[count]?.t ?? Infinity) - f.t) / 0.8, 0, 1),
    );
    const next = frames[i + 1],
      prior = frames[i - 1];
    if (prior) supportRuns(f, prior, players, event, events[count - 2], shape);
    if (prior && next) curveRuns(prior, f, next, event.side, shape);
    // Çizgiye inen kanadın arkasında bek tek başına boşluğa çıkar.
    // Sadece bindirmeye başlamış oyuncuyu destekle, yeni koşu başlatma.
    const team = event.side,
      direction = team === "home" ? 1 : -1;
    if (next && prior && Math.abs(f.ball[1] - MID) > 95) {
      for (const p of players[team]) {
        const j = p.slot * 2;
        if (!(shape.active[team] & (1 << j)) || !["LB", "RB", "RWB", "LWB"].includes(p.position))
          continue;
        const gap = direction * (f.ball[0] - f[team][j]!);
        const lateral = f[team][j + 1]! - MID;
        const speed = direction * (next[team][j]! - prior[team][j]!);
        if (gap < 65 || gap > 265 || speed < 10 || speed > 80 || lateral * (f.ball[1] - MID) < 0)
          continue;
        const run = clamp((speed - 10) / 32, 0, 1) * clamp((gap - 65) / 65, 0, 1);
        shape[team][j] = shape[team][j]! + direction * 51 * run;
        shape[team][j + 1] =
          shape[team][j + 1]! + run * clamp(Math.sign(lateral) * (MID - 42) - lateral, -35, 35);
      }
    }
    // Üçlü kovalamacada aynı izi paylaşan savunmacıları ayır.
    // En yakındaki oyuncu basar, diğerleri içeriyi ve çizgiyi kapatır.
    // Hücumcuya ve kaleciye dokunma. Hareket yalnız enine ve geriye.
    if (event.type === "dribble" && prior && next) {
      const side = team === "home" ? "away" : "home";
      const travel = direction * (next.ball[0] - prior.ball[0]);
      if (travel > 20 && travel < 99) {
        const runners = [];
        for (let j = 2; j < 22; j += 2) {
          if (!(shape.active[side] & (1 << j))) continue;
          const back = direction * (f.ball[0] - f[side][j]!);
          const width = f[side][j + 1]! - f.ball[1];
          const gap = Math.hypot(back, width);
          if (gap < 65 && back > -12) runners.push({ j, gap, width });
        }
        if (runners.length >= 3) {
          const [first, ...others] = runners.sort((a, b) => a.gap - b.gap);
          const offset = new Float64Array(22);
          const tight = clamp((40 - first!.gap) / 18, 0, 1) * clamp((travel - 20) / 28, 0, 1);
          others.sort((a, b) => a.width - b.width);
          for (const [n, r] of others.entries()) {
            const lane = (n / (others.length - 1)) * 2 - 1;
            const open = clamp((r.gap - first!.gap) / 9, 0, 1) * clamp((65 - r.gap) / 20, 0, 1);
            const w = tight * open;
            offset[r.j + 1] = clamp(lane * 40 - r.width, -36, 36) * w;
            offset[r.j] = -direction * w * (lane === 0 ? 14 : 5);
          }
          lanes.set(i, { side, offset });
        }
      }
    }
    path.set(i, shape);
  }
  if (!path.size) return unchanged;
  const samples = [second * 2, second * 2 + 1, second * 2 + 2].map((i) => {
    const out = { home: new Float64Array(22), away: new Float64Array(22) };
    for (const side of sides) {
      const active = path.get(i)?.active[side] ?? 0;
      const limits = new Float64Array(22);
      for (let j = 2; j < 22; j += 2) {
        if (!(active & (1 << j))) continue;
        let dx = 0,
          dy = 0,
          limit = Infinity;
        for (let n = -4; n <= 4; n++) {
          const f = frames[i + n],
            d = path.get(i + n);
          // Temastan önce ham yola dön. Topu alacak, ikili mücadeleye girecek
          // veya oyundan çıkacak futbolcuyu topun yanından çekme.
          const gap = f && d ? Math.hypot(f[side][j]! - f.ball[0], f[side][j + 1]! - f.ball[1]) : 0;
          limit = Math.min(limit, Math.max(0, gap - 27) * 0.6 + Math.max(0, Math.abs(n) - 1) * 14);
          // Sprintte şekli düzeltmek için oyuncuya ikinci bir depar ekleme.
          const next = frames[i + n + 1];
          if (f && next && n < 4) {
            const step = Math.hypot(
              next[side][j]! - f[side][j]!,
              next[side][j + 1]! - f[side][j + 1]!,
            );
            const lead = Math.max(0, n, -n - 1);
            limit = Math.min(limit, Math.max(0, 38 - step) * 2.6 + lead * 10);
          }
          if (!d) continue;
          const weight = (5 - Math.abs(n)) / 25;
          dx += d[side][j]! * weight;
          dy += d[side][j + 1]! * weight;
        }
        limits[j] = limit;
        const k = Math.min(1, limit / Math.max(1, Math.hypot(dx, dy)));
        out[side][j] = dx * k;
        out[side][j + 1] = dy * k;
      }
      // Önceden yön değiştir, 2 Hz kayıt sınırlarında tek karelik
      // itiş yapma. Topa temas veya duran top öncesinde izi bırak.
      const f = frames[i];
      if (f && active && lanes.size) {
        for (let j = 2; j < 22; j += 2) {
          if (!(active & (1 << j))) continue;
          const gap = Math.hypot(f[side][j]! - f.ball[0], f[side][j + 1]! - f.ball[1]);
          const room = clamp((gap - 11) / 11, 0, 1);
          if (!room) continue;
          for (let n = -2; n <= 2; n++) {
            const lane = lanes.get(i + n);
            if (lane?.side !== side) continue;
            const weight = (room * (3 - Math.abs(n))) / 9;
            out[side][j] = out[side][j]! + lane.offset[j]! * weight;
            out[side][j + 1] = out[side][j + 1]! + lane.offset[j + 1]! * weight;
          }
        }
      }
      // Topa yaklaşan oyuncunun yeri düzeltilmez. Hızlı pas yanından geçerken düzeltme bir anda
      // sönüp geri gelirdi (28 m/sn'lik sıçrama): topun yolu iki saniyelik aralıkta ölçülür.
      for (let j = 2; j < 22; j += 2) {
        let free = 1;
        for (let n = -3; n < 3; n++) {
          const a = frames[i + n];
          const b = frames[i + n + 1];
          if (!a || !b) continue;
          const rx = a.ball[0] - a[side][j]!;
          const ry = a.ball[1] - a[side][j + 1]!;
          const vx = b.ball[0] - b[side][j]! - rx;
          const vy = b.ball[1] - b[side][j + 1]! - ry;
          const at = clamp(-(rx * vx + ry * vy) / Math.max(1, vx * vx + vy * vy), 0, 1);
          const gap = Math.hypot(rx + at * vx, ry + at * vy);
          const away = Math.max(0, n, -n - 1);
          free = Math.min(free, clamp((gap - 22) / 15, 0, 1) + away * 0.4);
        }
        out[side][j] = out[side][j]! * free;
        out[side][j + 1] = out[side][j + 1]! * free;
      }
      if (f && active) separate(f, side, out[side], limits, active, frames[i + 1]);
    }
    return out;
  });
  const { encounters } = trackOf(frames, interval);
  const marks = closeDown(events, initial, frames, second);
  return (f: PositionFrame, t: number, swapped: boolean) => {
    const scenes = ongoing(encounters, t);
    const u = clamp((t - second) * 2, 0, 2),
      i = Math.min(1, Math.floor(u)),
      k = u - i;
    const view = { ...f, home: f.home.slice(), away: f.away.slice() };
    for (const side of sides)
      for (let j = 2; j < 22; j += 2) {
        const x = f[side][j]!,
          y = f[side][j + 1]!;
        if (!(x > 0 && x < L && y > 0 && y < W)) continue;
        // Çizginin dışından giren (taç atan) oyuncu şekle yavaşça katılır.
        const edge = clamp(Math.min(x, L - x, y, W - y) / 25, 0, 1);
        const bound = edge * (1 - staged(scenes, side, j / 2, t));
        const shift = (index: number) =>
          bound *
          ((1 - k) * samples[i]![side][index]! + k * samples[i + 1]![side][index]!) *
          (swapped ? -1 : 1);
        view[side][j] = clamp(x + shift(j), 0, L);
        view[side][j + 1] = clamp(y + shift(j + 1), 0, W);
      }
    for (const { team, side, dir, a, marker: j, shoulder, start, end } of marks) {
      if (t <= start || t >= end) continue;
      const sign = swapped ? -1 : 1;
      const x = view[team][a]!,
        y = view[team][a + 1]!;
      const depth = sign * dir === 1 ? L - x : x;
      const front = clamp((depth - 65) / 140, 0, 1);
      const dx = x + sign * dir * (8 + 9 * front) - view[side][j]!;
      const dy = y + sign * shoulder * (9 + 4 * front) - view[side][j + 1]!;
      const gap = Math.hypot(dx, dy);
      // Tempo sınırlı. Şut ve blok öncesi kayda kesintisiz dön.
      const u = clamp((t - start) / 1.04, 0, 1),
        v = clamp((end - t - 0.08) / 1.1, 0, 1);
      const free = 1 - staged(scenes, side, j / 2, t);
      const w =
        Math.min(u * u * (3 - 2 * u), v * v * (3 - 2 * v)) *
        free *
        Math.min(1, 63 / Math.max(gap, 1));
      // Temasta omuzdan diğer yana geçme ve takım arkadaşının üstüne basma.
      let room = 1;
      for (let m = 0; m < 22; m += 2) {
        if (m === j) continue;
        const near = Math.hypot(
          view[side][m]! - view[side][j]! - dx * w,
          view[side][m + 1]! - view[side][j + 1]! - dy * w,
        );
        room = Math.min(room, clamp((near - 4) / 10, 0, 1));
      }
      view[side][j] = clamp(view[side][j]! + dx * w * room, 1, L - 1);
      view[side][j + 1] = clamp(view[side][j + 1]! + dy * w * room, 1, W - 1);
    }
    return view;
  };
}

// Aynı takımda kesişen iki koşu için yana adım. Rakip temasına, kaleciye,
// hızlı koşulara veya topa dokunmak üzere olan oyuncuya alan açtırma.
function separate(
  f: PositionFrame,
  side: Side,
  shift: Float64Array,
  limits: Float64Array,
  active: number,
  next?: PositionFrame,
) {
  const xy = f[side];
  const valid = (j: number) => (active & (1 << j)) !== 0;
  const room = (j: number) => clamp(limits[j]! - Math.hypot(shift[j]!, shift[j + 1]!), 0, 11);
  for (let a = 2; a < 22; a += 2) {
    if (!valid(a)) continue;
    for (let b = a + 2; b < 22; b += 2) {
      if (!valid(b)) continue;
      const dx = xy[a]! + shift[a]! - xy[b]! - shift[b]!;
      const dy = xy[a + 1]! + shift[a + 1]! - xy[b + 1]! - shift[b + 1]!;
      if (Math.abs(dx) > 43 || Math.abs(dy) > 43) continue;
      const vx = next ? next[side][a]! - next[side][b]! - xy[a]! + xy[b]! : 0;
      const vy = next ? next[side][a + 1]! - next[side][b + 1]! - xy[a + 1]! + xy[b + 1]! : 0;
      const t = clamp(-(dx * vx + dy * vy) / Math.max(1, vx * vx + vy * vy), 0, 0.75);
      let x = dx + t * vx,
        y = dy + t * vy;
      const distance = Math.hypot(x, y);
      const need = Math.min(20 - distance, (44 - Math.hypot(dx, dy)) * 0.55);
      const ra = room(a),
        rb = room(b);
      if (need <= 0 || ra + rb === 0) continue;
      if (distance < 1) {
        x = -vy;
        y = vx || (side === "home" ? 1 : -1);
      }
      const k = Math.min(1, need / (ra + rb)) / Math.max(1, Math.hypot(x, y));
      shift[a] = shift[a]! + x * k * ra;
      shift[a + 1] = shift[a + 1]! + y * k * ra;
      shift[b] = shift[b]! - x * k * rb;
      shift[b + 1] = shift[b + 1]! - y * k * rb;
    }
  }
}

// Uzun çıkışta ikinci koşu, kısa pas serisinde çapraz destek.
// Kayıttaki hareket yönünü koru. Ofsayt kararını veya alıcıyı değiştirme.
export function supportRuns(
  f: PositionFrame,
  prior: PositionFrame,
  players: MatchLineups,
  event: MatchEvent,
  previous: MatchEvent | undefined,
  shape: ReturnType<typeof targets>,
) {
  const side = event.side;
  if (!side || f.t <= event.t || f.t - event.t > 5 || f.t <= prior.t) return;
  const direct = event.type === "longBall";
  if (
    !direct &&
    !(
      event.type === "pass" &&
      previous?.type === "pass" &&
      previous.side === side &&
      previous.targetPlayerId &&
      previous.targetPlayerId === event.playerId
    )
  )
    return;
  const rival = side === "home" ? "away" : "home",
    dir = side === "home" ? 1 : -1;
  const depth = (x: number) => (dir === 1 ? L - x : x);
  let line = Infinity,
    coverSlot = -1,
    runner = -1,
    best = 0;
  for (const p of players[rival]) {
    const j = p.slot * 2;
    if (!(shape.active[rival] & (1 << j)) || !p.slot) continue;
    const x = depth(f[rival][j]!);
    if (x < line) {
      line = x;
      coverSlot = j;
    }
  }
  if (coverSlot < 0 || (direct && line < 200)) return;
  const elapsed = f.t - event.t;
  const w = clamp(elapsed / 1.1, 0, 1) * clamp((5 - elapsed) / 1.4, 0, 1);
  for (const p of players[side]) {
    const j = p.slot * 2;
    if (
      !p.slot ||
      !(shape.active[side] & (1 << j)) ||
      p.playerId === event.playerId ||
      p.playerId === event.targetPlayerId ||
      backRole(p.position)
    )
      continue;
    const x = depth(f[side][j]!),
      width = f[side][j + 1]! - f.ball[1];
    const gap = x - depth(f.ball[0]);
    const speed = (dir * (f[side][j]! - prior[side][j]!)) / (f.t - prior.t);
    if (
      direct
        ? x < line + 12 || x > line + 210 || speed < 18 || Math.abs(width) < 45
        : gap < 25 || gap > 150 || Math.abs(width) > 95
    )
      continue;
    const score = direct ? speed / (50 + x - line) : 1 / (1 + Math.abs(gap - 80) + Math.abs(width));
    if (score > best) {
      runner = j;
      best = score;
    }
  }
  if (runner < 0) return;
  const lateral = f[side][runner + 1]! - f.ball[1];
  const lane = Math.sign(lateral || MID - f.ball[1]);
  if (direct) {
    // Ne pas anında çizgiyi geç ne de öne adım atan defansı geriye çek.
    shape[side][runner]! += dir * w * Math.min(24, depth(f[side][runner]!) - line - 10);
    if (dir * (f[rival][coverSlot]! - prior[rival][coverSlot]!) > 0)
      shape[rival][coverSlot]! += dir * w * 16;
  } else {
    shape[side][runner + 1]! +=
      lane *
      w *
      Math.min(
        28,
        100 - Math.abs(lateral),
        Math.max(0, Math.min(f[side][runner + 1]!, W - f[side][runner + 1]!) - 18),
      );
  }
}
const backRole = (role: string) => ["CB", "LB", "RB", "LWB", "RWB"].includes(role);
