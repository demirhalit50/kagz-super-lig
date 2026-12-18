import { describe, expect, it } from "vitest";
import { MODEL } from "./model";
import { simulateMatch } from "./simulate";
import {
  makeBalancedTeams,
  makeStartingTeams,
  STARTING_SQUAD,
  squadOfStrength,
  toEngineTeam,
} from "./test-helpers";
import type { EngineTeam, MatchResult } from "./types";

/**
 * Denge testleri (Faz 1 › Denge hedefleri; GAME_DESIGN › Uygulama kuralları: maç başına yaklaşık
 * 2,5–2,8 gol, %25 civarı beraberlik). CLI ile daha geniş ölçüm:
 * `pnpm --filter @kagz/engine sim --matches 10000` ve `--league mixed`.
 */

const ON = { recordFrames: false, substitutions: true } as const;

describe("denge", () => {
  it("başlangıç liglerinde maç başına 2,45–2,85 gol ve %21–29 beraberlik", () => {
    // Gerçek ligin başlangıç kadroları (Başlangıç A takımı). İki farklı set: tek setin kadro şansı
    // (ör. kaleciler) sonucu belirlemesin.
    const sets = [makeStartingTeams("balance", 12), makeStartingTeams("balance-2", 12)];
    const n = 1600;
    let goals = 0;
    let draws = 0;
    for (let i = 0; i < n; i++) {
      const teams = sets[i % 2]!;
      const j = Math.floor(i / 2);
      const h = j % 12;
      const a = (h + 1 + (Math.floor(j / 12) % 11)) % 12;
      const r = simulateMatch(teams[h]!, teams[a]!, `balance:${i}`, ON);
      goals += r.score.home + r.score.away;
      if (r.score.home === r.score.away) draws++;
    }
    const avg = goals / n;
    const drawRate = (100 * draws) / n;
    console.info(`Denge: ortalama gol ${avg.toFixed(2)}, beraberlik %${drawRate.toFixed(1)}`);
    expect(avg).toBeGreaterThanOrEqual(2.45);
    expect(avg).toBeLessThanOrEqual(2.85);
    expect(drawRate).toBeGreaterThanOrEqual(21);
    expect(drawRate).toBeLessThanOrEqual(29);
  });
});

/** Bütün özellikleri `delta` kadar kaydırılmış takım (kimlik ve taktik aynı). */
function shifted(team: EngineTeam, delta: number): EngineTeam {
  const move = <T extends Record<string, number>>(g: T): T =>
    Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v + delta])) as T;
  return {
    ...team,
    players: team.players.map((p) => ({
      ...p,
      attributes: {
        technical: move(p.attributes.technical),
        mental: move(p.attributes.mental),
        physical: move(p.attributes.physical),
        goalkeeping: move(p.attributes.goalkeeping),
      },
    })),
  };
}

/**
 * Özellikleri 2–19'a sıkıştırır: ±1 kaydırınca 1–20 dışına çıkmasın. Tembel oyuncunun çalışkanlığı
 * maçta `lazyWorkRate` puan düşük sayılır ve 1'in altına inmez (`matchAttributes`): o taban da
 * aşılmasın diye çalışkanlığı en az `2 + lazyWorkRate` tutulur. (0.49.0'da 600 maçın birinde
 * çalışkanlığı düşük tembel bir yedek oyuna girince kaydırılmış maç bir pasta ayrılıyordu.)
 */
const inner = (team: EngineTeam): EngineTeam => {
  const clampGroup = <T extends Record<string, number>>(g: T): T =>
    Object.fromEntries(Object.entries(g).map(([k, v]) => [k, Math.min(19, Math.max(2, v))])) as T;
  return {
    ...team,
    players: team.players.map((p) => {
      const mental = clampGroup(p.attributes.mental);
      if (p.personality === "lazy") {
        mental.workRate = Math.max(mental.workRate, 2 + MODEL.personality.lazyWorkRate);
      }
      return {
        ...p,
        attributes: {
          technical: clampGroup(p.attributes.technical),
          mental,
          physical: clampGroup(p.attributes.physical),
          goalkeeping: clampGroup(p.attributes.goalkeeping),
        },
      };
    }),
  };
};

/** Konumlar hariç sonuç (konum hareketi görünen hıza bağlıdır, sonucu etkilemez). */
const outcome = (r: MatchResult) => ({
  score: r.score,
  stats: r.stats,
  ratings: r.ratings,
  events: r.events.map((e) => [e.type, e.t, e.side, e.playerId, e.zone, e.xg]),
});

