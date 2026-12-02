import type { MatchRatings, Side } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_BIG_MOMENT_RULES as RULES,
  bigMomentAgeFactor,
  bigMomentChance,
  detectBigMoments,
  lineupStrength,
  rollBigMoment,
  underdogBonus,
  type BigMomentMatch,
} from "./big-moments";
import { generateBalancedSquads } from "./generator";
import { autoPickTactic } from "./lineup";
import { Rng } from "./rng";
import { simulateMatch } from "./simulate";
import type { EngineTeam } from "./types";

type Ev = BigMomentMatch["events"][number];
const goal = (side: Side, playerId: string, minute: number): Ev => ({
  type: "goal",
  side,
  playerId,
  minute,
});
const save = (side: Side, playerId: string, minute: number): Ev => ({
  type: "save",
  side,
  playerId,
  minute,
});
const NO_RATINGS: MatchRatings = { home: [], away: [] };

function match(events: Ev[], extra: Partial<BigMomentMatch> = {}): BigMomentMatch {
  const count = (side: Side) => events.filter((e) => e.type === "goal" && e.side === side).length;
  return {
    score: { home: count("home"), away: count("away") },
    events,
    ratings: NO_RATINGS,
    playerOfTheMatchId: null,
    strength: { home: 60, away: 60 },
    title: null,
    ...extra,
  };
}

