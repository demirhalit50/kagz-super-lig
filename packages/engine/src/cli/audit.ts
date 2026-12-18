/**
 * Şüpheli an avcısı: motorun mantıksız görünen kararlarını sayar ve gerçek futbolla kıyaslar.
 *
 *   pnpm --filter @kagz/engine audit --matches 2000 [--seed denetim] [--teams 12] [--examples 5] [--json]
 *
 * Her adımın kararı (`decision-log.ts`) maçın konum kaydıyla (saniyede 2 örnek) birleştirilir:
 * top ve oyuncuların yeri karar anına en yakın konum örneğinden (izleyicinin gördüğü) okunur.
 * Motorun kendi top kaydı ayrıca tutulur: ikisi arasındaki fark "görüntü kayması" olarak sayılır.
 * Ölçüm maçı değiştirmez. "Gerçek" sütunu kamuya açık maç verisi özetlerinden (Opta / StatsBomb
 * benzeri) kaba tahmindir; tam eşleşme değil, büyüklük sırası kıyası içindir.
 */
import { parseArgs } from "node:util";
import type { PositionFrame, Side } from "@kagz/shared";
import { recordDecisions, type DecisionRecord } from "../decision-log";
import { simulateMatch } from "../simulate";
import { makeBalancedTeams } from "../test-helpers";
import type { MatchResult } from "../types";

const { values } = parseArgs({
  options: {
    matches: { type: "string", default: "500" },
    teams: { type: "string", default: "12" },
    seed: { type: "string", default: "denetim" },
    examples: { type: "string", default: "5" },
    json: { type: "boolean", default: false },
  },
  allowPositionals: true,
});

const matchCount = Number(values.matches);
const teamCount = Number(values.teams);
const exampleCount = Number(values.examples);
if (!Number.isInteger(matchCount) || matchCount < 1)
  throw new Error("--matches pozitif tamsayı olmalı");
if (!Number.isInteger(teamCount) || teamCount < 2) throw new Error("--teams en az 2 olmalı");

// --- Geometri (metre) ---

const L = 105;
const W = 68;
const MID_Y = W / 2;
const BOX_DEPTH = 16.5;
const BOX_HALF = 20.16;

type P = [number, number];
const m = (p: readonly [number, number]): P => [p[0] / 10, p[1] / 10];
const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const other = (s: Side): Side => (s === "home" ? "away" : "home");
/** Hücum edilen kalenin x'i. */
const goalX = (s: Side) => (s === "home" ? L : 0);
/** Kendi kale çizgisine uzaklık (topa sahip takımın bakışından ilerilik). */
const advance = (s: Side, p: P) => (s === "home" ? p[0] : L - p[0]);
const toGoal = (s: Side, p: P) => Math.hypot(goalX(s) - p[0], p[1] - MID_Y);
const inOppBox = (s: Side, p: P) =>
  L - advance(s, p) <= BOX_DEPTH && Math.abs(p[1] - MID_Y) <= BOX_HALF;
const inOwnBox = (s: Side, p: P) =>
  advance(s, p) <= BOX_DEPTH && Math.abs(p[1] - MID_Y) <= BOX_HALF;
const onPitch = (p: P) => p[0] >= -2 && p[0] <= L + 2 && p[1] >= -2 && p[1] <= W + 2;

function players(f: PositionFrame, side: Side): { slot: number; p: P }[] {
  const arr = f[side];
  const out: { slot: number; p: P }[] = [];
  for (let i = 0; i < 11; i++) {
    const p: P = [arr[2 * i]! / 10, arr[2 * i + 1]! / 10];
    if (onPitch(p)) out.push({ slot: i, p });
  }
  return out;
}

/** Noktanın AB doğru parçasına uzaklığı ve parça üzerindeki oranı (0–1). */
function segment(a: P, b: P, p: P): { d: number; u: number } {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const len2 = vx * vx + vy * vy || 1e-9;
  const u = ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / len2;
  const cu = u < 0 ? 0 : u > 1 ? 1 : u;
  return { d: Math.hypot(a[0] + cu * vx - p[0], a[1] + cu * vy - p[1]), u };
}

/** P noktası ABC üçgeninin içinde mi. */
function inTriangle(p: P, a: P, b: P, c: P): boolean {
  const s = (p1: P, p2: P, p3: P) =>
    (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1]);
  const d1 = s(p, a, b);
  const d2 = s(p, b, c);
  const d3 = s(p, c, a);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

