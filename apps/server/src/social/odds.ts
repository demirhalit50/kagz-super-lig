import { FIRST_GOAL_TIMES, marketPicks, type Market, type Position } from "@kagz/shared";

/**
 * Maç öncesi iddia oranları (GAME_DESIGN › İddia ve kara market › Oranlar). Model web mock'uyla
 * aynı (`apps/web/src/mocks/betting.ts`): takım gücü ilk 11'in ortalama mevcut yeteneği, goller
 * Poisson. Oranlar adil orandan `betting.oddsBoost` kadar cömert.
 *
 * TODO(design): kart, penaltı, korner, kendi kalesine gol ve hat-trick olasılıkları sabit; motor
 * istatistiğinden (çok sayıda simülasyon) ölçülmeli.
 */

export interface OddsPlayer {
  id: string;
  name: string;
  position: Position;
  currentAbility: number;
  shooting: number;
}

export interface PricedOption {
  odds: number;
  playerName: string | null;
  /** Oyuncu pazarlarında oyuncunun tarafı (kendi maçı kısıtı için). */
  side: "home" | "away" | null;
}

export type PricedMarkets = Map<Market, Map<string, PricedOption>>;

const MAX_ODDS = 50;
const MAX_GOALS = 10;

/** Gol payı: mevkiye ve şut özelliğine göre. */
const SCORE_SHARE: Partial<Record<Position, number>> = {
  ST: 0.35,
  LW: 0.18,
  RW: 0.18,
  AM: 0.14,
  LM: 0.08,
  RM: 0.08,
  CM: 0.06,
  DM: 0.03,
  LB: 0.02,
  RB: 0.02,
  CB: 0.03,
};
const POTM_SHARE: Partial<Record<Position, number>> = {
  ST: 1.6,
  AM: 1.4,
  LW: 1.3,
  RW: 1.3,
  GK: 0.8,
};

/** Sabit olasılıklı pazarlar ("var" ya da "üst" olasılığı). */
const FLAT_YES: Partial<Record<Market, number>> = {
  redCard: 0.12,
  penalty: 0.25,
  corners: 0.45,
  yellowCards: 0.55,
  ownGoal: 0.06,
  hatTrick: 0.03,
};

export const price = (p: number, boost: number) =>
  Math.min(MAX_ODDS, Math.max(1.05, Math.round((1 / Math.max(p, 1e-3)) * (1 + boost) * 100) / 100));

function poisson(lambda: number): number[] {
  const out: number[] = [];
  let p = Math.exp(-lambda);
  for (let k = 0; k <= MAX_GOALS; k++) {
    out.push(p);
    p = (p * lambda) / (k + 1);
  }
  return out;
}

const strength = (eleven: Pick<OddsPlayer, "currentAbility">[]) =>
  eleven.reduce((a, p) => a + p.currentAbility, 0) / Math.max(1, eleven.length);

/** Maç boyu beklenen gol (ev, deplasman). */
export function teamLambdas(
  home: Pick<OddsPlayer, "currentAbility">[],
  away: Pick<OddsPlayer, "currentAbility">[],
) {
  const diff = (strength(home) - strength(away)) / 15;
  return { lh: 1.45 * Math.exp(diff / 2), la: 1.15 * Math.exp(-diff / 2) };
}

