import { describe, expect, it } from "vitest";
import { seasonCard, seasonCards, type SummaryContext, type SummaryMatch } from "./season-summary";

const ME = "u-me";
const RIVAL = "u-rival";
const OTHER = "u-other";

let n = 0;
const match = (
  season: number,
  home: [string, string | null],
  away: [string, string | null],
  score: [number, number],
  extra: Partial<SummaryMatch> = {},
): SummaryMatch => ({
  fixtureId: `f${++n}`,
  season,
  competition: "league",
  homeClubId: home[0],
  awayClubId: away[0],
  homeScore: score[0],
  awayScore: score[1],
  home: home[1],
  away: away[1],
  ratings: null,
  goals: [],
  ...extra,
});

const rated = (home: [string, number][], away: [string, number][] = []) => ({
  ratings: {
    home: home.map(([playerId, rating]) => ({ playerId, rating })),
    away: away.map(([playerId, rating]) => ({ playerId, rating })),
  },
});

function ctx(matches: SummaryMatch[], over: Partial<SummaryContext> = {}): SummaryContext {
  return {
    userId: ME,
    seasons: [1],
    matches,
    buys: [],
    minRatedMatches: 2,
    clubName: (id) => `Kulüp ${id}`,
    userName: (id) => `Menajer ${id}`,
    playerName: (id) => `Oyuncu ${id}`,
    standing: () => ({ position: 2 }),
    seasonGoal: () => ({ kind: "topThird", status: "achieved", reward: 300 }),
    bettingNet: () => -40,
    ...over,
  };
}

describe("sezon özeti kartı", () => {
  it("lig sayıları, golcü, en yüksek puan, en farklı galibiyet ve en çok puan kaybettiren", () => {
    const list = [
      match(1, ["A", ME], ["B", RIVAL], [3, 0], {
        goals: [
          { side: "home", playerId: "p1" },
          { side: "home", playerId: "p1" },
          { side: "home", playerId: "p2" },
        ],
        ...rated([
          ["p1", 8.4],
          ["p2", 6.0],
        ]),
      }),
      match(1, ["B", RIVAL], ["A", ME], [2, 0], {
        goals: [{ side: "home", playerId: "x1" }],
        ...rated(
          [["x1", 9]],
          [
            ["p1", 6.0],
            ["p2", 7.0],
          ],
        ),
      }),
      match(1, ["C", OTHER], ["A", ME], [1, 1], {
        ...rated(
          [],
          [
            ["p1", 7.0],
            ["p2", 7.2],
          ],
        ),
      }),
      // Kupa: ligde sayılmaz, en farklı galibiyete girer (fark eşit, gol çok).
      match(1, ["A", ME], ["C", OTHER], [4, 1], { competition: "cup" }),
    ];
    const card = seasonCard(ctx(list), 1)!;
    expect(card).toMatchObject({
      season: 1,
      clubId: "A",
      clubName: "Kulüp A",
      position: 2,
      league: { played: 3, wins: 1, draws: 1, losses: 1, goalsFor: 4, goalsAgainst: 3 },
      topScorer: { playerId: "p1", goals: 2 },
      topRated: { playerId: "p1", averageRating: 7.1, matches: 3 },
      nemesis: { userId: RIVAL, name: `Menajer ${RIVAL}`, pointsLost: 3, played: 2 },
      biggestWin: { competition: "cup", opponentClubId: "C", goalsFor: 4, goalsAgainst: 1 },
      seasonGoal: { kind: "topThird", status: "achieved", reward: 300 },
      bettingNet: -40,
    });
  });

  it("alımlar: ödenen paraya göre puan; tek alımda en kötü yok, az maçlı sayılmaz", () => {
    const list = [1, 2, 3].map(() =>
      match(1, ["A", ME], ["B", null], [1, 0], {
        ...rated([
          ["cheap", 7],
          ["star", 7.5],
          ["short", 9],
        ]),
      }),
    );
    // "short" yalnızca bir maçta: puanı yok sayılır.
    list[1]!.ratings!.home = list[1]!.ratings!.home.filter((r) => r.playerId !== "short");
    list[2]!.ratings!.home = list[2]!.ratings!.home.filter((r) => r.playerId !== "short");
    const buys = [
      { season: 1, clubId: "A", playerId: "cheap", fee: 200_000 },
      { season: 1, clubId: "A", playerId: "star", fee: 4_000_000 },
      { season: 1, clubId: "A", playerId: "short", fee: 50_000 },
      { season: 2, clubId: "A", playerId: "cheap", fee: 1 },
    ];
    const card = seasonCard(ctx(list, { buys }), 1)!;
    expect(card.bestBuy).toMatchObject({ playerId: "cheap", fee: 200_000, averageRating: 7 });
    expect(card.worstBuy).toMatchObject({ playerId: "star", fee: 4_000_000 });
    const one = seasonCard(ctx(list, { buys: buys.slice(0, 1) }), 1)!;
    expect(one.bestBuy?.playerId).toBe("cheap");
    expect(one.worstBuy).toBeNull();
  });

  it("sezon sonunda kulübü başkası yönetiyorsa sıra yok; maç yönetmediği sezon kart değil", () => {
    const list = [
      match(1, ["A", ME], ["B", RIVAL], [1, 0]),
      match(1, ["A", OTHER], ["B", RIVAL], [0, 0]),
      match(2, ["A", OTHER], ["B", RIVAL], [2, 0]),
    ];
    const cards = seasonCards(ctx(list, { seasons: [1, 2] }));
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ season: 1, clubId: "A", position: null });
  });
});
