import type {
  LineupEntry,
  MatchEvent,
  MatchEventType,
  MatchStats,
  PositionFrame,
  Side,
  TeamInstructions,
} from "@kagz/shared";
import { attr } from "./ability";
import { FORMATION_SLOTS, slotLine, type FormationSlot } from "./formations";
import { Rng, cyrb128, hashUnit } from "./rng";
import {
  DEFAULT_ENGINE_CONFIG,
  type EngineConfig,
  type EnginePlayer,
  type EngineTeam,
  type MatchResult,
} from "./types";

/**
 * Faz 0 maç motoru taslağı.
 *
 * Model: Top her an bir takımda ve takıma göre 3×3 bir bölgededir (col: 0 savunma, 1 orta, 2 hücum;
 * row: 0 sol, 1 orta, 2 sağ). Her adımda topa sahip oyuncu için bir aksiyon (pas, uzun top,
 * dribling, orta, şut) ağırlıklı olarak seçilir; başarı olasılığı oyuncu özellikleri ve taktik
 * talimatlarıyla değişir. Denge ve gerçekçilik Faz 1'in işidir; burada amaç doğru mimari.
 *
 * Kurallar:
 * - Tüm rastgelelik `rng` (olaylar) ve `seedHash` (görsel gürültü) üzerinden gelir.
 * - Oyunculara yuva indeksiyle erişilir; id/isim yalnızca çıktıya yazılır (adalet).
 * - Sonucu etkileyen hesaplarda trigonometri/log kullanılmaz (platformlar arası birebir aynı).
 */

/** Saha ölçüleri (desimetre). `@kagz/shared` PITCH_LENGTH/PITCH_WIDTH ile aynı olmalı (test eder). */
export const PITCH_L = 1050;
export const PITCH_W = 680;

type Col = 0 | 1 | 2;
type Row = 0 | 1 | 2;

interface TeamState {
  side: Side;
  slots: FormationSlot[];
  /** Yuva indeksine göre oyuncular (0 = kaleci). */
  players: EnginePlayer[];
  ins: TeamInstructions;
  /** col → o bölgede topu taşıyabilecek yuvalar (kaleci hariç). */
  pools: [number[], number[], number[]];
}

interface Keyframe {
  t: number;
  /** Mutlak top konumu (desimetre). */
  x: number;
  y: number;
  side: Side;
  holder: number;
}

interface PendingEvent {
  t: number;
  type: MatchEventType;
  side: Side | null;
  player: number | null;
  target: number | null;
  /** Hedef oyuncunun takımı (ör. faulde rakip oyuncu). */
  targetSide: Side | null;
  zone: number | null;
  xg: number | null;
}

const other = (s: Side): Side => (s === "home" ? "away" : "home");
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
/** Özelliği 10 merkezli sapmaya çevirir (1–20 → −9…+10). */
const c10 = (v: number) => v - 10;

function slotRow(slot: FormationSlot): Row {
  return Math.min(2, Math.floor(clamp(slot.y, 0, 0.999) * 3)) as Row;
}

function buildTeam(team: EngineTeam, side: Side): TeamState {
  const slots = FORMATION_SLOTS[team.tactic.formation];
  const byId = new Map(team.players.map((p) => [p.id, p]));
  const players: EnginePlayer[] = new Array(11);
  for (const entry of team.tactic.lineup) {
    const p = byId.get(entry.playerId);
    if (!p) throw new Error(`Dizilimdeki oyuncu kadroda yok: ${entry.playerId}`);
    players[entry.slot] = p;
  }
  for (let i = 0; i < 11; i++) if (!players[i]) throw new Error(`Boş dizilim yuvası: ${i}`);

  const pools: [number[], number[], number[]] = [[], [], []];
  slots.forEach((s, i) => {
    if (i === 0) return;
    const line = slotLine(s);
    pools[line].push(i);
    if (s.position === "DM" && line !== 0) pools[0].push(i);
    if (["AM", "LM", "RM", "LW", "RW"].includes(s.position) && line !== 2) pools[2].push(i);
  });
  return { side, slots, players, ins: team.tactic.instructions, pools };
}

