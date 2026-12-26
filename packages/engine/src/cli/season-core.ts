/**
 * Sezon analizinin hesapları (`season.ts`): oynanmış maçlardan oyuncu-maç kayıtları, istatistik
 * yardımcıları ve gelişim ölçüsü. Saf fonksiyonlar; dosya okumaz.
 */
import type {
  AttributeKey,
  Attributes,
  ConditionSample,
  LiveTacticOrder,
  MatchEvent,
  MatchEventType,
  MatchInput,
  MatchLineups,
  MatchRatings,
  MatchStats,
  PositionFrame,
  Position,
  Score,
  ShotKind,
  Side,
  Woodwork,
} from "@kagz/shared";
import { attr, computeCurrentAbility } from "../ability";
import type { DecisionRecord } from "../decision-log";
import { DEFAULT_DEVELOPMENT_RULES, ageBase } from "../development";
import { FORMATION_SLOTS } from "../formations";
import { POSITION_PENALTY_GK, positionPenalty } from "../position-penalty";
import type { MatchResult, TacticSnapshot } from "../types";

/** Dökümdeki olay: [t, tip, taraf, oyuncu, hedef oyuncu, xG, dakika, vuruş tipi, direk, zorluk]. */
export type RawEvent = [
  number,
  MatchEventType,
  Side | null,
  string | null,
  string | null,
  number | null,
  number,
  ShotKind | null,
  Woodwork | null,
  number | null,
];

export interface MatchRow {
  kind: "match";
  id: string;
  competition: string;
  round: number;
  season: number;
  scheduledAt: string;
  derby: boolean;
  seed: string;
  engineVersion: string | null;
  input: MatchInput;
  liveOrders: LiveTacticOrder[];
  score: Score;
  stats: MatchStats;
  ratings: MatchRatings | null;
  lineups: MatchLineups;
  condition: ConditionSample[] | null;
  /** Maçta kaydedilen konumlar (saniyede 2). */
  positions: PositionFrame[];
  events: RawEvent[] | null;
}

interface HistoryPoint {
  day: string | null;
  attributes: Attributes;
}

export interface PlayerRow {
  kind: "player";
  id: string;
  name: string;
  squad: "first" | "paf";
  age: number;
  position: Position;
  /** GİZLİ: rapora oyuncu bazında yazılmaz. */
  potential: number;
  /** GİZLİ: rapora oyuncu bazında yazılmaz. */
  growthRate: number;
  from: HistoryPoint;
  to: HistoryPoint;
  trained: Partial<Record<AttributeKey, number>>;
  bigMoments: number;
}

export const SIDES: readonly Side[] = ["home", "away"];
export const other = (s: Side): Side => (s === "home" ? "away" : "home");
export const sum = (v: readonly number[]) => v.reduce((a, b) => a + b, 0);
export const mean = (v: readonly number[]) => (v.length > 0 ? sum(v) / v.length : 0);

/** Örnek standart sapması. */
export function sd(v: readonly number[]): number {
  if (v.length < 2) return 0;
  const m = mean(v);
  return Math.sqrt(sum(v.map((x) => (x - m) ** 2)) / (v.length - 1));
}

export interface Point {
  x: number;
  y: number;
  /** Ağırlık (ör. deneme sayısı); verilmezse 1. */
  w?: number;
  /** Karşılaştırma grubu (ör. mevki): x ve y grubun ortalamasından farka çevrilir. */
  group?: string;
}

export type Verdict = "clear" | "reverse" | "unclear" | "few";

export interface Relation {
  n: number;
  r: number;
  t: number;
  verdict: Verdict;
  /** Grubuna göre en düşük ve en yüksek üçte birin y ortalaması (genel ortalamaya eklenmiş). */
  low: number;
  high: number;
}

/** Bundan az gözlemle ilişki yorumlanmaz. */
export const MIN_POINTS = 20;

/**
 * İki değer birlikte mi değişiyor: gruplar kendi ortalamasına çekilir (forvetle stoper
 * karşılaştırılmaz), sonra ağırlıklı korelasyon alınır. |t| ≥ 2 kabaca %95 güven demektir.
 */
