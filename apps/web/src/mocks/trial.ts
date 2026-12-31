import {
  Rng,
  generateBalancedSquads,
  autoPickTactic,
  simulateMatch,
  type EngineTeam,
} from "@kagz/engine";

import type { Side, MatchEvent, TeamInstructions } from "@kagz/shared";
type PreviousVersion = "classic" | "v53" | "v54" | "v55" | "v56" | "v57";
export type TrialVersion = PreviousVersion | "v58" | "v59" | "v60";
export type TrialPlan = "balanced" | "press" | "wings" | "direct";
const plans: Record<TrialPlan, [Partial<TeamInstructions>, Partial<TeamInstructions>]> = {
  balanced: [{}, {}],
  press: [
    {
      passingStyle: 1,
      buildUp: "short",
      transition: "hold",
      fullBackRuns: "underlap",
      finalThird: "throughBall",
      tempo: 4,
    },
    { pressing: 5, defensiveLine: 4, pressDirection: "inside", onLoss: "press", offsideTrap: true },
  ],
  wings: [
    {
      width: 5,
      fullBackRuns: "overlap",
      crossType: "early",
      finalThird: "cross",
      dribbling: "free",
    },
    {
      width: 4,
      fullBackRuns: "overlap",
      crossType: "lowCross",
      finalThird: "cross",
      crossDefense: "block",
    },
  ],
  direct: [
    { tempo: 5, shooting: "early", transition: "direct", dribbling: "free" },
    {
      defensiveLine: 2,
      pressing: 2,
      defensiveWidth: "narrow",
      onLoss: "regroup",
      transition: "direct",
      passingStyle: 4,
    },
  ],
};

// Sadece ilk yarıdaki pozisyonlardan iki takım için bağımsız talimat çıkar.
export function halfPlan(events: readonly MatchEvent[], side: Side, base: TeamInstructions) {
  let passes = 0,
    shots = 0,
    crosses = 0,
    received = 0,
    xg = 0,
    conceded = 0,
    opponentCross = 0;
  for (const e of events) {
    if (e.type === "halfTime") break;
    if (!e.side) continue;
    if (e.side !== side) {
      if (e.type === "shot") conceded++;
      if (e.type === "cross") opponentCross++;
      continue;
    }
    if (e.type === "pass") passes++;
    if (e.type === "shot") {
      shots++;
      xg += e.xg ?? 0;
    }
    if (e.type === "cross") {
      crosses++;
      if (e.targetPlayerId) received++;
    }
  }
  const instructions = { ...base };
  const notes: string[] = [];
  if (passes > Math.max(100, shots * 32) || shots < 4) {
    instructions.shooting = "early";
    instructions.dribbling = "free";
    instructions.tempo = Math.max(4, base.tempo);
    instructions.fullBackRuns = "overlap";
    notes.push("Boşlukta hızlan, şutu erken dene");
  } else if (shots >= 6 && xg < shots * 0.065) {
    instructions.shooting = "patient";
    instructions.finalThird = "workIntoBox";
    notes.push("Ceza alanında ekstra pas ara");
  }
  if (crosses >= 6 && received * 3 < crosses) {
    instructions.crossType = base.crossType === "lowCross" ? "byline" : "lowCross";
    instructions.fullBackRuns = "overlap";
    notes.push(instructions.crossType === "byline" ? "Çizgiye in" : "Yerden kes");
  }
  if (opponentCross >= 10) {
    instructions.crossDefense = "block";
    instructions.defensiveWidth = "wide";
    notes.push("Ortayı kaynağında kes");
  } else if (conceded >= 8) {
    instructions.defensiveWidth = "narrow";
    instructions.onLoss = "regroup";
    notes.push("Merkezi daralt");
  }
  return { instructions, notes };
}

// İki sentetik kadro ve sabit tohum. Lig, kullanıcı ve fikstür verisi okunmaz.
export function trialByVersion(version: TrialVersion, plan: TrialPlan) {
  const dynamics = version === "v58" || version === "v59" || version === "v60";
  const contact = version === "v56" || version === "v57" || dynamics;
  return trialMatch(
    version !== "classic",
    plan,
    version === "v54" || version === "v55" || contact,
    version === "v55" || contact,
    contact,
    version === "v57" || dynamics,
    dynamics,
    version === "v60",
  );
}

export function trialMatch(
  tactical = false,
  plan: TrialPlan = "balanced",
  finishing = tactical,
  shotControl = false,
  contact = false,
  balance = false,
  dynamics = false,
  cover = false,
) {
  const squads = generateBalancedSquads(new Rng("kagz-tv-squads-01"), 2);
  function team(i: number, name: string): EngineTeam {
    const players = squads[i]!.map((p, j) => ({
      id: "trial-" + i + "-" + j,
      name: p.firstName + " " + p.lastName,
      shirtNumber: j + 1,
      position: p.position,
      age: p.age,
      attributes: p.attributes,
      currentAbility: p.currentAbility,
    }));
    const tactic = autoPickTactic(players);
    tactic.instructions = { ...tactic.instructions, ...plans[plan][i] };
    return { meta: { id: "trial-" + i, name }, players, tactic };
  }
  const home = team(0, "Boğaz FK"),
    away = team(1, "Anadolu SK");
  const cfg = {
    substitutions: true,
    tacticalMovement: tactical,
    trialFinishing: tactical && finishing,
    ...(tactical && shotControl ? { trialShotControl: true } : {}),
    ...(tactical && shotControl && contact ? { trialContact: true } : {}),
    ...(balance && contact ? { trialBalance: true } : {}),
    ...(balance && contact && dynamics ? { trialDynamics: true } : {}),
    ...(balance && contact && dynamics && cover ? { trialCover: true } : {}),
  };
  const seed = "kagz-tv-match-01";
  const baseline = simulateMatch(home, away, seed, cfg);
  const adjustments: string[] = [];
  if (!tactical) return { ...baseline, adjustments };
  const orders = (["home", "away"] as const).flatMap((side) => {
    const current = side === "home" ? home : away;
    const { instructions, notes } = halfPlan(baseline.events, side, current.tactic.instructions);
    if (!notes.length) return [];
    adjustments.push(current.meta!.name + " · " + notes.join(" · "));
    return [{ side, minute: 45, change: { instructions } }];
  });
  const match = orders.length ? simulateMatch(home, away, seed, cfg, orders) : baseline;
  return { ...match, adjustments };
}
