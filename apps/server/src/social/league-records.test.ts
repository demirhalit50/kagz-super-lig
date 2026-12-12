import { describe, expect, it } from "vitest";
import { computeRecords, type RecordContext, type RecordMatch } from "./league-records";

const lineup = (prefix: string) =>
  Array.from({ length: 11 }, (_, slot) => ({
    slot,
    playerId: `${prefix}${slot}`,
    shirtNumber: null,
    name: "",
    position: "CM",
  }));

let n = 0;
const match = (
  home: string,
  away: string,
  hs: number,
  as: number,
  goals: { side: "home" | "away"; playerId: string; assist?: string; own?: boolean }[] = [],
  season = 1,
): RecordMatch => {
  n++;
  return {
    fixtureId: `f${n}`,
    season,
    scheduledAt: new Date(2026, 0, n),
    homeClubId: home,
    awayClubId: away,
    homeScore: hs,
    awayScore: as,
    homeManagerUserId: home === "bot" ? null : `u-${home}`,
    awayManagerUserId: away === "bot" ? null : `u-${away}`,
    lineups: { home: lineup(home), away: lineup(away) },
    ratings: { home: [{ playerId: `${home}0`, rating: 7 + n / 10 }], away: [] },
    events: goals.flatMap((g) => [
      ...(g.own
        ? [{ type: "ownGoal", side: g.side, playerId: g.playerId, targetPlayerId: null }]
        : []),
      { type: "goal", side: g.side, playerId: g.playerId, targetPlayerId: g.assist ?? null },
    ]),
  };
};

const ctx = (matches: RecordMatch[], extra: Partial<RecordContext> = {}): RecordContext => ({
  matches,
  clubName: (id) => id.toUpperCase(),
  managerName: (id) => `M ${id}`,
  playerName: (id) => `P ${id}`,
  playerAge: (id) => (id.endsWith("9") ? 17 : 30),
  season: 1,
  highestFee: null,
  ...extra,
});

const byKey = (list: ReturnType<typeof computeRecords>) => new Map(list.map((r) => [r.key, r]));

describe("lig rekorları", () => {
  it("maç rekorları; eşitlikte ilk yapan tutar; kendi kalesine gol sayılmaz", () => {
    const r = byKey(
      computeRecords(
        ctx([
          match("a", "b", 4, 0, [
            { side: "home", playerId: "a9" },
            { side: "home", playerId: "a9", assist: "a8" },
            { side: "home", playerId: "a9" },
            { side: "home", playerId: "b3", own: true },
          ]),
          match("b", "a", 0, 4),
          match("a", "b", 3, 3),
        ]),
      ),
    );
    expect(r.get("biggestWin")).toMatchObject({ value: 4, fixtureId: "f1", clubId: "a" });
    expect(r.get("mostGoalsMatch")).toMatchObject({ value: 6, fixtureId: "f3" });
    expect(r.get("mostGoalsPlayerMatch")).toMatchObject({ value: 3, playerId: "a9" });
    expect(r.get("mostAssistsSeason")).toMatchObject({ value: 1, playerId: "a8" });
    expect(r.get("youngestScorer")).toMatchObject({ value: 17, playerId: "a9" });
    expect(r.get("highestRating")!.fixtureId).toBe("f3");
  });

  it("seriler kulüp ve menajerle", () => {
    const r = byKey(
      computeRecords(
        ctx([
          match("a", "b", 1, 0),
          match("b", "a", 0, 2),
          match("a", "b", 1, 1),
          match("b", "a", 0, 1),
        ]),
      ),
    );
    expect(r.get("longestWinStreak")).toMatchObject({
      value: 2,
      clubId: "a",
      managerName: "M u-a",
    });
    expect(r.get("longestUnbeatenStreak")).toMatchObject({ value: 4, clubId: "a" });
    expect(r.get("longestWinlessStreak")).toMatchObject({ value: 4, clubId: "b" });
  });

  it("veri yoksa rekor yok; en yüksek bedel", () => {
    expect(computeRecords(ctx([]))).toEqual([]);
    const r = computeRecords(
      ctx([], { highestFee: { playerId: "x", clubId: "a", season: 1, fee: 5_000_000 } }),
    );
    expect(r).toEqual([
      expect.objectContaining({ key: "highestFee", value: 5_000_000, clubId: "a" }),
    ]);
  });
});