describe("lig seviyesi", () => {
  const [A, B] = makeBalancedTeams("level", 2).map(inner) as [EngineTeam, EngineTeam];

  it("iki takım birlikte güçlenince ya da zayıflayınca maç birebir aynı kalır", () => {
    // Her karşılaştırma rakibe görelidir (MODEL.level): lig toptan güçlense de gol oranı kaymaz.
    // Tek istisna kaptandır: azaltması görünen özelliklerin mutlak değerine bağlıdır (GAME_DESIGN ›
    // Vurucular ve kaptan: ortalama 10'da %0, 20'de %100; menajer ekranda gördüğü sayıdan
    // hesaplayabilsin), seviyeye göreli değildir. Göreli karşılaştırmalar kaptan etkisi kapalıyken
    // ölçülür; kaptan açıkken fark yalnızca gol yiyince moralin ne kadar düştüğüdür.
    const relative = { ...ON, captainMaxRelief: 0 };
    for (const delta of [1, -1]) {
      for (let i = 0; i < 30; i++) {
        const seed = `level:${delta}:${i}`;
        const base = simulateMatch(A, B, seed, relative);
        const moved = simulateMatch(shifted(A, delta), shifted(B, delta), seed, relative);
        expect(outcome(moved)).toEqual(outcome(base));
      }
    }
  });

  it("tek takım güçlenince o takım daha çok kazanır", () => {
    let base = 0;
    let stronger = 0;
    for (let i = 0; i < 300; i++) {
      const r1 = simulateMatch(A, B, `level-one:${i}`, ON);
      const r2 = simulateMatch(shifted(A, 1), B, `level-one:${i}`, ON);
      base += r1.score.home - r1.score.away;
      stronger += r2.score.home - r2.score.away;
    }
    expect(stronger).toBeGreaterThan(base + 60);
  });
});

describe("farklı güçte lig", () => {
  // Bot güç seviyeleri gibi (GAME_DESIGN › Bot takımlar): ilk 11 ortalama MY; MY tabanı sunucudaki
  // gibi `min(60, güç − 2)`, PO ortalaması ve sapması sunucu varsayılanı.
  const strengths = [56, 62, 66, 70, 74, 80];
  const teams = strengths.map((s, i) =>
    toEngineTeam(
      squadOfStrength(`mixed:${i}`, s, STARTING_SQUAD.config, { minAbility: Math.min(60, s - 2) }),
      `k${i}`,
    ),
  );

  it("güçlü takım çok kazanır ama büyük farkta da kaybedebilir; gol hedefe yakın", () => {
    const points = strengths.map(() => 0);
    let n = 0;
    let goals = 0;
    let bigGap = 0;
    let bigGapLosses = 0;
    let bigGapWins = 0;
    for (let round = 0; round < 16; round++) {
      for (let h = 0; h < teams.length; h++) {
        for (let a = 0; a < teams.length; a++) {
          if (h === a) continue;
          const r = simulateMatch(teams[h]!, teams[a]!, `mixed:${round}:${h}:${a}`, ON);
          n++;
          goals += r.score.home + r.score.away;
          const d = r.score.home - r.score.away;
          points[h]! += d > 0 ? 3 : d === 0 ? 1 : 0;
          points[a]! += d < 0 ? 3 : d === 0 ? 1 : 0;
          if (Math.abs(strengths[h]! - strengths[a]!) >= 12) {
            // Güçlü takımın bakışından sonuç.
            const strong = strengths[h]! > strengths[a]! ? d : -d;
            bigGap++;
            if (strong > 0) bigGapWins++;
            if (strong < 0) bigGapLosses++;
          }
        }
      }
    }
    const avg = goals / n;
    console.info(
      `Karışık lig: gol ${avg.toFixed(2)}, puanlar ${points.join(" ")}, 12+ farkta güçlü G %${((100 * bigGapWins) / bigGap).toFixed(0)} M %${((100 * bigGapLosses) / bigGap).toFixed(0)}`,
    );
    expect(avg).toBeGreaterThanOrEqual(2.4);
    // Güç farkı büyüdükçe gol artar: eşit ligde 2,5 civarı, bu 24 puanlık yelpazede 3,1–3,2.
    expect(avg).toBeLessThanOrEqual(3.25);
    // Güç arttıkça puan artar (en güçlü en zayıftan çok önde).
    expect(points[5]!).toBeGreaterThan(points[0]! * 2);
    // Büyük farkta güçlü takım çoğunlukla kazanır ama yenilmez değildir (GAME_DESIGN: kartopu yok).
    expect(bigGapWins / bigGap).toBeGreaterThan(0.55);
    expect(bigGapLosses / bigGap).toBeGreaterThan(0.04);
  });
});
