/**
 * Toplu maç simülasyonu ve denge raporu.
 *
 *   pnpm --filter @kagz/engine sim --matches 10000 [--sets 4] [--teams 12] [--seed denge] [--json]
 *   pnpm --filter @kagz/engine sim --league mixed --matches 10000   farklı güçte takımlar (botlar gibi)
 *   pnpm --filter @kagz/engine sim --archetypes --matches 12000 [--strength 1]   taktik tipleri tablosu
 *   --decision-lab: çevrimdışı deney. Ofsayt için tam konum hesabı yapar, daha yavaştır.
 *   --no-subs: oyuncu değişikliği kapalı (varsayılan açık; sunucu gerçek maçlarda açar)
 *
 * Dengeli lig (`--league balanced`, varsayılan): maçlar `--sets` kadar farklı başlangıç ligine
 * (gerçek ligin başlangıç kadroları) bölünür; tek bir setin kadro şansı (ör. kalecilerin ortalaması)
 * sonucu belirlemesin.
 */
import { parseArgs } from "node:util";
import type { TeamInstructions } from "@kagz/shared";
import { startingElevenStrength } from "../generator";
import { simulateMatch as standard, simulateTacticalMatch } from "../simulate";
import {
  makeBalancedTeams,
  makeStartingTeams,
  relabel,
  squadOfStrength,
  STARTING_SQUAD,
  toEngineTeam,
} from "../test-helpers";
import type { EngineTeam } from "../types";

const { values } = parseArgs({
  options: {
    matches: { type: "string", default: "1000" },
    teams: { type: "string", default: "12" },
    seed: { type: "string", default: "kagz-sim" },
    json: { type: "boolean", default: false },
    archetypes: { type: "boolean", default: false },
    "decision-lab": { type: "boolean", default: false },
    strength: { type: "string", default: "1" },
    subs: { type: "boolean", default: true },
    sets: { type: "string", default: "4" },
    league: { type: "string", default: "balanced" },
  },
  allowPositionals: true,
  allowNegative: true,
});

const simulateMatch = values["decision-lab"] ? simulateTacticalMatch : standard;
const matchCount = Number(values.matches);
const teamCount = values.league === "mixed" ? 12 : Number(values.teams);
if (!Number.isInteger(matchCount) || matchCount < 1)
  throw new Error("--matches pozitif tamsayı olmalı");
if (!Number.isInteger(teamCount) || teamCount < 2) throw new Error("--teams en az 2 olmalı");

const tacticStrength = Number(values.strength);
const setCount = Number(values.sets);
if (!Number.isInteger(setCount) || setCount < 1) throw new Error("--sets pozitif tamsayı olmalı");
if (values.league !== "balanced" && values.league !== "mixed") {
  throw new Error("--league balanced ya da mixed olmalı");
}

/** Örnek karışık lig: bot güç seviyeleri (GAME_DESIGN › Bot takımlar, ilk 11 ortalama MY). */
const MIXED_LEAGUE = [55, 62, 62, 68, 68, 68, 68, 68, 74, 74, 80, 80];

/**
 * Taktik tipleri tablosu (`--archetypes`): aynı kadro, yalnızca talimatlar farklı. Her tip diğer
 * her tiple evinde ve deplasmanda oynar. Amaç: hiçbir taktik herkese karşı üstün olmamalı
 * (GAME_DESIGN › Taktiklerin birbirini kesmesi: her taktiğin bir bedeli var).
 */