/** Bir maçın bütün pazarları ve oranları. */
export function priceFixture(home: OddsPlayer[], away: OddsPlayer[], boost: number): PricedMarkets {
  const { lh, la } = teamLambdas(home, away);
  const ph = poisson(lh);
  const pa = poisson(la);
  const hh = poisson(lh / 2);
  const ha = poisson(la / 2);
  const markets: PricedMarkets = new Map();
  const put = (
    m: Market,
    pick: string,
    p: number,
    playerName: string | null = null,
    side: "home" | "away" | null = null,
  ) => {
    let map = markets.get(m);
    if (!map) markets.set(m, (map = new Map()));
    map.set(pick, { odds: price(p, boost), playerName, side });
  };

  // Skor dağılımı
  const res: Record<string, number> = { "1": 0, X: 0, "2": 0 };
  const range: Record<string, number> = { "0-1": 0, "2-3": 0, "4-5": 0, "6+": 0 };
  let over = 0;
  let btts = 0;
  let other = 1;
  for (let h = 0; h <= MAX_GOALS; h++) {
    for (let a = 0; a <= MAX_GOALS; a++) {
      const p = ph[h]! * pa[a]!;
      res[h > a ? "1" : h < a ? "2" : "X"]! += p;
      const t = h + a;
      range[t <= 1 ? "0-1" : t <= 3 ? "2-3" : t <= 5 ? "4-5" : "6+"]! += p;
      if (t > 2.5) over += p;
      if (h > 0 && a > 0) btts += p;
      if (h <= 4 && a <= 4) {
        put("correctScore", `${h}-${a}`, p);
        other -= p;
      }
    }
  }
  put("correctScore", "other", other);
  for (const k of ["1", "X", "2"]) put("result", k, res[k]!);
  put("doubleChance", "1X", res["1"]! + res.X!);
  put("doubleChance", "12", res["1"]! + res["2"]!);
  put("doubleChance", "X2", res.X! + res["2"]!);
  put("totalGoals", "over", over);
  put("totalGoals", "under", 1 - over);
  put("btts", "yes", btts);
  put("btts", "no", 1 - btts);
  for (const k of Object.keys(range)) put("goalRange", k, range[k]!);

  // İlk yarı ve İY/MS: iki yarı bağımsız.
  const r = (h: number, a: number) => (h > a ? "1" : h < a ? "2" : "X");
  const ht: Record<string, number> = { "1": 0, X: 0, "2": 0 };
  const htft = new Map<string, number>();
  for (let h1 = 0; h1 <= 6; h1++) {
    for (let a1 = 0; a1 <= 6; a1++) {
      const p1 = hh[h1]! * ha[a1]!;
      ht[r(h1, a1)]! += p1;
      for (let h2 = 0; h2 <= 6; h2++) {
        for (let a2 = 0; a2 <= 6; a2++) {
          const key = `${r(h1, a1)}/${r(h1 + h2, a1 + a2)}`;
          htft.set(key, (htft.get(key) ?? 0) + p1 * hh[h2]! * ha[a2]!);
        }
      }
    }
  }
  for (const k of ["1", "X", "2"]) put("halfTime", k, ht[k]!);
  for (const k of marketPicks("htft")!) put("htft", k, htft.get(k) ?? 0);

  // İlk gol dakikası
  const total = lh + la;
  const bands: [number, number][] = [
    [0, 15],
    [15, 30],
    [30, 45],
    [45, 60],
    [60, 75],
    [75, 90],
  ];
  FIRST_GOAL_TIMES.forEach((k, i) => {
    const b = bands[i];
    put(
      "firstGoalTime",
      k,
      b ? Math.exp((-total * b[0]) / 90) - Math.exp((-total * b[1]) / 90) : Math.exp(-total),
    );
  });
  put("lateGoal", "yes", 1 - Math.exp((-total * 12) / 90));
  put("lateGoal", "no", Math.exp((-total * 12) / 90));
  for (const [m, p] of Object.entries(FLAT_YES) as [Market, number][]) {
    const [yes, no] = m === "corners" || m === "yellowCards" ? ["over", "under"] : ["yes", "no"];
    put(m, yes, p);
    put(m, no, 1 - p);
  }

  // Oyuncu pazarları
  for (const [side, eleven, lambda] of [
    ["home", home, lh],
    ["away", away, la],
  ] as const) {
    const w = eleven.map((p) => (SCORE_SHARE[p.position] ?? 0) * (p.shooting / 12));
    const sum = w.reduce((a, b) => a + b, 0) || 1;
    eleven.forEach((p, i) => {
      const share = w[i]! / sum;
      if (share > 0) {
        put("anytimeScorer", p.id, 1 - Math.exp(-lambda * share), p.name, side);
        put("firstScorer", p.id, ((lambda * share) / total) * (1 - Math.exp(-total)), p.name, side);
      }
      const potm = (POTM_SHARE[p.position] ?? 1) * (lambda / total + 0.5);
      put("playerOfMatch", p.id, potm / 22 / 1.2, p.name, side);
    });
  }
  put("firstScorer", "none", Math.exp(-total));
  return markets;
}
