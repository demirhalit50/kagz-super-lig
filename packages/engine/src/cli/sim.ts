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
  const key = `${r.score.home}-${r.score.away}`;
  scorelines.set(key, (scorelines.get(key) ?? 0) + 1);
  goalsPerMatch.set(total, (goalsPerMatch.get(total) ?? 0) + 1);
}

const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
const pct = (n: number) => (100 * n) / matchCount;
const report = {
  matches: matchCount,
  avgGoals: goals / matchCount,
  drawRate: pct(draws),
  homeWinRate: pct(homeWins),
  awayWinRate: pct(awayWins),
  avgShots: shots / matchCount,
  avgXg: xg / matchCount,
  avgHomePossession: homePossession / matchCount,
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
  console.log(`Ev topa sahip olma : %${f(report.avgHomePossession, 1)}`);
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