function frameAt(frames: PositionFrame[], t: number): PositionFrame | null {
  if (frames.length === 0) return null;
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid]!.t < t) lo = mid + 1;
    else hi = mid;
  }
  const a = frames[lo]!;
  const b = frames[lo - 1];
  return b && Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a;
}

/** Ekrandaki top ile motorun topu arasında kabul edilen en büyük fark (m). */
const CLEAN = 8;

/** Oyunu durduran olaylar: sonraki kararda top yerine taşınıyor olabilir. */
const DEAD = new Set<string>([
  "goal",
  "goalKick",
  "corner",
  "throwIn",
  "freeKick",
  "kickoff",
  "offside",
  "penalty",
  "halfTime",
  "foul",
  "injury",
  "substitution",
  "yellowCard",
  "redCard",
  "save",
  "miss",
]);

// --- Kategoriler ---

interface Example {
  seed: string;
  minute: number;
  side: Side;
  slot: number;
  ball: P;
  to?: P;
  note: string;
  score: number;
}

interface Category {
  key: string;
  title: string;
  /** Payda: hangi durumların içinden sayıldığı (yüzde için). */
  base: string;
  /** Gerçek futbolda yaklaşık değer (metin) ve kıyas için sayı (yüzde ya da maç başına). */
  real: string;
  realValue: number;
  realUnit: "pct" | "perMatch";
  count: number;
  denominator: number;
  examples: Example[];
}

const CATS: Category[] = [
  {
    key: "drift",
    title: "Görüntü kayması: ekrandaki top motorun topundan >15 m uzakta",
    base: "açık oyundaki kararlar (duran toptan hemen sonrakiler hariç)",
    real: "%0 (gerçekte tek top vardır)",
    realValue: 0,
    realUnit: "pct",
    count: 0,
    denominator: 0,
    examples: [],
  },
  {
    key: "boxNoShot",
    title: "Ceza sahasında boşta, kaleye yakın: şut yerine geri / dışarı pas",
    base: "ceza sahası içinde, kaleye ≤14 m, en yakın rakip ≥3 m olan kararlar",
    real: "~%10–15 (bu durumda gerçek oyuncu çoğunlukla şut çeker: ~%55–65)",
    realValue: 12,
    realUnit: "pct",
    count: 0,
    denominator: 0,
    examples: [],
  },
  {
    key: "oneOnOneNoShot",
    title: "Önünde yalnızca kaleci var: şut yerine pas / çalım",
    // Dar açı (kanattan orta / geri çevrim doğru seçim) ve ceza sahası dışı (topu sürmek doğal)
    // sayılmaz: 0.48.1'de bu ikisi kategorinin yarısından çoğuydu.
    base: "ceza sahasında, kalenin önünde (orta çizgiden ≤12 m yana), top ile kale arasında kaleci dışında rakip yok",
    real: "~%20–25 (ceza sahasının ortasında önü açık oyuncu ~%75–80 şut çeker)",
    realValue: 22,
    realUnit: "pct",
    count: 0,
    denominator: 0,
    examples: [],
  },
  {
    key: "backPassChain",
    title: "Rakip yarı sahada ileri seçenek varken üst üste 3+ geri pas",
    base: "rakip yarı sahadaki geri pas zincirleri (≥3), iki takım toplamı",
    real: "~2–4 maç başına (kaba tahmin; rakip yarıda pasların ~%20–25'i geriye)",
    realValue: 3,
    realUnit: "perMatch",
    count: 0,
    denominator: 0,
    examples: [],
  },
  {
    key: "ownBoxRisk",
    title: "Kendi ceza sahasında riskli oyun (çalım ya da top kaybı)",
    base: "kendi ceza sahasında kaleci dışı oyuncunun kararları",
    real: "~1–2 maç başına (iki takım; kendi ceza sahasında top kaybı)",
    realValue: 1.5,
    realUnit: "perMatch",
    count: 0,
    denominator: 0,
    examples: [],
  },
  {
    key: "carryBackward",
    title: "Topu kendi kalesine doğru taşıma (çalımda ≥5 m geri)",
    base: "başarılı çalım / top sürme kararları",
    real: "~%2–5 (top sürmenin büyük çoğunluğu ileri ya da yana)",
    realValue: 3,
    realUnit: "pct",
    count: 0,
    denominator: 0,
    examples: [],
  },
  {
    key: "desperateShot",
    title: "Çok uzaktan umutsuz şut (>30 m)",
    base: "açık oyunda seçilen şutlar",
    real: "~%3–5 şutların (≈0,8 maç başına)",
    realValue: 4,
    realUnit: "pct",
    count: 0,
    denominator: 0,
    examples: [],
  },
  {
    key: "farShortPass",
    title: "Kısa pasta alıcı >40 m uzakta (sahanın öbür ucuna kısa pas)",
    base: "tutan kısa paslar",
    real: "~%1–2 (40 m üstü top gerçekte uzun top / çapraz top olur, kısa pas değil)",
    realValue: 1.5,
    realUnit: "pct",
    count: 0,
    denominator: 0,
    examples: [],
  },
  {
    key: "throughOpponent",
    title: "Tutan pasın çizgisinde rakip var (rakibin içinden geçen pas)",
    base: "tutan kısa paslar",
    real: "~%0–1 (rakibin 1,2 m yakınından geçen yerden pas gerçekte çoğunlukla kesilir)",
    realValue: 0.5,
    realUnit: "pct",
    count: 0,
    denominator: 0,
    examples: [],
  },
];
const cat = (key: string) => CATS.find((c) => c.key === key)!;