export function simulateMatch(
  homeInput: EngineTeam,
  awayInput: EngineTeam,
  seed: string,
  configOverrides: Partial<EngineConfig> = {},
): MatchResult {
  const cfg: EngineConfig = { ...DEFAULT_ENGINE_CONFIG, ...configOverrides };
  const rng = new Rng(seed);
  const vis = new Rng(`${seed}:visual`);
  const seedHash = cyrb128(seed)[0];

  const teams: Record<Side, TeamState> = {
    home: buildTeam(homeInput, "home"),
    away: buildTeam(awayInput, "away"),
  };

  const end = cfg.matchLengthSeconds;
  const half = end / 2;

  const score = { home: 0, away: 0 };
  const stats: MatchStats = {
    possession: { home: 0, away: 0 },
    shots: { home: 0, away: 0 },
    shotsOnTarget: { home: 0, away: 0 },
    xg: { home: 0, away: 0 },
    fouls: { home: 0, away: 0 },
    corners: { home: 0, away: 0 },
  };
  const possessionTime = { home: 0, away: 0 };

  const keyframes: Keyframe[] = [];
  const pending: PendingEvent[] = [];

  // --- Durum ---
  let t = 0;
  let pos: Side = "home";
  let holder = 0;
  let col: Col = 1;
  let row: Row = 1;
  let bigChance = false;

  const adv = (s: Side) => (s === "home" ? cfg.homeAdvantage : 0);
  const edge = (s: Side) => adv(s) - adv(other(s));

  /** Takıma göre bölge → ev sahibi bakışından 0–8 indeks. */
  const zoneIndex = (side: Side, c: Col, r: Row) =>
    side === "home" ? r * 3 + c : (2 - r) * 3 + (2 - c);

  /** Bölge içinde görsel bir nokta (mutlak koordinat). */
  const zonePoint = (side: Side, c: Col, r: Row): [number, number] => {
    const fx = (c + 0.5 + vis.range(-0.35, 0.35)) / 3;
    const fy = (r + 0.5 + vis.range(-0.35, 0.35)) / 3;
    return toAbs(side, fx, fy);
  };

  const keyframe = (x?: number, y?: number) => {
    const [px, py] = x === undefined || y === undefined ? zonePoint(pos, col, row) : [x, y];
    keyframes.push({ t, x: px, y: py, side: pos, holder });
  };

  const event = (
    type: MatchEventType,
    side: Side | null,
    player: number | null,
    extra: { target?: number; targetSide?: Side; xg?: number; at?: number } = {},
  ) => {
    pending.push({
      t: extra.at ?? t,
      type,
      side,
      player,
      target: extra.target ?? null,
      targetSide: extra.target !== undefined ? (extra.targetSide ?? side) : null,
      // Bölge her zaman topa sahip takımın o anki konumundan hesaplanır.
      zone: side ? zoneIndex(pos, col, row) : null,
      xg: extra.xg ?? null,
    });
  };

  const advance = (seconds: number) => {
    const until = Math.min(t + seconds, end);
    possessionTime[pos] += until - t;
    t = until;
  };

  const actionDuration = (ins: TeamInstructions) =>
    rng.range(2.5, 5.5) * (1.12 - 0.06 * (ins.tempo - 3));

  /** Bir havuzdan, verilen kanada yakınlığa göre ağırlıklı oyuncu seç. */
  const pickFromPool = (team: TeamState, c: Col, r: Row, exclude = -1): number => {
    const pool = team.pools[c].filter((i) => i !== exclude);
    const list = pool.length ? pool : team.pools[1];
    const weights = list.map((i) => 1 / (1 + 2 * Math.abs(slotRow(team.slots[i]!) - r)));
    return rng.weighted(list, weights);
  };

  /** Hücum eden takımın (c, r) bölgesine karşılık gelen savunmacı. */
  const pickDefender = (attackCol: Col, attackRow: Row): number => {
    const d = teams[other(pos)];
    return pickFromPool(d, (2 - attackCol) as Col, (2 - attackRow) as Row);
  };

  const avgLine = (team: TeamState, c: Col, key: Parameters<typeof attr>[1]) => {
    const pool = team.pools[c];
    let s = 0;
    for (const i of pool) s += attr(team.players[i]!.attributes, key);
    return pool.length ? s / pool.length : 10;
  };

  const turnover = (newHolder: number, newCol: Col, newRow: Row) => {
    pos = other(pos);
    holder = newHolder;
    col = newCol;
    row = newRow;
    bigChance = false;
    keyframe();
  };

  const goalKick = () => {
    turnover(0, 0, 1);
  };

  const kickoff = (side: Side) => {
    pos = side;
    col = 1;
    row = 1;
    bigChance = false;
    holder = pickFromPool(teams[side], 2, 1);
    keyframe(PITCH_L / 2, PITCH_W / 2);
    event("kickoff", side, holder);
    advance(2);
  };

  const pickRow = (ins: TeamInstructions): Row => {
    const wide = 1 + 0.2 * (ins.width - 3);
    return rng.weighted([0, 1, 2] as const, [wide, 1.2, wide]);
  };

  // --- Aksiyonlar ---

  const shoot = (shooter: number, baseXg: number, kind: "foot" | "header") => {
    const A = teams[pos];
    const D = teams[other(pos)];
    const a = A.players[shooter]!.attributes;
    const skill =
      kind === "header"
        ? 0.05 * c10(a.technical.heading) + 0.02 * c10(a.physical.strength)
        : 0.05 * c10(a.technical.shooting) + 0.03 * c10(a.mental.composure);
    let xg = baseXg * (1 + skill) * cfg.xgMultiplier;
    if (bigChance) xg += 0.12;
    xg = Math.round(clamp(xg, 0.01, 0.9) * 1000) / 1000;
    bigChance = false;

    stats.shots[pos]++;
    stats.xg[pos] = Math.round((stats.xg[pos] + xg) * 1000) / 1000;
    event("shot", pos, shooter, { xg });
    advance(1);

    if (rng.chance(0.18)) {
      const blocker = pickDefender(col, row);
      event("block", other(pos), blocker);
      if (rng.chance(0.3)) return corner();
      return turnover(blocker, 0, (2 - row) as Row);
    }

    const g = D.players[0]!.attributes.goalkeeping;
    const gkSkill = (2 * g.reflexes + g.gkPositioning + g.handling) / 4;
    const goalP = clamp(xg * (1 - 0.035 * c10(gkSkill)) * (1 + 2 * edge(pos)), 0.005, 0.95);
    const onTargetP = Math.min(0.97, goalP + 0.25 + 0.01 * c10(a.technical.shooting));
    const r = rng.next();
    if (r < goalP) {
      score[pos]++;
      stats.shotsOnTarget[pos]++;
      event("goal", pos, shooter, { xg });
      advance(rng.range(30, 50));
      kickoff(other(pos));
    } else if (r < onTargetP) {
      stats.shotsOnTarget[pos]++;
      event("save", other(pos), 0);
      advance(1);
      if (rng.chance(0.25)) return corner();
      goalKick();
    } else {
      event("miss", pos, shooter);
      advance(rng.range(6, 12));
      goalKick();
    }
  };

  const corner = () => {
    const A = teams[pos];
    stats.corners[pos]++;
    col = 2;
    row = rng.chance(0.5) ? 0 : 2;
    holder = pickFromPool(A, 2, row);
    keyframe(...cornerPoint(pos, row));
    event("corner", pos, holder);
    advance(rng.range(15, 25));
    const D = teams[other(pos)];
    const winP = clamp(
      0.32 + 0.015 * (avgLine(A, 2, "heading") - avgLine(D, 0, "heading")),
      0.1,
      0.6,
    );
    if (rng.chance(winP)) {
      const header = pickHeader(A);
      row = 1;
      event("cross", pos, holder, { target: header });
      holder = header;
      keyframe();
      shoot(header, 0.07, "header");
    } else {
      const clearer = pickDefender(2, 1);
      turnover(clearer, 0, 1);
    }
  };

  const pickHeader = (A: TeamState): number => {
    const list = A.pools[2];
    return rng.weighted(
      list,
      list.map((i) => Math.max(1, attr(A.players[i]!.attributes, "heading") - 4)),
    );
  };

  const pass = () => {
    const A = teams[pos];
    const D = teams[other(pos)];
    const a = A.players[holder]!.attributes;
    const base = [0.88, 0.8, 0.66][col]!;
    const p = clamp(
      base +
        0.012 * c10(a.technical.passing) +
        0.006 * c10(a.mental.vision) +
        0.004 * c10(a.mental.decisions) -
        0.025 * (D.ins.pressing - 3) -
        0.008 * c10(avgLine(D, (2 - col) as Col, "positioning")) +
        edge(pos),
      0.3,
      0.97,
    );
    const forward = 0.25 + 0.05 * (A.ins.mentality - 3) + 0.04 * (A.ins.tempo - 3);
    let newCol: Col = col;
    if (col < 2 && rng.chance(forward)) newCol = (col + 1) as Col;
    else if (col > 0 && rng.chance(0.12)) newCol = (col - 1) as Col;
    const newRow = pickRow(A.ins);

    if (rng.chance(p)) {
      const target = pickFromPool(A, newCol, newRow, holder);
      event("pass", pos, holder, { target });
      advance(actionDuration(A.ins));
      holder = target;
      col = newCol;
      row = newRow;
      keyframe();
    } else {
      const interceptor = pickDefender(newCol, newRow);
      event("pass", pos, holder);
      advance(actionDuration(A.ins) * 0.6);
      event("interception", other(pos), interceptor);
      turnover(interceptor, (2 - newCol) as Col, (2 - newRow) as Row);
    }
  };

  const longBall = () => {
    const A = teams[pos];
    const D = teams[other(pos)];
    const a = A.players[holder]!.attributes;
    const p = clamp(
      0.5 +
        0.012 * c10(a.technical.passing) +
        0.008 * c10(a.mental.vision) +
        0.03 * (D.ins.defensiveLine - 3) -
        0.006 * c10(avgLine(D, 0, "heading")) +
        edge(pos),
      0.2,
      0.85,
    );
    const toFinal = col === 1 || rng.chance(0.35 + 0.08 * (D.ins.defensiveLine - 3));
    const newCol: Col = toFinal ? 2 : 1;
    const newRow = pickRow(A.ins);
    if (rng.chance(p)) {
      const target = pickFromPool(A, newCol, newRow, holder);
      event("longBall", pos, holder, { target });
      advance(actionDuration(A.ins) + 1.5);
      holder = target;
      col = newCol;
      row = newRow;
      keyframe();
    } else {
      event("longBall", pos, holder);
      advance(actionDuration(A.ins));
      const winner = pickDefender(newCol, newRow);
      event("interception", other(pos), winner);
      turnover(winner, (2 - newCol) as Col, (2 - newRow) as Row);
    }
  };

  const dribble = () => {
    const A = teams[pos];
    const D = teams[other(pos)];
    const a = A.players[holder]!.attributes;
    const defender = pickDefender(col, row);
    const d = D.players[defender]!.attributes;
    const att = (2 * a.technical.dribbling + a.physical.agility + a.physical.pace) / 4;
    const def = (2 * d.technical.tackling + d.mental.positioning + d.physical.strength) / 4;
    const p = clamp(
      0.52 + 0.035 * (att - def) - 0.01 * (D.ins.pressing - 3) + edge(pos),
      0.15,
      0.85,
    );

    if (rng.chance(p)) {
      event("dribble", pos, holder, { target: defender, targetSide: other(pos) });
      if (col === 2) bigChance = true;
      else col = (col + 1) as Col;
      advance(actionDuration(A.ins));
      keyframe();
      return;
    }
    if (rng.chance(0.16 + 0.02 * (D.ins.pressing - 3))) {
      stats.fouls[other(pos)]++;
      event("foul", other(pos), defender, { target: holder, targetSide: pos });
      advance(rng.range(15, 30));
      event("freeKick", pos, holder);
      if (col === 2 && row === 1 && rng.chance(0.35)) return shoot(holder, 0.07, "foot");
      keyframe();
      return;
    }
    event("tackle", other(pos), defender, { target: holder, targetSide: pos });
    advance(actionDuration(A.ins) * 0.5);
    turnover(defender, (2 - col) as Col, (2 - row) as Row);
  };

  const cross = () => {
    const A = teams[pos];
    const D = teams[other(pos)];
    const a = A.players[holder]!.attributes;
    const p = clamp(
      0.3 +
        0.02 * c10(a.technical.crossing) +
        0.012 * (avgLine(A, 2, "heading") - avgLine(D, 0, "heading")) +
        edge(pos),
      0.1,
      0.7,
    );
    if (rng.chance(p)) {
      const header = pickHeader(A);
      event("cross", pos, holder, { target: header });
      advance(2);
      holder = header;
      row = 1;
      keyframe();
      return shoot(header, 0.09, "header");
    }
    event("cross", pos, holder);
    advance(2);
    if (rng.chance(0.3)) return corner();
    const clearer = pickDefender(2, 1);
    event("interception", other(pos), clearer);
    turnover(clearer, 0, 1);
  };

  const step = () => {
    const A = teams[pos];
    const a = A.players[holder]!.attributes;
    const m = A.ins.mentality - 3;
    const ps = A.ins.passingStyle - 3;
    type Action = "pass" | "longBall" | "dribble" | "cross" | "shot";
    let actions: Action[];
    let weights: number[];
    if (col === 0) {
      actions = ["pass", "longBall", "dribble"];
      weights = [80, 10 + 6 * ps, 6];
    } else if (col === 1) {
      actions = ["pass", "longBall", "dribble", "shot"];
      weights = [62, 10 + 5 * ps, 14 + 0.6 * c10(a.technical.dribbling), 1.2 + 0.5 * m];
    } else {
      actions = ["pass", "dribble", "cross", "shot"];
      weights = [
        48 - 4 * m,
        14 + 0.8 * c10(a.technical.dribbling),
        (row === 1 ? 4 : 12) + 3 * (A.ins.width - 3),
        (row === 1 ? 4 : 1.5) + 1.2 * m + 0.3 * c10(a.technical.shooting) + (bigChance ? 15 : 0),
      ];
    }
    const action = rng.weighted(actions, weights);
    if (action !== "shot" && action !== "dribble") bigChance = false;
    switch (action) {
      case "pass":
        return pass();
      case "longBall":
        return longBall();
      case "dribble":
        return dribble();
      case "cross":
        return cross();
      case "shot":
        return shoot(holder, col === 2 ? (row === 1 ? 0.13 : 0.055) : 0.03, "foot");
    }
  };

  // --- Maç ---
  kickoff("home");
  let secondHalf = false;
  while (t < end) {
    if (!secondHalf && t >= half) {
      t = half;
      event("halfTime", null, null);
      secondHalf = true;
      kickoff("away");
      continue;
    }
    step();
  }
  t = end;
  keyframe();
  event("fullTime", null, null, { at: end });

  const totalPos = possessionTime.home + possessionTime.away || 1;
  stats.possession.home = Math.round((100 * possessionTime.home) / totalPos);
  stats.possession.away = 100 - stats.possession.home;

  // --- Konumlar ---
  const sampler = createPositionSampler(keyframes, teams, seedHash);
  const frames: PositionFrame[] = [];
  if (cfg.recordFrames) {
    const steps = Math.floor(end / cfg.frameIntervalSeconds);
    for (let i = 0; i <= steps; i++) frames.push(sampler(i * cfg.frameIntervalSeconds));
  }

  const idOf = (side: Side | null, slot: number | null) =>
    side && slot !== null ? teams[side].players[slot]!.id : null;

  const events: MatchEvent[] = pending.map((e, seq) => ({
    seq,
    t: Math.round(e.t * 10) / 10,
    minute: Math.min(90, Math.floor(e.t / 60) + (e.type === "fullTime" ? 0 : 1)),
    type: e.type,
    side: e.side,
    playerId: idOf(e.side, e.player),
    targetPlayerId: idOf(e.targetSide, e.target),
    zone: e.zone,
    xg: e.xg,
    snapshot: sampler(e.t),
  }));

  const lineup = (team: TeamState): LineupEntry[] =>
    team.players.map((p, slot) => ({
      slot,
      playerId: p.id,
      shirtNumber: p.shirtNumber,
      name: p.name,
      position: team.slots[slot]!.position,
    }));

  return {
    meta: { home: homeInput.meta ?? null, away: awayInput.meta ?? null, seed },
    score,
    stats,
    lineups: { home: lineup(teams.home), away: lineup(teams.away) },
    events,
    frames,
  };
}