describe("büyük anların saptanması", () => {
  it("85. dakikadan sonra kazandıran gol; 85'te atılan sayılmaz", () => {
    const late = detectBigMoments(match([goal("away", "b", 30), goal("away", "a", 86)]), RULES);
    // 2–0: kazandıran gol ilk gol (30'), 86'daki gol farkı açtı.
    expect(late).toEqual([]);

    const winner = detectBigMoments(
      match([goal("home", "h", 10), goal("away", "x", 50), goal("home", "y", 88)]),
      RULES,
    );
    expect(winner).toEqual([
      { playerId: "y", side: "home", kind: "lateWinner", importance: 0.7, minute: 88 },
    ]);

    expect(detectBigMoments(match([goal("home", "y", 85)]), RULES)).toEqual([]);
  });

  it("kazandıran gol: kazananın, rakibin golünden bir fazlasına ulaştığı gol", () => {
    // 3–2: ev sahibinin üçüncü golü (89'), ondan sonra atılan konuk golü sonucu değiştirmez.
    const moments = detectBigMoments(
      match([
        goal("home", "a", 5),
        goal("home", "b", 20),
        goal("away", "x", 60),
        goal("home", "c", 89),
        goal("away", "x", 90),
      ]),
      RULES,
    );
    expect(moments).toHaveLength(1);
    expect(moments[0]).toMatchObject({ playerId: "c", kind: "lateWinner" });
  });

  it("berabere biten maçta kazandıran gol yoktur", () => {
    expect(detectBigMoments(match([goal("home", "a", 10), goal("away", "x", 90)]), RULES)).toEqual(
      [],
    );
  });

  it("kendi kalesine atılan gol kimseye yazılmaz", () => {
    const events: Ev[] = [
      { type: "ownGoal", side: "away", playerId: "d", minute: 88 },
      goal("home", "d", 88),
    ];
    expect(detectBigMoments(match(events), RULES)).toEqual([]);
  });

  it("çok güçlü rakibe karşı kazandıran gol: fark eşiğe ulaşınca", () => {
    const events = [goal("away", "u", 40)];
    const strong = detectBigMoments(match(events, { strength: { home: 66, away: 61 } }), RULES);
    expect(strong).toEqual([
      { playerId: "u", side: "away", kind: "giantKilling", importance: 0.6, minute: 40 },
    ]);
    expect(detectBigMoments(match(events, { strength: { home: 65, away: 61 } }), RULES)).toEqual(
      [],
    );
    // Güçlü takımın galibiyet golü büyük an değildir.
    expect(detectBigMoments(match(events, { strength: { home: 55, away: 61 } }), RULES)).toEqual(
      [],
    );
  });

  it("hat-trick ve maçın oyuncusu (9+)", () => {
    const events = [goal("home", "s", 10), goal("home", "s", 40), goal("home", "s", 70)];
    const ratings: MatchRatings = {
      home: [
        { playerId: "s", rating: 9.6 },
        { playerId: "m", rating: 7 },
      ],
      away: [{ playerId: "k", rating: 9.1 }],
    };
    const hat = detectBigMoments(match(events, { ratings, playerOfTheMatchId: "s" }), RULES);
    // Aynı oyuncu iki ölçütü de tuttu: tek an, hat-trick olarak.
    expect(hat).toEqual([
      { playerId: "s", side: "home", kind: "hatTrick", importance: 0.3, minute: 70 },
    ]);

    const star = detectBigMoments(
      match([goal("home", "m", 20)], { ratings, playerOfTheMatchId: "k" }),
      RULES,
    );
    expect(star).toEqual([
      { playerId: "k", side: "away", kind: "starPerformance", importance: 0.3, minute: null },
    ]);

    // 9'un altındaki maçın oyuncusu sayılmaz.
    const low = { ...ratings, away: [{ playerId: "k", rating: 8.9 }] };
    expect(
      detectBigMoments(
        match([goal("home", "m", 20)], { ratings: low, playerOfTheMatchId: "k" }),
        RULES,
      ),
    ).toEqual([]);
  });

  it("şampiyonluk maçı: kazandıran gol ve son bölümde sonucu koruyan kurtarış", () => {
    const events = [
      save("home", "gk", 30),
      goal("home", "f", 55),
      save("home", "gk", 80),
      save("home", "gk", 89),
    ];
    const moments = detectBigMoments(match(events, { title: "home" }), RULES);
    expect(moments).toEqual([
      { playerId: "f", side: "home", kind: "titleGoal", importance: 1, minute: 55 },
      { playerId: "gk", side: "home", kind: "titleSave", importance: 1, minute: 80 },
    ]);
    // Aynı maç şampiyonluk maçı değilse hiçbiri büyük an değildir.
    expect(detectBigMoments(match(events), RULES)).toEqual([]);
  });

  it("şampiyonluk maçı: fark açıkken yapılan kurtarış ve kaybedilen maç sayılmaz", () => {
    const comfortable = [goal("home", "f", 10), goal("home", "g", 20), save("home", "gk", 85)];
    expect(
      detectBigMoments(match(comfortable, { title: "home" }), RULES).map((m) => m.kind),
    ).toEqual(["titleGoal"]);

    // Şampiyonluk yenilgiyle (rakibin puan kaybıyla) geldiyse kimseye an yazılmaz.
    const lost = [save("home", "gk", 80), goal("away", "x", 85)];
    expect(detectBigMoments(match(lost, { title: "home" }), RULES)).toEqual([]);
  });

  it("şampiyonluk beraberlikle geldiyse takımın son golü; son dakika golüyle çakışırsa önemlisi", () => {
    const draw = [goal("away", "x", 20), goal("home", "f", 70)];
    expect(detectBigMoments(match(draw, { title: "home" }), RULES)).toEqual([
      { playerId: "f", side: "home", kind: "titleGoal", importance: 1, minute: 70 },
    ]);

    const both = detectBigMoments(match([goal("away", "z", 90)], { title: "away" }), RULES);
    expect(both).toEqual([
      { playerId: "z", side: "away", kind: "titleGoal", importance: 1, minute: 90 },
    ]);
  });
});