function add(c: Category, e: Example) {
  c.count++;
  c.examples.push(e);
  c.examples.sort((a, b) => b.score - a.score);
  if (c.examples.length > exampleCount) c.examples.length = exampleCount;
}

/** Karne: gerçek lig ortalamaları (iki takım toplamı, maç başına). */
const card = {
  matches: 0,
  goals: 0,
  shots: 0,
  onTarget: 0,
  boxShots: 0,
  passes: 0,
  passesOk: 0,
  crosses: 0,
  dribbles: 0,
  boxEntries: 0,
  oppHalfPasses: 0,
  oppHalfBackPasses: 0,
  decisions: 0,
  cleanDecisions: 0,
  /** Karar anındaki bölgeye göre aksiyon dağılımı (motorun 15 bölgesinden ceza sahası). */
  boxActions: { pass: 0, longBall: 0, dribble: 0, cross: 0, shot: 0 } as Record<string, number>,
  boxShotProb: 0,
  boxDecisions: 0,
  boxPassOut: 0,
  boxPasses: 0,
  q2: 0,
  q2Shot: 0,
};

const pct = (a: number, b: number) => (b > 0 ? (100 * a) / b : 0);
const fmt = (p: P) => `(${p[0].toFixed(1)}, ${p[1].toFixed(1)})`;