if (values.archetypes) {
  const B3: TeamInstructions = {
    mentality: 3,
    pressing: 3,
    defensiveLine: 3,
    tempo: 3,
    width: 3,
    passingStyle: 3,
  };
  const ARCHETYPES: [string, TeamInstructions][] = [
    ["Dengeli", B3],
    ["Pres + yüksek hat", { ...B3, pressing: 5, defensiveLine: 5, mentality: 4, tempo: 4 }],
    ["Derin blok + kontra", { ...B3, mentality: 1, defensiveLine: 1, pressing: 2, tempo: 4 }],
    ["Geniş + orta", { ...B3, width: 5, passingStyle: 4 }],
    ["Kısa pas hakimiyet", { ...B3, passingStyle: 1, tempo: 2, mentality: 4, pressing: 4 }],
    ["Direkt uzun top", { ...B3, passingStyle: 5, tempo: 5, defensiveLine: 2 }],
  ];
  const perPair = Math.max(
    1,
    Math.round(matchCount / (ARCHETYPES.length * (ARCHETYPES.length - 1))),
  );
  const base = makeBalancedTeams(values.seed!, 12)[5]!;
  const team = (i: number): EngineTeam => {
    const t = relabel(base, `a${i}`, ARCHETYPES[i]![0]);
    return { ...t, tactic: { ...t.tactic, instructions: ARCHETYPES[i]![1] } };
  };
  const n = ARCHETYPES.length;
  // pts[i][j]: i'nin j'ye karşı maç başı puanı (ev + deplasman).
  const pts = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const games = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  let goals = 0;
  let played = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      for (let m = 0; m < perPair; m++) {
        const r = simulateMatch(team(i), team(j), `${values.seed}:arch:${i}:${j}:${m}`, {
          recordFrames: false,
          tacticStrength,
          substitutions: values.subs,
        });
        const [hp, ap] =
          r.score.home > r.score.away ? [3, 0] : r.score.home < r.score.away ? [0, 3] : [1, 1];
        pts[i]![j]! += hp;
        pts[j]![i]! += ap;
        games[i]![j]!++;
        games[j]![i]!++;
        goals += r.score.home + r.score.away;
        played++;
      }
    }
  }
  const avg = (i: number, j: number) => pts[i]![j]! / games[i]![j]!;
  const name = (i: number) => ARCHETYPES[i]![0].padEnd(20);
  console.log(
    `\nTaktik tipleri (aynı kadro, çift başına ${2 * perPair} maç, güç ${tacticStrength}, ort. gol ${(goals / played).toFixed(2)})`,
  );
  console.log(`Satır takımının sütun takımına karşı maç başı puanı (1,38 = eşit):\n`);
  console.log(
    " ".repeat(20) +
      ARCHETYPES.map((_, j) => `  ${String(j + 1).padStart(4)}`).join("") +
      "   ort.",
  );
  for (let i = 0; i < n; i++) {
    const row = ARCHETYPES.map((_, j) => (i === j ? "     -" : `  ${avg(i, j).toFixed(2)}`));
    const mean = ARCHETYPES.reduce((s, _, j) => (i === j ? s : s + avg(i, j)), 0) / (n - 1);
    console.log(
      `${String(i + 1)}. ${name(i).slice(0, 17).padEnd(17)}${row.join("")}   ${mean.toFixed(2)}`,
    );
  }
  console.log();
  for (let i = 0; i < n; i++) {
    let worst = -1;
    for (let j = 0; j < n; j++) if (j !== i && (worst < 0 || avg(i, j) < avg(i, worst))) worst = j;
    console.log(
      `${ARCHETYPES[i]![0]}: en zor rakibi ${ARCHETYPES[worst]![0]} (${avg(i, worst).toFixed(2)} puan/maç)`,
    );
  }
  process.exit(0);
}

/**
 * Takım setleri: dengeli ligde `--sets` kadar farklı set (güç farkı yok sayılır), karışık ligde
 * bot güçlerinde tek set (ilk 11 gücüyle).
 */