describe("büyük an olasılığı", () => {
  it("yaş çarpanı: 21'e kadar tam, 22–23 yarım, 24 ve üstü sıfır", () => {
    expect([17, 18, 21, 22, 23, 24, 30].map((age) => bigMomentAgeFactor(age, RULES))).toEqual([
      1, 1, 1, 0.5, 0.5, 0, 0,
    ]);
  });

  it("zayıf takım bonusu: farkla doğrusal artar, en fazla +0,5", () => {
    expect(underdogBonus(60, 60, RULES)).toBe(0);
    expect(underdogBonus(64, 60, RULES)).toBe(0);
    expect(underdogBonus(60, 65, RULES)).toBeCloseTo(0.25, 10);
    expect(underdogBonus(60, 70, RULES)).toBeCloseTo(0.5, 10);
    expect(underdogBonus(50, 80, RULES)).toBeCloseTo(0.5, 10);
  });

  it("ihtimal = 0,25 × önem × yaş × (1 + bonus)", () => {
    const even = { own: 60, opponent: 60 };
    expect(bigMomentChance({ importance: 1, age: 19, ...even }, RULES)).toBeCloseTo(0.25, 10);
    expect(bigMomentChance({ importance: 0.7, age: 20, ...even }, RULES)).toBeCloseTo(0.175, 10);
    expect(bigMomentChance({ importance: 0.7, age: 22, ...even }, RULES)).toBeCloseTo(0.0875, 10);
    expect(bigMomentChance({ importance: 0.3, age: 24, ...even }, RULES)).toBe(0);
    expect(bigMomentChance({ importance: 0.6, age: 18, own: 55, opponent: 65 }, RULES)).toBeCloseTo(
      0.225,
      10,
    );
  });

  it("zar: tutma oranı ihtimale yakın, artış +2 … +5 ve aynı tohumla aynı", () => {
    const gains: number[] = [];
    let hits = 0;
    for (let i = 0; i < 4000; i++) {
      const gain = rollBigMoment(new Rng(`big-moment-${i}`), 0.25, RULES);
      if (gain === null) continue;
      hits++;
      gains.push(gain);
    }
    expect(hits / 4000).toBeGreaterThan(0.22);
    expect(hits / 4000).toBeLessThan(0.28);
    expect(Math.min(...gains)).toBe(2);
    expect(Math.max(...gains)).toBe(5);
    expect(rollBigMoment(new Rng("x"), 1, RULES)).toBe(rollBigMoment(new Rng("x"), 1, RULES));
    expect(rollBigMoment(new Rng("x"), 0, RULES)).toBeNull();
  });
});

describe("büyük anlar gerçek maçlarda", () => {
  it("ilk 11 gücü ve sezon başına beklenen an sayısı", () => {
    const squads = generateBalancedSquads(new Rng("big-moments-league"), 12);
    const teams: EngineTeam[] = squads.map((players, i) => {
      const list = players.map((p, k) => ({
        id: `c${i}-p${k}`,
        name: `P${k}`,
        shirtNumber: k + 1,
        position: p.position,
        age: p.age,
        attributes: p.attributes,
        currentAbility: p.currentAbility,
      }));
      return { players: list, tactic: autoPickTactic(list) };
    });
    const ageOf = new Map(teams.flatMap((t) => t.players.map((p) => [p.id, p.age] as const)));
    for (const team of teams) {
      expect(lineupStrength(team)).toBeGreaterThan(30);
      expect(lineupStrength(team)).toBeLessThan(90);
    }

    // Çift devreli lig (132 maç) birkaç kez: an türlerinin sıklığı ve beklenen tetiklenme.
    const SEASONS = 3;
    const kinds: Record<string, number> = {};
    let expected = 0;
    let matches = 0;
    for (let s = 0; s < SEASONS; s++) {
      for (let h = 0; h < teams.length; h++) {
        for (let a = 0; a < teams.length; a++) {
          if (h === a) continue;
          const home = teams[h]!;
          const away = teams[a]!;
          const result = simulateMatch(home, away, `bm-${s}-${h}-${a}`, { recordFrames: false });
          const strength = { home: lineupStrength(home), away: lineupStrength(away) };
          const moments = detectBigMoments({ ...result, strength, title: null }, RULES);
          matches++;
          for (const m of moments) {
            kinds[m.kind] = (kinds[m.kind] ?? 0) + 1;
            expected += bigMomentChance(
              {
                importance: m.importance,
                age: ageOf.get(m.playerId) ?? 30,
                own: strength[m.side],
                opponent: strength[m.side === "home" ? "away" : "home"],
              },
              RULES,
            );
          }
        }
      }
    }
    const perSeason = (n: number) => (n / SEASONS).toFixed(1).replace(".", ",");
    console.log(
      `Büyük anlar (sezon başına, ${matches / SEASONS} maç): ` +
        Object.entries(kinds)
          .map(([k, n]) => `${k} ${perSeason(n)}`)
          .join(", ") +
        ` | beklenen tetiklenme ${perSeason(expected)}`,
    );
    // Büyük an nadir kalmalı: sezonda birkaç aday, ligde yılda en çok birkaç tetiklenme.
    expect(expected / SEASONS).toBeLessThan(6);
    expect(Object.values(kinds).reduce((s, n) => s + n, 0)).toBeGreaterThan(0);
  }, 120_000);
});