export function relation(points: readonly Point[]): Relation {
  const groups = new Map<string, Point[]>();
  for (const p of points) {
    if ((p.w ?? 1) <= 0) continue;
    const key = p.group ?? "";
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  const rows: { x: number; y: number; w: number }[] = [];
  let yAll = 0;
  let wAll = 0;
  let used = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    used++;
    const w = sum(list.map((p) => p.w ?? 1));
    const mx = sum(list.map((p) => p.x * (p.w ?? 1))) / w;
    const my = sum(list.map((p) => p.y * (p.w ?? 1))) / w;
    yAll += my * w;
    wAll += w;
    for (const p of list) rows.push({ x: p.x - mx, y: p.y - my, w: p.w ?? 1 });
  }
  const n = rows.length;
  const sxy = sum(rows.map((p) => p.w * p.x * p.y));
  const sxx = sum(rows.map((p) => p.w * p.x * p.x));
  const syy = sum(rows.map((p) => p.w * p.y * p.y));
  const r = sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
  const df = n - used - 1;
  const t = df > 0 ? r * Math.sqrt(df / Math.max(1e-9, 1 - r * r)) : 0;
  const base = wAll > 0 ? yAll / wAll : 0;
  const sorted = [...rows].sort((a, b) => a.x - b.x);
  const third = Math.max(1, Math.floor(n / 3));
  const avg = (v: typeof rows) => {
    const w = sum(v.map((p) => p.w));
    return base + (w > 0 ? sum(v.map((p) => p.y * p.w)) / w : 0);
  };
  return {
    n,
    r,
    t,
    verdict: n < MIN_POINTS ? "few" : t >= 2 ? "clear" : t <= -2 ? "reverse" : "unclear",
    low: avg(sorted.slice(0, third)),
    high: avg(sorted.slice(-third)),
  };
}

/** Bir oyuncunun bir maçtaki kaydı. */
export interface PlayerMatch {
  match: string;
  side: Side;
  id: string;
  name: string;
  natural: Position;
  /** En uzun oynadığı yuvanın mevkisi ve rolü. */
  slot: Position;
  role: string;
  minutes: number;
  /** Yuvadaki güç (MY, mevki cezası düşülmeden) ve mevki cezası. */
  ability: number;
  penalty: number;
  condition: number;
  form: number;
  morale: number;
  rating: number | null;
  attributes: Attributes;
  /** Ortalama yer (m), hücum yönüne göre: x kendi kalesinden uzaklık, y soldan sağa. */
  x: number;
  y: number;
  /** Koşu (km) ve bir örnekte 12 m/sn'yi aşan yer değiştirme sayısı. */
  km: number;
  jumps: number;
  actions: Record<string, number>;
  ok: Record<string, number>;
  shots: number;
  xg: number;
  goals: number;
  defensive: number;
  saves: number;
  faced: number;
}

const L = 105;
const W = 68;

/** Taraf için `t` anındaki taktik (diziliş ve yuvadaki oyuncular). */
function tacticTrack(tactics: readonly TacticSnapshot[], side: Side) {
  const list = tactics.filter((s) => s.side === side).sort((a, b) => a.t - b.t);
  let i = 0;
  return (t: number): TacticSnapshot | undefined => {
    if (i > 0 && list[i]!.t > t) i = 0;
    while (i + 1 < list.length && list[i + 1]!.t <= t) i++;
    return list[i];
  };
}

/**
 * `t` anında konum dizisindeki yuvalarda kim var. Değişiklikte giren, çıkanın yerini alır; canlı
 * formasyon değişince oyuncunun taktikteki yuvası değişse de konum dizisindeki yeri DEĞİŞMEZ.
 */
function seatTrack(row: Pick<MatchRow, "lineups">, events: readonly MatchEvent[], side: Side) {
  const seats: string[] = [];
  for (const p of row.lineups[side]) seats[p.slot] = p.playerId;
  const track = [{ t: -1, seats }];
  for (const e of events) {
    if (e.type !== "substitution" || e.side !== side || !e.playerId || !e.targetPlayerId) continue;
    const enter = e.playerId;
    const leave = e.targetPlayerId;
    track.push({ t: e.t, seats: track.at(-1)!.seats.map((id) => (id === leave ? enter : id)) });
  }
  return (t: number) => track.filter((x) => x.t <= t).at(-1)!.seats;
}