function audit(seed: string, r: MatchResult, decisions: DecisionRecord[]) {
  card.matches++;
  card.goals += r.score.home + r.score.away;
  const ev = r.events;
  for (let i = 0; i < ev.length; i++) {
    const e = ev[i]!;
    if (e.type === "shot" && e.side) {
      card.shots++;
      const next = ev[i + 1];
      if (next && (next.type === "save" || next.type === "goal" || next.type === "keeperError"))
        card.onTarget++;
      if (inOppBox(e.side, m(e.snapshot.ball))) card.boxShots++;
    }
  }
  card.decisions += decisions.length;

  const chain: Record<Side, { n: number; first: DecisionRecord | null; free: boolean }> = {
    home: { n: 0, first: null, free: false },
    away: { n: 0, first: null, free: false },
  };
  const closeChain = (s: Side) => {
    const ch = chain[s];
    if (ch.n >= 3 && ch.free && ch.first) {
      const b = m(ch.first.ball);
      add(cat("backPassChain"), {
        seed,
        minute: ch.first.minute,
        side: s,
        slot: ch.first.slot,
        ball: b,
        note: `${ch.n} geri pas üst üste, ileride boşta arkadaş vardı`,
        score: ch.n,
      });
    }
    if (ch.n >= 3) cat("backPassChain").denominator++;
    chain[s] = { n: 0, first: null, free: false };
  };

  /** Önceki adımın sonucu (kayma örneklerinde neden). */
  let prevOutcome = "başlama";
  let prevDead = true;
  for (const d of decisions) {
    const s = d.side;
    const wasDead = prevDead;
    const cause = prevOutcome;
    prevDead = d.after.events.some((e) => DEAD.has(e));
    prevOutcome = `${d.action} → ${d.after.events.filter((e) => e !== d.action).join("+") || "devam"}`;
    const f = frameAt(r.frames, d.t);
    if (!f) continue;
    // Ekranda görünen yer (konum kaydı): izleyicinin gördüğü. Motorun hesapladığı yer ayrıca.
    const ball = m(f.ball);
    const fa = frameAt(r.frames, d.after.t);
    const after = fa ? m(fa.ball) : m(d.after.ball);
    const engineBall = m(d.ball);
    const opps = players(f, other(s));
    const mates = players(f, s);
    const nearestOpp = Math.min(...opps.map((o) => dist(o.p, ball)));
    const passed = d.action === "pass" && d.after.events.includes("pass");
    const okPass = passed && d.after.kept && d.after.slot !== d.slot;
    const base = { seed, minute: d.minute, side: s, slot: d.slot, ball };

    // 0. Görüntü kayması: ekrandaki top motorun topundan uzakta.
    // Duran toptan hemen sonra top yerine taşınırken fark doğaldır: sayılmaz.
    if (!wasDead) {
      const c = cat("drift");
      c.denominator++;
      const gap = dist(ball, engineBall);
      if (gap > 15) {
        add(c, {
          ...base,
          to: engineBall,
          note: `${d.action}; ekranda top motorun yerinden ${gap.toFixed(0)} m uzakta (→ motorun yeri); önceki adım: ${cause}`,
          score: gap,
        });
      }
    }

    // Karne sayımları.
    if (d.action === "pass") {
      card.passes++;
      if (okPass) card.passesOk++;
    }
    if (d.action === "cross") card.crosses++;
    if (d.action === "dribble") card.dribbles++;
    if (okPass && !inOppBox(s, ball) && inOppBox(s, after)) card.boxEntries++;
    if (d.zone.band === 4 && d.zone.lane === 1) {
      card.boxDecisions++;
      card.boxActions[d.action]!++;
      card.boxShotProb += d.probs.shot;
      if (d.action === "pass") {
        card.boxPasses++;
        if (d.after.zone.band < 4 || !d.after.kept)
          card.boxPassOut += d.after.zone.band < 4 ? 1 : 0;
      }
    }
    if (d.quality === 2) {
      card.q2++;
      if (d.action === "shot") card.q2Shot++;
    }

    // Aşağıdaki karar kategorileri yalnızca ekrandaki topun motorun topuyla örtüştüğü anlarda
    // sayılır (karar anında ve adım sonunda ≤8 m): kayma ayrı bir kategori.
    const clean = dist(ball, engineBall) <= CLEAN && (!fa || dist(after, m(d.after.ball)) <= CLEAN);
    card.cleanDecisions += clean ? 1 : 0;
    if (!clean) {
      closeChain(s);
      continue;
    }

    // 1. Ceza sahasında boşta ve kaleye yakın.
    const goalDist = toGoal(s, ball);
    if (d.slot !== 0 && inOppBox(s, ball) && goalDist <= 14 && nearestOpp >= 3) {
      const c = cat("boxNoShot");
      c.denominator++;
      if (passed && (!inOppBox(s, after) || toGoal(s, after) > goalDist + 3)) {
        add(c, {
          ...base,
          to: after,
          note: `kaleye ${goalDist.toFixed(1)} m, en yakın rakip ${nearestOpp.toFixed(1)} m; şut olasılığı %${(100 * d.probs.shot).toFixed(0)}, pas %${(100 * d.probs.pass).toFixed(0)}`,
          score: 14 - goalDist + Math.min(nearestOpp, 8),
        });
      }
    }

    // 2. Önünde yalnızca kaleci.
    if (d.slot !== 0 && inOppBox(s, ball) && Math.abs(ball[1] - MID_Y) <= 12) {
      const gx = goalX(s);
      const postA: P = [gx, MID_Y - 4.66];
      const postB: P = [gx, MID_Y + 4.66];
      const blocked = opps.some(
        (o) =>
          o.slot !== 0 &&
          (inTriangle(o.p, ball, postA, postB) ||
            segment(ball, [gx, MID_Y], o.p).d < 1.5 ||
            dist(o.p, ball) < 2),
      );
      if (!blocked) {
        const c = cat("oneOnOneNoShot");
        c.denominator++;
        if (d.action !== "shot") {
          add(c, {
            ...base,
            to: after,
            note: `${d.action}; kaleye ${goalDist.toFixed(1)} m, kalite ${d.quality}, şut olasılığı %${(100 * d.probs.shot).toFixed(0)}`,
            score: 20 - goalDist + (d.action === "pass" ? 2 : 0),
          });
        }
      }
    }

    // 3. Rakip yarıda geri pas zinciri.
    const fwd = advance(s, after) - advance(s, ball);
    if (okPass && advance(s, ball) > L / 2) {
      card.oppHalfPasses++;
      if (fwd <= -5) {
        card.oppHalfBackPasses++;
        const ch = chain[s];
        if (ch.n === 0) ch.first = d;
        ch.n++;
        const freeAhead = mates.some(
          (t) =>
            t.slot !== d.slot &&
            advance(s, t.p) >= advance(s, ball) + 8 &&
            Math.min(...opps.map((o) => dist(o.p, t.p))) >= 4,
        );
        if (freeAhead) ch.free = true;
      } else closeChain(s);
    } else if (d.action !== "pass" || !d.after.kept || advance(s, ball) <= L / 2) {
      closeChain(s);
    }
    if (!d.after.kept) closeChain(s);

    // 4. Kendi ceza sahasında riskli oyun.
    if (d.slot !== 0 && inOwnBox(s, ball)) {
      const c = cat("ownBoxRisk");
      c.denominator++;
      const lost = !d.after.kept && !d.after.events.includes("shot");
      if (d.action === "dribble" || (lost && d.action !== "longBall")) {
        add(c, {
          ...base,
          to: after,
          note: `${d.action}${lost ? ", top kaybı" : ""}; en yakın rakip ${nearestOpp.toFixed(1)} m`,
          score: (lost ? 5 : 0) + (5 - Math.min(nearestOpp, 5)),
        });
      }
    }

    // 5. Kendi kalesine doğru taşıma.
    if (d.action === "dribble" && d.after.kept && d.after.slot === d.slot) {
      const c = cat("carryBackward");
      c.denominator++;
      if (fwd <= -5) {
        add(c, {
          ...base,
          to: after,
          note: `${(-fwd).toFixed(1)} m geri`,
          score: -fwd,
        });
      }
    }

    // 6. Umutsuz şut.
    if (d.action === "shot") {
      const k = d.after.events.indexOf("shot");
      const shotEv = k >= 0 ? r.events[d.after.firstEvent + k] : undefined;
      if (shotEv) {
        const at = m(shotEv.snapshot.ball);
        const shotDist = toGoal(s, at);
        const c = cat("desperateShot");
        c.denominator++;
        if (shotDist > 30) {
          add(c, {
            ...base,
            ball: at,
            note: `kaleye ${shotDist.toFixed(1)} m (motor bölgesi bant ${d.zone.band}, koridor ${d.zone.lane}), şut olasılığı %${(100 * d.probs.shot).toFixed(1)}`,
            score: shotDist,
          });
        }
      }
    }

    // 7. İmkânsız pas: alıcı çok uzakta ya da arada rakip.
    if (okPass) {
      const len = dist(ball, after);
      const far = cat("farShortPass");
      far.denominator++;
      if (len > 40)
        add(far, { ...base, to: after, note: `kısa pas ${len.toFixed(0)} m`, score: len });
      const thr = cat("throughOpponent");
      thr.denominator++;
      let best: { d: number } | null = null;
      for (const o of opps) {
        const sg = segment(ball, after, o.p);
        if (sg.u > 0.2 && sg.u < 0.8 && sg.d < 1.2 && (!best || sg.d < best.d)) best = sg;
      }
      if (best && len >= 8) {
        add(thr, {
          ...base,
          to: after,
          note: `pas ${len.toFixed(0)} m, rakip pas çizgisine ${best.d.toFixed(1)} m`,
          score: len / 10 + (1.2 - best.d) * 5,
        });
      }
    }
  }
  closeChain("home");
  closeChain("away");
}