const leagues: { teams: EngineTeam[]; strengths: number[] }[] =
  values.league === "mixed"
    ? [
        (() => {
          const squads = MIXED_LEAGUE.map((target, i) =>
            // MY tabanı sunucudaki botlar gibi: min(60, güç − 2).
            squadOfStrength(`${values.seed}:mixed:${i}`, target, STARTING_SQUAD.config, {
              minAbility: Math.min(STARTING_SQUAD.minAbility, target - 2),
            }),
          );
          return {
            teams: squads.map((squad, i) => toEngineTeam(squad, `m${i + 1}`)),
            strengths: squads.map(startingElevenStrength),
          };
        })(),
      ]
    : Array.from({ length: setCount }, (_, k) => ({
        teams: makeStartingTeams(setCount === 1 ? values.seed! : `${values.seed}:${k}`, teamCount),
        strengths: new Array<number>(teamCount).fill(0),
      }));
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
/** Uzun taçtan gelen goller (uzun taç → şut → gol). */
let longThrowGoals = 0;
/** Eklenen süre (dakika): ilk yarı ve ikinci yarı toplamları, dağılımı. */
const addedMinutes = [0, 0];
const addedSpread = [new Map<number, number>(), new Map<number, number>()];
/** Olay türüne göre toplam ve başarılı (hedefi olan) sayılar. */
const eventCounts = new Map<string, { all: number; success: number }>();
const scorelines = new Map<string, number>();
const goalsPerMatch = new Map<number, number>();
/** Set başına gol ve beraberlik (dengeli ligde setler arası fark). */
const perSet = leagues.map(() => ({ n: 0, goals: 0, draws: 0 }));
/** Güç farkına göre güçlü takımın galibiyet / beraberlik / mağlubiyeti (karışık lig). */
const GAP_BUCKETS = ["0–2", "3–6", "7–12", "13+"] as const;
const gapBucket = (gap: number) => (gap < 2.5 ? 0 : gap < 6.5 ? 1 : gap < 12.5 ? 2 : 3);
const byGap = GAP_BUCKETS.map(() => ({ n: 0, win: 0, draw: 0, loss: 0, goals: 0 }));

for (let i = 0; i < matchCount; i++) {
  const set = i % leagues.length;
  const { teams, strengths } = leagues[set]!;
  const j = Math.floor(i / leagues.length);
  const h = j % teamCount;
  const a = (h + 1 + (Math.floor(j / teamCount) % (teamCount - 1))) % teamCount;
  const r = simulateMatch(teams[h]!, teams[a]!, `${values.seed}:${i}`, {
    recordFrames: false,
    tacticStrength,
    substitutions: values.subs,
  });
  const total = r.score.home + r.score.away;
  goals += total;
  if (r.score.home > r.score.away) homeWins++;
  else if (r.score.home === r.score.away) draws++;
  else awayWins++;
  perSet[set]!.n++;
  perSet[set]!.goals += total;
  if (r.score.home === r.score.away) perSet[set]!.draws++;
  const gap = strengths[h]! - strengths[a]!;
  const bucket = byGap[gapBucket(Math.abs(gap))]!;
  const strongMargin = gap >= 0 ? r.score.home - r.score.away : r.score.away - r.score.home;
  bucket.n++;
  bucket.goals += total;
  if (strongMargin > 0) bucket.win++;
  else if (strongMargin === 0) bucket.draw++;
  else bucket.loss++;
  shots += r.stats.shots.home + r.stats.shots.away;
  xg += r.stats.xg.home + r.stats.xg.away;
  homePossession += r.stats.possession.home;
  onTarget += r.stats.shotsOnTarget.home + r.stats.shotsOnTarget.away;
  fouls += r.stats.fouls.home + r.stats.fouls.away;
  corners += r.stats.corners.home + r.stats.corners.away;
  r.events.forEach((e, k) => {
    if (e.type === "goal" && r.events[k - 2]?.type === "longThrow") longThrowGoals++;
  });
  r.events
    .filter((e) => e.type === "addedTime")
    .forEach((e, half) => {
      if (half > 1) return;
      addedMinutes[half]! += e.added ?? 0;
      addedSpread[half]!.set(e.added ?? 0, (addedSpread[half]!.get(e.added ?? 0) ?? 0) + 1);
    });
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
    throwIns: perMatch(count("throwIn").all),
    goalKicks: perMatch(count("goalKick").all),
    offsides: perMatch(count("offside").all),
    addedFirstHalf: perMatch(addedMinutes[0]!),
    addedSecondHalf: perMatch(addedMinutes[1]!),
    longThrows: perMatch(count("longThrow").all),
    longThrowAccuracy: rate(count("longThrow")),
    longThrowGoals: perMatch(longThrowGoals),
    yellowCards: perMatch(count("yellowCard").all),
    redCards: perMatch(count("redCard").all),
    penalties: perMatch(count("penalty").all),
    ownGoals: perMatch(count("ownGoal").all),
    keeperErrors: perMatch(count("keeperError").all),
    injuries: perMatch(count("injury").all),
    substitutions: perMatch(count("substitution").all),
  },
  topScorelines: [...scorelines.entries()]
    .sort((x, y) => y[1] - x[1])
    .slice(0, 12)
    .map(([score, n]) => ({ score, pct: pct(n) })),
  goalsDistribution: [...goalsPerMatch.entries()]
    .sort((x, y) => x[0] - y[0])
    .map(([g, n]) => ({ goals: g, pct: pct(n) })),
  sets: perSet.map((p) => ({ avgGoals: p.goals / p.n, drawRate: (100 * p.draws) / p.n })),
  /** Güç farkına göre (ilk 11 MY farkı) güçlü takımın sonuçları; dengeli ligde çoğu 0–2. */
  byStrengthGap: GAP_BUCKETS.map((label, k) => ({
    gap: label,
    matches: byGap[k]!.n,
    win: byGap[k]!.n ? (100 * byGap[k]!.win) / byGap[k]!.n : 0,
    draw: byGap[k]!.n ? (100 * byGap[k]!.draw) / byGap[k]!.n : 0,
    loss: byGap[k]!.n ? (100 * byGap[k]!.loss) / byGap[k]!.n : 0,
    avgGoals: byGap[k]!.n ? byGap[k]!.goals / byGap[k]!.n : 0,
  })),
  msPerMatch: elapsedMs / matchCount,
};