/** Maçın oyuncu kayıtları: konumlar kayıttan, kararlar motordan. */
export function playerMatches(
  row: MatchRow,
  result: Pick<MatchResult, "tactics" | "events">,
  frames: readonly PositionFrame[],
  decisions: readonly DecisionRecord[],
): PlayerMatch[] {
  const out: PlayerMatch[] = [];
  const ratings = row.ratings ?? { home: [], away: [] };
  for (const side of SIDES) {
    const players = new Map(row.input[side].players.map((p) => [p.id, p]));
    const seen = new Map<
      string,
      { n: number; x: number; y: number; m: number; jumps: number; slots: Map<string, number> }
    >();
    const at = tacticTrack(result.tactics, side);
    const seats = seatTrack(row, result.events, side);
    const last = new Map<string, [number, number, number]>();
    for (const f of frames) {
      const tactic = at(f.t);
      if (!tactic) continue;
      const slots = FORMATION_SLOTS[tactic.formation];
      const now = seats(f.t);
      for (const s of tactic.lineup) {
        const seat = now.indexOf(s.playerId);
        if (seat < 0) continue;
        const px = f[side][2 * seat]! / 10;
        const py = f[side][2 * seat + 1]! / 10;
        // Oyundan çıkan (kırmızı kart, sakatlık) oyuncunun yeri saha dışındadır.
        if (px < -2 || px > L + 2 || py < -2 || py > W + 2) {
          last.delete(s.playerId);
          continue;
        }
        const e = seen.get(s.playerId) ?? {
          n: 0,
          x: 0,
          y: 0,
          m: 0,
          jumps: 0,
          slots: new Map<string, number>(),
        };
        e.n++;
        e.x += side === "home" ? px : L - px;
        e.y += side === "home" ? py : W - py;
        const key = `${slots[s.slot]!.position}|${s.role}`;
        e.slots.set(key, (e.slots.get(key) ?? 0) + 1);
        const prev = last.get(s.playerId);
        if (prev && f.t > prev[2] && f.t - prev[2] <= 1.01) {
          const d = Math.hypot(px - prev[0], py - prev[1]);
          if (d / (f.t - prev[2]) > 12) e.jumps++;
          else e.m += d;
        }
        last.set(s.playerId, [px, py, f.t]);
        seen.set(s.playerId, e);
      }
    }

    const actions = new Map<string, { all: Record<string, number>; ok: Record<string, number> }>();
    for (const d of decisions) {
      if (d.side !== side) continue;
      const id = seats(d.t)[d.slot];
      if (!id) continue;
      const a = actions.get(id) ?? { all: {}, ok: {} };
      a.all[d.action] = (a.all[d.action] ?? 0) + 1;
      if (d.after.kept) a.ok[d.action] = (a.ok[d.action] ?? 0) + 1;
      actions.set(id, a);
    }

    const totals = new Map<string, Record<string, number>>();
    const add = (id: string | null, key: string, v = 1) => {
      if (!id) return;
      const t = totals.get(id) ?? {};
      t[key] = (t[key] ?? 0) + v;
      totals.set(id, t);
    };
    const ev = result.events;
    ev.forEach((e, k) => {
      if (e.type === "shot" && e.side === side) {
        add(e.playerId, "shots");
        add(e.playerId, "xg", e.xg ?? 0);
      }
      if (e.type === "goal" && e.side === side && ev[k - 1]?.type !== "ownGoal")
        add(e.playerId, "goals");
      if (e.side === side && ["tackle", "interception", "block"].includes(e.type))
        add(e.playerId, "defensive");
      if (e.type === "save" && e.side === side) add(e.playerId, "saves");
      // Kaleci hatası şut kurtarışı değildir; kendi kalesine gol de sayılmaz.
      const own = ev[k - 1]?.type === "ownGoal";
      if (e.type === "goal" && e.side === other(side) && !own) {
        add(seats(e.t)[0] ?? null, "conceded");
      }
    });

    for (const [id, e] of seen) {
      const p = players.get(id);
      const main = [...e.slots].sort((a, b) => b[1] - a[1])[0]?.[0].split("|");
      if (!p || !main) continue;
      const slot = main[0] as Position;
      const t = totals.get(id) ?? {};
      const a = actions.get(id) ?? { all: {}, ok: {} };
      const step = frames.length > 1 ? frames[1]!.t - frames[0]!.t : 0.5;
      out.push({
        match: row.id,
        side,
        id,
        name: p.name,
        natural: p.position,
        slot,
        role: main[1]!,
        minutes: (e.n * step) / 60,
        ability: computeCurrentAbility(p.attributes, slot),
        penalty: Math.min(POSITION_PENALTY_GK, positionPenalty(p.position, slot)),
        condition: p.condition ?? 100,
        form: p.form ?? 0,
        morale: p.morale ?? 0,
        rating: ratings[side].find((x) => x.playerId === id)?.rating ?? null,
        attributes: p.attributes,
        x: e.x / e.n,
        y: e.y / e.n,
        km: e.m / 1000,
        jumps: e.jumps,
        actions: a.all,
        ok: a.ok,
        shots: t.shots ?? 0,
        xg: t.xg ?? 0,
        goals: t.goals ?? 0,
        defensive: t.defensive ?? 0,
        saves: t.saves ?? 0,
        faced: (t.saves ?? 0) + (t.conceded ?? 0),
      });
    }
  }
  return out;
}