// --- Çalıştır ---

const teams = makeBalancedTeams(values.seed!, teamCount);
for (let i = 0; i < matchCount; i++) {
  const h = i % teamCount;
  const a = (h + 1 + (Math.floor(i / teamCount) % (teamCount - 1))) % teamCount;
  const seed = `${values.seed}:${i}`;
  const { result, decisions } = recordDecisions(() => simulateMatch(teams[h]!, teams[a]!, seed));
  audit(seed, result, decisions);
}

const n = card.matches;
const rows = CATS.map((c) => {
  const perMatch = c.count / n;
  const share = pct(c.count, c.denominator);
  const value = c.realUnit === "pct" ? share : perMatch;
  return {
    key: c.key,
    title: c.title,
    base: c.base,
    count: c.count,
    denominator: c.denominator,
    perMatch,
    share,
    real: c.real,
    realValue: c.realValue,
    /** Gerçeğe oran (1 = aynı). */
    ratio: c.realValue > 0 ? value / c.realValue : 0,
    examples: c.examples,
  };
});

const karne = {
  goals: card.goals / n,
  shots: card.shots / n,
  onTarget: card.onTarget / n,
  boxShotShare: pct(card.boxShots, card.shots),
  passes: card.passes / n,
  passAccuracy: pct(card.passesOk, card.passes),
  crosses: card.crosses / n,
  dribbles: card.dribbles / n,
  boxEntries: card.boxEntries / n,
  oppHalfBackShare: pct(card.oppHalfBackPasses, card.oppHalfPasses),
  decisionsPerMatch: card.decisions / n,
  cleanShare: pct(card.cleanDecisions, card.decisions),
  box: {
    decisionsPerMatch: card.boxDecisions / n,
    actions: Object.fromEntries(
      Object.entries(card.boxActions).map(([k, v]) => [k, pct(v, card.boxDecisions)]),
    ),
    meanShotProb: pct(card.boxShotProb, card.boxDecisions),
    passOutShare: pct(card.boxPassOut, card.boxPasses),
  },
  clearChanceShotShare: pct(card.q2Shot, card.q2),
};

