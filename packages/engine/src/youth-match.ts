import type { Position } from "@kagz/shared";
import { Rng } from "./rng";

/**
 * Basit PAF maçı (GAME_DESIGN › PAF ligi): ayrıntılı simülasyon yapılmaz; iki kadronun gücünden
 * skor, gol atanlar ve oyuncu dakikaları hesaplanır. Saf ve deterministiktir: aynı kadrolar ve
 * tohum her zaman aynı sonucu verir.
 */
export interface YouthMatchPlayer {
  id: string;
  position: Position;
  currentAbility: number;
}

export interface YouthMatchTeam {
  /** İlk 11 (eksik olabilir: PAF'ı 11 kişi çıkaramayan takım eksik oynar). */
  starters: readonly YouthMatchPlayer[];
  bench: readonly YouthMatchPlayer[];
}

export interface YouthMatchRules {
  /** Eşit iki takımda takım başına beklenen gol. */
  baseGoals: number;
  /** Güç farkının gole etkisi: MY puanı başına üstel katsayı. */
  abilityScale: number;
  /** Ev sahibi avantajı (beklenen gole oran olarak). */
  homeEdge: number;
  /** Eksik her ilk 11 oyuncusu için güçten düşülen MY puanı. */
  missingPenalty: number;
  /** Takım başına en fazla oyuncu değişikliği. */
  substitutions: number;
}

export const DEFAULT_YOUTH_MATCH_RULES: YouthMatchRules = {
  baseGoals: 1.35,
  abilityScale: 0.04,
  homeEdge: 0.08,
  missingPenalty: 3,
  substitutions: 3,
};

export interface YouthMatchResult {
  score: { home: number; away: number };
  /** Goller, dakika sırasıyla. */
  scorers: { side: "home" | "away"; playerId: string; minute: number }[];
  /** Oyuncu başına oynanan dakika (yalnızca oynayanlar). */
  minutes: Record<string, number>;
}

/** Mevkinin gol atma ağırlığı. */
const SCORING: Record<Position, number> = {
  GK: 0,
  CB: 0.6,
  LB: 0.7,
  RB: 0.7,
  DM: 1,
  CM: 2,
  LM: 2.5,
  RM: 2.5,
  AM: 3.5,
  LW: 4,
  RW: 4,
  ST: 6,
};

const MAX_GOALS = 8;

/** Takım gücü: ilk 11'in ortalama MY'si; eksik oyuncu başına ceza. */
export function youthTeamStrength(team: YouthMatchTeam, rules: YouthMatchRules): number {
  const starters = team.starters.slice(0, 11);
  if (starters.length === 0) return 0;
  const mean = starters.reduce((s, p) => s + p.currentAbility, 0) / starters.length;
  return mean - rules.missingPenalty * (11 - starters.length);
}

/** Poisson dağılımından sayı (Knuth). */
function poisson(rng: Rng, lambda: number): number {
  const limit = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rng.next();
  } while (p > limit && k <= MAX_GOALS);
  return Math.min(MAX_GOALS, k - 1);
}

interface Spell {
  player: YouthMatchPlayer;
  from: number;
  to: number;
}

/** Oyuncuların sahada kaldığı aralıklar: yedekler 55–80. dakikalar arasında girer. */
function spells(team: YouthMatchTeam, rng: Rng, rules: YouthMatchRules): Spell[] {
  const out: Spell[] = team.starters.slice(0, 11).map((player) => ({ player, from: 0, to: 90 }));
  const subs = Math.min(rules.substitutions, team.bench.length, out.length);
  for (let i = 0; i < subs; i++) {
    const coming = team.bench[i]!;
    // Aynı mevkideki oyuncunun yerine; yoksa henüz değişmemiş rastgele bir saha oyuncusunun.
    const candidates = out.filter((s) => s.to === 90 && s.from === 0);
    const same = candidates.filter((s) => s.player.position === coming.position);
    const outfield = candidates.filter((s) => s.player.position !== "GK");
    const pool = same.length > 0 ? same : outfield.length > 0 ? outfield : candidates;
    if (pool.length === 0) break;
    const leaving = pool[rng.int(0, pool.length - 1)]!;
    const minute = rng.int(55, 80);
    leaving.to = minute;
    out.push({ player: coming, from: minute, to: 90 });
  }
  return out;
}

export function simulateYouthMatch(
  home: YouthMatchTeam,
  away: YouthMatchTeam,
  seed: string,
  rules: YouthMatchRules = DEFAULT_YOUTH_MATCH_RULES,
): YouthMatchResult {
  const rng = new Rng(seed);
  const diff = youthTeamStrength(home, rules) - youthTeamStrength(away, rules);
  const clampGoals = (v: number) => Math.min(4.5, Math.max(0.15, v));
  const sides = [
    {
      side: "home" as const,
      team: home,
      lambda: clampGoals(
        rules.baseGoals * Math.exp(rules.abilityScale * diff) * (1 + rules.homeEdge),
      ),
    },
    {
      side: "away" as const,
      team: away,
      lambda: clampGoals(
        rules.baseGoals * Math.exp(-rules.abilityScale * diff) * (1 - rules.homeEdge),
      ),
    },
  ];

  const minutes: Record<string, number> = {};
  const scorers: YouthMatchResult["scorers"] = [];
  const score = { home: 0, away: 0 };
  for (const { side, team, lambda } of sides) {
    const onPitch = spells(team, rng, rules);
    for (const s of onPitch) minutes[s.player.id] = (minutes[s.player.id] ?? 0) + (s.to - s.from);
    // Sahaya kimse çıkaramayan takım gol atamaz.
    const goals = onPitch.length === 0 ? 0 : poisson(rng, lambda);
    for (let g = 0; g < goals; g++) {
      const minute = rng.int(1, 90);
      const present = onPitch.filter((s) => s.from < minute && minute <= s.to);
      const weights = present.map(
        (s) => SCORING[s.player.position] * Math.max(1, s.player.currentAbility),
      );
      // Sahada gol atabilecek kimse yoksa (yalnızca kaleci) gol sayılmaz.
      if (present.length === 0 || weights.every((w) => w <= 0)) continue;
      const scorer = rng.weighted(present, weights);
      scorers.push({ side, playerId: scorer.player.id, minute });
      score[side]++;
    }
  }
  scorers.sort((a, b) => a.minute - b.minute || (a.side < b.side ? -1 : 1));
  return { score, scorers, minutes };
}
