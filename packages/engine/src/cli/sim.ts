/**
 * Toplu maç simülasyonu ve denge raporu.
 *
 *   pnpm --filter @kagz/engine sim --matches 10000 [--teams 12] [--seed denge] [--json]
 */
import { parseArgs } from "node:util";
import { simulateMatch } from "../simulate";
import { makeBalancedTeams } from "../test-helpers";

const { values } = parseArgs({
  options: {
    matches: { type: "string", default: "1000" },
    teams: { type: "string", default: "12" },
    seed: { type: "string", default: "kagz-sim" },
    json: { type: "boolean", default: false },
  },
  allowPositionals: true,
});

const matchCount = Number(values.matches);
const teamCount = Number(values.teams);
if (!Number.isInteger(matchCount) || matchCount < 1)
  throw new Error("--matches pozitif tamsayı olmalı");
if (!Number.isInteger(teamCount) || teamCount < 2) throw new Error("--teams en az 2 olmalı");

const teams = makeBalancedTeams(values.seed!, teamCount);
const started = process.hrtime.bigint();

let goals = 0;
let homeWins = 0;
let draws = 0;
let awayWins = 0;
let shots = 0;
let xg = 0;
let homePossession = 0;
let onTarget = 0;
let fouls = 0;
let corners = 0;
/** Olay türüne göre toplam ve başarılı (hedefi olan) sayılar. */
const eventCounts = new Map<string, { all: number; success: number }>();
const scorelines = new Map<string, number>();
const goalsPerMatch = new Map<number, number>();

for (let i = 0; i < matchCount; i++) {
  const h = i % teamCount;
  const a = (h + 1 + (Math.floor(i / teamCount) % (teamCount - 1))) % teamCount;
  const r = simulateMatch(teams[h]!, teams[a]!, `${values.seed}:${i}`, { recordFrames: false });
  const total = r.score.home + r.score.away;
  goals += total;
  if (r.score.home > r.score.away) homeWins++;
  else if (r.score.home === r.score.away) draws++;
  else awayWins++;
  shots += r.stats.shots.home + r.stats.shots.away;
  xg += r.stats.xg.home + r.stats.xg.away;
  homePossession += r.stats.possession.home;
  onTarget += r.stats.shotsOnTarget.home + r.stats.shotsOnTarget.away;
  fouls += r.stats.fouls.home + r.stats.fouls.away;
  corners += r.stats.corners.home + r.stats.corners.away;
  for (const e of r.events) {
    const c = eventCounts.get(e.type) ?? { all: 0, success: 0 };
    c.all++;
    if (e.targetPlayerId) c.success++;
    eventCounts.set(e.type, c);
  }
  const key = `${r.score.home}-${r.score.away}`;
  scorelines.set(key, (scorelines.get(key) ?? 0) + 1);
  goalsPerMatch.set(total, (goalsPerMatch.get(total) ?? 0) + 1);
}

const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
const pct = (n: number) => (100 * n) / matchCount;
const count = (type: string) => eventCounts.get(type) ?? { all: 0, success: 0 };
const perMatch = (n: number) => n / matchCount;
const rate = (c: { all: number; success: number }) => (c.all ? (100 * c.success) / c.all : 0);
const report = {
  matches: matchCount,
  avgGoals: goals / matchCount,
  drawRate: pct(draws),
  homeWinRate: pct(homeWins),
  awayWinRate: pct(awayWins),
  avgShots: shots / matchCount,
  avgXg: xg / matchCount,
  avgHomePossession: homePossession / matchCount,
  shotsOnTargetRate: shots ? (100 * onTarget) / shots : 0,
  goalsPerXg: xg ? goals / xg : 0,
  /** Maç başına olay sayıları (iki takım toplamı). */
  events: {
    passes: perMatch(count("pass").all),
    passAccuracy: rate(count("pass")),
    longBalls: perMatch(count("longBall").all),
    longBallAccuracy: rate(count("longBall")),
    dribbles: perMatch(count("dribble").all),
    crosses: perMatch(count("cross").all),
    crossAccuracy: rate(count("cross")),
    tackles: perMatch(count("tackle").all),
    interceptions: perMatch(count("interception").all),
    fouls: perMatch(fouls),
    corners: perMatch(corners),
    yellowCards: perMatch(count("yellowCard").all),
    redCards: perMatch(count("redCard").all),
    penalties: perMatch(count("penalty").all),
    ownGoals: perMatch(count("ownGoal").all),
    keeperErrors: perMatch(count("keeperError").all),
    injuries: perMatch(count("injury").all),
  },
  topScorelines: [...scorelines.entries()]
    .sort((x, y) => y[1] - x[1])
    .slice(0, 12)
    .map(([score, n]) => ({ score, pct: pct(n) })),
  goalsDistribution: [...goalsPerMatch.entries()]
    .sort((x, y) => x[0] - y[0])
    .map(([g, n]) => ({ goals: g, pct: pct(n) })),
  msPerMatch: elapsedMs / matchCount,
};