/** Kuralın saydığı güç: MY tam puanlardan hesaplanır, ara puan (0,2'lik adımlar) sayılmaz. */
export function wholeAbility(attributes: Attributes, position: Position): number {
  const floor = <T extends Record<string, number>>(group: T) =>
    Object.fromEntries(Object.entries(group).map(([k, v]) => [k, Math.floor(v + 1e-6)])) as T;
  return computeCurrentAbility(
    {
      technical: floor(attributes.technical),
      mental: floor(attributes.mental),
      physical: floor(attributes.physical),
      goalkeeping: floor(attributes.goalkeeping),
    },
    position,
  );
}

const KEYS = (a: Attributes) =>
  [a.technical, a.mental, a.physical, a.goalkeeping].flatMap(
    (g) => Object.keys(g) as AttributeKey[],
  );

export interface Growth {
  player: PlayerRow;
  /** Bütün özelliklerdeki toplam değişim (tam puan; ekranda ×5). */
  gain: number;
  /** Özellik antrenmanı ve büyük anlar dışındaki günlük gelişim için kural beklentisi (oransal). */
  expected: number;
  drops: { key: AttributeKey; by: number }[];
  jumps: { key: AttributeKey; by: number }[];
}

/**
 * Dönemin gelişimi. `expected`: GAME_DESIGN formülünün süreye bağlı olmayan kısmı,
 * B_yaş × GK × (PO − MY) / PO; mutlak değil, oyuncular arası sıralama içindir.
 */
export function growth(p: PlayerRow): Growth {
  const drops: Growth["drops"] = [];
  const jumps: Growth["jumps"] = [];
  let gain = 0;
  for (const key of KEYS(p.to.attributes)) {
    const by = attr(p.to.attributes, key) - attr(p.from.attributes, key);
    gain += by;
    if (by <= -0.19) drops.push({ key, by });
    // Biten özellik antrenmanı özelliği 1 artırır; o kadarı beklenir.
    if (by - (p.trained[key] ?? 0) >= 1.19 && p.bigMoments === 0) jumps.push({ key, by });
  }
  const base = ageBase(p.age, DEFAULT_DEVELOPMENT_RULES);
  const ability = wholeAbility(p.from.attributes, p.position);
  return {
    player: p,
    gain,
    expected: (base * p.growthRate * Math.max(0, p.potential - ability)) / p.potential,
    drops,
    jumps,
  };
}

const flat = (v: unknown): string =>
  v && typeof v === "object"
    ? `{${Object.entries(v)
        .sort(([x], [y]) => (x < y ? -1 : 1))
        .map(([k, x]) => `${k}:${flat(x)}`)
        .join()}}`
    : String(v);

/** Yeniden hesaplanan maçın kayıttan ayrıldığı yerler (boşsa birebir aynı). */
export function mismatches(row: MatchRow, result: MatchResult): string[] {
  const out: string[] = [];
  if (flat(result.score) !== flat(row.score)) out.push("skor");
  if (flat(result.stats) !== flat(row.stats)) out.push("istatistik");
  const events = row.events ?? [];
  if (
    result.events.length !== events.length ||
    result.events.some(
      (e, i) =>
        e.type !== events[i]![1] || e.side !== events[i]![2] || e.playerId !== events[i]![3],
    )
  )
    out.push("olaylar");
  const frames = row.positions;
  if (
    result.frames.length !== frames.length ||
    result.frames.some(
      (f, i) =>
        f.t !== frames[i]!.t ||
        f.ball.join() !== frames[i]!.ball.join() ||
        f.home.join() !== frames[i]!.home.join() ||
        f.away.join() !== frames[i]!.away.join(),
    )
  )
    out.push("konumlar");
  return out;
}