if (values.json) {
  console.log(JSON.stringify({ matches: n, karne, categories: rows }, null, 2));
} else {
  console.log(`Şüpheli an avcısı — ${n} maç, seed "${values.seed}"\n`);
  console.log(
    "Kategori                                                     maç başı    yüzde   gerçek            oran",
  );
  for (const r of rows) {
    const unit = CATS.find((c) => c.key === r.key)!.realUnit;
    console.log(
      `${r.title.slice(0, 60).padEnd(60)} ${r.perMatch.toFixed(2).padStart(8)} ${r.share.toFixed(1).padStart(7)}%   ${(unit === "pct" ? `~%${r.realValue}` : `~${r.realValue}/maç`).padEnd(14)} ${r.realValue > 0 ? `×${r.ratio.toFixed(1)}` : "—"}`,
    );
  }
  console.log(
    `\nKarar kategorileri yalnızca ekrandaki top motorun topuyla örtüşürken (≤${CLEAN} m) sayıldı: kararların %${karne.cleanShare.toFixed(0)}'i.`,
  );
  console.log("\nKarne (iki takım, maç başına) — gerçek lig ortalaması parantezde");
  console.log(
    `  gol ${karne.goals.toFixed(2)} (~2,7) · şut ${karne.shots.toFixed(1)} (~25) · isabetli ${karne.onTarget.toFixed(1)} (~8,5) · ceza sahası şut payı %${karne.boxShotShare.toFixed(0)} (~%62)`,
  );
  console.log(
    `  pas ${karne.passes.toFixed(0)} (~850–950) · isabet %${karne.passAccuracy.toFixed(0)} (~%80–83) · orta ${karne.crosses.toFixed(1)} (~35) · çalım ${karne.dribbles.toFixed(1)} (~35) · ceza sahasına pasla giriş ${karne.boxEntries.toFixed(1)}`,
  );
  console.log(
    `  rakip yarıda geri pas payı %${karne.oppHalfBackShare.toFixed(0)} (~%20–25) · net pozisyonda (kalite 2) şut %${karne.clearChanceShotShare.toFixed(0)}`,
  );
  console.log(
    `  motorun ceza sahası bölgesinde (bant 4 orta) karar: ${karne.box.decisionsPerMatch.toFixed(1)}/maç; ` +
      Object.entries(karne.box.actions)
        .map(([k, v]) => `${k} %${v.toFixed(0)}`)
        .join(", ") +
      `; pasların %${karne.box.passOutShare.toFixed(0)}'i ceza sahası dışına`,
  );
  for (const r of rows) {
    console.log(`\n■ ${r.title}\n  payda: ${r.base} (${r.denominator}); gerçek: ${r.real}`);
    for (const e of r.examples) {
      console.log(
        `  - seed ${e.seed}, ${e.minute}. dk, ${e.side} #${e.slot}, top ${fmt(e.ball)}${e.to ? ` → ${fmt(e.to)}` : ""}: ${e.note}`,
      );
    }
  }
}