// --- Konum örnekleme (yalnızca görsel; sonucu etkilemez) ---

/** Takıma göreli (0–1) koordinatı mutlak desimetreye çevirir. */
function toAbs(side: Side, fx: number, fy: number): [number, number] {
  return side === "home"
    ? [Math.round(fx * PITCH_L), Math.round(fy * PITCH_W)]
    : [Math.round((1 - fx) * PITCH_L), Math.round((1 - fy) * PITCH_W)];
}

function cornerPoint(side: Side, row: Row): [number, number] {
  return toAbs(side, 0.995, row === 0 ? 0.01 : 0.99);
}

/** Yumuşak, durumsuz gürültü: aynı (seed, oyuncu, t) her zaman aynı değeri verir. */
function smoothNoise(seedHash: number, a: number, b: number, t: number): number {
  const period = 3;
  const k = Math.floor(t / period);
  const f = t / period - k;
  const s = f * f * (3 - 2 * f);
  const v0 = hashUnit(seedHash, a, b, k);
  const v1 = hashUnit(seedHash, a, b, k + 1);
  return v0 + (v1 - v0) * s;
}

function createPositionSampler(
  keyframes: Keyframe[],
  teams: Record<Side, TeamState>,
  seedHash: number,
): (t: number) => PositionFrame {
  const findIndex = (t: number) => {
    let lo = 0;
    let hi = keyframes.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (keyframes[mid]!.t <= t) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };

  return (t: number): PositionFrame => {
    const i = findIndex(t);
    const k0 = keyframes[i]!;
    const k1 = keyframes[Math.min(i + 1, keyframes.length - 1)]!;
    const span = k1.t - k0.t;
    const f = span > 0 ? clamp((t - k0.t) / span, 0, 1) : 0;
    const bx = k0.x + (k1.x - k0.x) * f;
    const by = k0.y + (k1.y - k0.y) * f;
    const possession = k0.side;
    const carrier =
      f < 0.5 ? { side: k0.side, slot: k0.holder } : { side: k1.side, slot: k1.holder };

    const out: Record<Side, number[]> = { home: [], away: [] };
    for (const side of ["home", "away"] as const) {
      const team = teams[side];
      const inPos = side === possession;
      // Topun takıma göreli konumu.
      const rbx = side === "home" ? bx / PITCH_L : 1 - bx / PITCH_L;
      const rby = side === "home" ? by / PITCH_W : 1 - by / PITCH_W;
      const sideNum = side === "home" ? 1 : 2;
      let nearest = -1;
      let nearestD = Infinity;
      const rel: [number, number][] = team.slots.map((s, slot) => {
        let x: number;
        let y: number;
        if (slot === 0) {
          x = 0.03 + 0.06 * rbx;
          y = 0.5 + (rby - 0.5) * 0.25;
        } else {
          x =
            s.x * 0.95 +
            (rbx - 0.5) * 0.42 +
            (inPos ? 0.07 : -0.03) +
            (team.ins.defensiveLine - 3) * 0.02 +
            0.03;
          y =
            0.5 +
            (s.y - 0.5) * (inPos ? 1 + (team.ins.width - 3) * 0.07 : 0.82) +
            (rby - 0.5) * 0.22;
          x += 0.012 * smoothNoise(seedHash, sideNum * 16 + slot, 1, t);
          y += 0.015 * smoothNoise(seedHash, sideNum * 16 + slot, 2, t);
          if (!inPos) {
            const d = (x - rbx) ** 2 + (y - rby) ** 2;
            if (d < nearestD) {
              nearestD = d;
              nearest = slot;
            }
          }
        }
        return [clamp(x, 0.01, 0.99), clamp(y, 0.02, 0.98)];
      });
      // Topa en yakın savunmacı baskı yapar.
      if (nearest >= 0) {
        const p = rel[nearest]!;
        rel[nearest] = [p[0] + (rbx - p[0]) * 0.5, p[1] + (rby - p[1]) * 0.5];
      }
      // Topu taşıyan oyuncu topun yanında.
      if (carrier.side === side) {
        const p = rel[carrier.slot]!;
        rel[carrier.slot] = [p[0] + (rbx - p[0]) * 0.85, p[1] + (rby - p[1]) * 0.85];
      }
      for (const [x, y] of rel) out[side].push(...toAbs(side, x, y));
    }
    return {
      t: Math.round(t * 10) / 10,
      ball: [Math.round(bx), Math.round(by)],
      home: out.home,
      away: out.away,
    };
  };
}
