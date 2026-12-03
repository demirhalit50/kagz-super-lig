import type { Score, Side } from "@kagz/shared";
import type { MatchContext } from "./context";
import { shotOutcome, shotXg } from "./modifiers";
import { chosenTaker, type TeamState } from "./team";
import type { Zone } from "./zones";

/**
 * Penaltı atışları (GAME_DESIGN › Lig kupası: uzatmadan sonra eşitlik sürerse). Her takım sırayla
 * 5 atış kullanır; biri yetişemeyecek duruma gelince biter, eşitse tek tek devam eder. Atışın gol
 * olma olasılığı maçtaki penaltıyla aynı modelden gelir: atanın bitiriciliği ve soğukkanlılığı,
 * kalecinin özellikleri; yorgunluk etkin özelliklerden. Ev sahibi avantajı yoktur.
 */
export interface ShootoutKick {
  side: Side;
  playerId: string;
  scored: boolean;
}

const BOX: Zone = { band: 4, lane: 1 };
const ROUNDS = 5;
/** Ani ölümün üst sınırı (pratikte hiç ulaşılmaz; sonsuz döngüye karşı). */
const MAX_KICKS = 60;

/**
 * Atış sırası: sahadaki (atılmamış, sakat olmayan) oyuncular penaltı becerisine göre, kaleci sonda.
 * Taktikte seçilen penaltıcı sahadaysa ilk o atar (paket 2).
 */
function takers(team: TeamState): number[] {
  const skill = (i: number) =>
    3 * team.attrs[i]!.technical.shooting + 2 * team.attrs[i]!.mental.composure;
  const available = team.players.map((_, i) => i).filter((i) => team.sentOffAt[i] === Infinity);
  const fit = available.filter((i) => !team.injured[i]);
  const pool = fit.length > 0 ? fit : available;
  const chosen = chosenTaker(team, team.takers.penalty);
  const first = chosen > 0 && pool.includes(chosen) ? [chosen] : [];
  return [
    ...first,
    ...pool.filter((i) => i !== 0 && i !== chosen).sort((a, b) => skill(b) - skill(a) || a - b),
    ...pool.filter((i) => i === 0),
  ];
}

function kickChance(c: MatchContext, kicker: TeamState, slot: number, keeper: TeamState): number {
  const shooter = kicker.attrs[slot]!;
  const xg = shotXg({
    kind: "penalty",
    zone: BOX,
    quality: 0,
    shooter,
    defPositioning: 10,
    xgMultiplier: c.cfg.xgMultiplier,
    geometry: 1,
  });
  return shotOutcome({
    xg,
    kind: "penalty",
    zone: BOX,
    shooter,
    defPositioning: 10,
    keeper: keeper.attrs[0]!.goalkeeping,
    homeOdds: 1,
  }).goal;
}

export function penaltyShootout(c: MatchContext): { score: Score; kicks: ShootoutKick[] } {
  const score: Score = { home: 0, away: 0 };
  const taken: Score = { home: 0, away: 0 };
  const kicks: ShootoutKick[] = [];
  const order = { home: takers(c.teams.home), away: takers(c.teams.away) };
  const first: Side = c.rng.chance(0.5) ? "home" : "away";
  const second: Side = first === "home" ? "away" : "home";

  const kick = (side: Side) => {
    const team = c.teams[side];
    const opponent = c.teams[side === "home" ? "away" : "home"];
    const list = order[side];
    const slot = list[taken[side] % list.length]!;
    const scored = c.rng.chance(kickChance(c, team, slot, opponent));
    taken[side]++;
    if (scored) score[side]++;
    kicks.push({ side, playerId: team.players[slot]!.id, scored });
  };
  /** İlk 5 atışta: kalan atışlarla bile yetişemeyecek taraf varsa biter. */
  const decided = () => {
    const left = (s: Side) => Math.max(0, ROUNDS - taken[s]);
    return score.home + left("home") < score.away || score.away + left("away") < score.home;
  };

  for (let r = 0; r < ROUNDS; r++) {
    kick(first);
    if (decided()) break;
    kick(second);
    if (decided()) break;
  }
  while (score.home === score.away && kicks.length < MAX_KICKS) {
    kick(first);
    kick(second);
  }
  return { score, kicks };
}