if (values.json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const f = (n: number, d = 2) => n.toFixed(d);
  const league =
    values.league === "mixed"
      ? `karışık lig: ${MIXED_LEAGUE.join(", ")} MY`
      : `${leagues.length} başlangıç ligi × ${teamCount} takım`;
  const subs = values.subs ? "oyuncu değişikliği açık" : "oyuncu değişikliği kapalı";
  console.log(`\n${matchCount} maç simüle edildi (${league}, ${subs}, seed "${values.seed}")\n`);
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
  console.log(
    `  Faul             : ${f(ev.fouls, 1)}   Korner: ${f(ev.corners, 1)}   Ofsayt: ${f(ev.offsides, 2)}`,
  );
  console.log(
    `  Taç              : ${f(ev.throwIns, 1)}   Uzun taç: ${f(ev.longThrows, 2)} (kafaya %${f(ev.longThrowAccuracy, 1)}, gol ${f(ev.longThrowGoals, 3)})   Aut: ${f(ev.goalKicks, 1)}`,
  );
  console.log(`  Sarı / kırmızı   : ${f(ev.yellowCards, 2)} / ${f(ev.redCards, 3)}`);
  const spread = (half: number) =>
    [...addedSpread[half]!.entries()]
      .sort((x, y) => x[0] - y[0])
      .map(([m, n]) => `+${m} %${f(pct(n), 0)}`)
      .join(", ");
  console.log(
    `  Eklenen süre     : ilk yarı +${f(ev.addedFirstHalf, 2)} (${spread(0)})   ikinci yarı +${f(ev.addedSecondHalf, 2)} (${spread(1)})`,
  );
  console.log(
    `  Penaltı          : ${f(ev.penalties, 3)}   Kendi kalesine: ${f(ev.ownGoals, 3)}   Kaleci hatası: ${f(ev.keeperErrors, 3)}`,
  );
  console.log(
    `  Sakatlık         : ${f(ev.injuries, 3)}   Oyuncu değişikliği: ${f(ev.substitutions, 2)}`,
  );
  if (report.sets.length > 1) {
    console.log(`\nTakım setleri (gol / beraberlik):`);
    console.log(
      "  " + report.sets.map((x) => `${f(x.avgGoals)} / %${f(x.drawRate, 1)}`).join("   "),
    );
  }
  if (values.league === "mixed") {
    console.log(`\nGüç farkına göre (ilk 11 MY farkı) güçlü takım G / B / M ve gol:`);
    for (const g of report.byStrengthGap) {
      if (!g.matches) continue;
      console.log(
        `  ${g.gap.padEnd(6)} %${f(g.win, 0)} / %${f(g.draw, 0)} / %${f(g.loss, 0)}   gol ${f(g.avgGoals)}   (${g.matches} maç)`,
      );
    }
  }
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