if (values.json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const f = (n: number, d = 2) => n.toFixed(d);
  console.log(`\n${matchCount} maç simüle edildi (${teamCount} takım, seed "${values.seed}")\n`);
  console.log(`Ortalama gol       : ${f(report.avgGoals)}   (hedef 2,5–2,8)`);
  console.log(`Beraberlik oranı   : %${f(report.drawRate, 1)}   (hedef ~%25)`);
  console.log(
    `Ev / Ber. / Dep.   : %${f(report.homeWinRate, 1)} / %${f(report.drawRate, 1)} / %${f(report.awayWinRate, 1)}`,
  );
  console.log(`Ortalama şut       : ${f(report.avgShots, 1)}   xG: ${f(report.avgXg)}`);
  console.log(
    `İsabetli şut       : %${f(report.shotsOnTargetRate, 1)}   Gol / xG: ${f(report.goalsPerXg)}`,
  );
  console.log(`Ev topa sahip olma : %${f(report.avgHomePossession, 1)}`);
  const ev = report.events;
  console.log(`\nMaç başına olaylar (iki takım):`);
  console.log(`  Pas              : ${f(ev.passes, 0)}  (isabet %${f(ev.passAccuracy, 1)})`);
  console.log(`  Uzun top         : ${f(ev.longBalls, 0)}  (isabet %${f(ev.longBallAccuracy, 1)})`);
  console.log(`  Başarılı çalım   : ${f(ev.dribbles, 1)}`);
  console.log(`  Orta             : ${f(ev.crosses, 1)}  (isabet %${f(ev.crossAccuracy, 1)})`);
  console.log(`  Top kapma        : ${f(ev.tackles, 1)}   Araya girme: ${f(ev.interceptions, 1)}`);
  console.log(`  Faul             : ${f(ev.fouls, 1)}   Korner: ${f(ev.corners, 1)}`);
  console.log(`  Sarı / kırmızı   : ${f(ev.yellowCards, 2)} / ${f(ev.redCards, 3)}`);
  console.log(
    `  Penaltı          : ${f(ev.penalties, 3)}   Kendi kalesine: ${f(ev.ownGoals, 3)}   Kaleci hatası: ${f(ev.keeperErrors, 3)}`,
  );
  console.log(`  Sakatlık         : ${f(ev.injuries, 3)}`);
  console.log(`\nSkor dağılımı (en sık):`);
  for (const s of report.topScorelines) console.log(`  ${s.score.padEnd(5)} %${f(s.pct, 1)}`);
  console.log(`\nMaç başı gol:`);
  for (const g of report.goalsDistribution) {
    console.log(
      `  ${String(g.goals).padStart(2)} gol  ${"█".repeat(Math.round(g.pct))} %${f(g.pct, 1)}`,
    );
  }
  console.log(`\nSüre: ${f(elapsedMs / 1000, 1)} sn (${f(report.msPerMatch, 1)} ms/maç)\n`);
}
