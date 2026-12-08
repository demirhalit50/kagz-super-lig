import type { Cup, CupRoundKey, MatchLineups } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { cupProgress, goalResult, youthMinutesIn } from "./season-goals";

type Tie = { home: string; away: string; winner?: string | null };

/** Kupa: tur anahtarı → eşleşmeler (kazanan verilmezse maç oynanmadı). */
const cupOf = (rounds: [CupRoundKey, Tie[], { drawn?: boolean; byes?: string[] }?][]): Cup =>
  ({
    season: 1,
    rounds: rounds.map(([round, ties, opts]) => ({
      round,
      afterLeagueRound: 1,
      scheduledAt: "2027-01-01T00:00:00.000Z",
      drawn: opts?.drawn ?? ties.length > 0,
      ties: ties.map((t, i) => ({
        id: `${round}-${i}`,
        round,
        fixtureId: `f-${round}-${i}`,
        homeClubId: t.home,
        awayClubId: t.away,
        neutral: false,
        scheduledAt: "2027-01-01T00:00:00.000Z",
        status: t.winner ? "played" : "scheduled",
        score: null,
        decidedBy: null,
        penalties: null,
        winnerClubId: t.winner ?? null,
        underdogClubId: null,
      })),
      luckyLoserClubIds: [],
      byeClubIds: opts?.byes ?? [],
    })),
    championClubId: null,
    rules: {} as Cup["rules"],
  }) as Cup;

describe("sezon hedefi: kupadaki ilerleme", () => {
  it("kupa yoksa ya da yarı final turu yoksa hedef seçilemez (null)", () => {
    expect(cupProgress(null, "a")).toBeNull();
    // 4 kulüp: 1. tur ve final (yarı final adında tur yok).
    const small = cupOf([
      ["firstRound", [{ home: "a", away: "b" }]],
      ["final", []],
    ]);
    expect(cupProgress(small, "a")).toBeNull();
  });

  it("çıktığı en ileri tur; kurası çekilmediyse null, bay geçen 1. turda sayılır", () => {
    const cup = cupOf([
      ["firstRound", [{ home: "a", away: "b" }], { byes: ["c"] }],
      ["semiFinal", []],
      ["final", []],
    ]);
    expect(cupProgress(cup, "a")).toEqual({
      kind: "cup",
      round: "firstRound",
      target: "semiFinal",
      eliminated: false,
    });
    expect(cupProgress(cup, "c")).toMatchObject({ round: "firstRound", eliminated: false });
    expect(cupProgress(cup, "x")).toMatchObject({ round: null, eliminated: false });
  });

  it("1. turda kaybeden, sonraki turun kurası çekilene kadar elenmiş sayılmaz (şanslı kaybeden)", () => {
    const first: Tie[] = [
      { home: "a", away: "b", winner: "a" },
      { home: "c", away: "d", winner: "c" },
    ];
    const waiting = cupOf([
      ["firstRound", first],
      ["semiFinal", [], { drawn: false }],
      ["final", []],
    ]);
    expect(cupProgress(waiting, "b")).toMatchObject({ round: "firstRound", eliminated: false });

    // Kura çekildi: b şanslı kaybeden olarak yarı finalde, d elendi.
    const drawn = cupOf([
      ["firstRound", first],
      [
        "semiFinal",
        [
          { home: "a", away: "b" },
          { home: "c", away: "e" },
        ],
      ],
      ["final", []],
    ]);
    expect(cupProgress(drawn, "b")).toMatchObject({ round: "semiFinal", eliminated: false });
    expect(cupProgress(drawn, "d")).toMatchObject({ round: "firstRound", eliminated: true });
    expect(goalResult(cupProgress(drawn, "b")!)).toBe("achieved");
    expect(goalResult(cupProgress(drawn, "d")!)).toBe("failed");
  });

  it("üst turda kaybeden hemen elenir; hedefe vardıktan sonra elenmek hedefi bozmaz", () => {
    const cup = cupOf([
      ["firstRound", [{ home: "a", away: "b", winner: "a" }]],
      ["quarterFinal", [{ home: "a", away: "c", winner: "c" }]],
      ["semiFinal", [{ home: "c", away: "d", winner: "d" }]],
      ["final", [], { drawn: false }],
    ]);
    const a = cupProgress(cup, "a")!;
    expect(a).toMatchObject({ round: "quarterFinal", eliminated: true });
    expect(goalResult(a)).toBe("failed");
    const c = cupProgress(cup, "c")!;
    expect(c).toMatchObject({ round: "semiFinal", eliminated: true });
    expect(goalResult(c)).toBe("achieved");
  });
});

describe("sezon hedefi: genç oyuncu dakikaları", () => {
  const side = (prefix: string) =>
    Array.from({ length: 11 }, (_, slot) => ({
      slot,
      playerId: `${prefix}${slot}`,
      shirtNumber: slot + 1,
      name: `${prefix}${slot}`,
      position: "CM",
    }));
  const lineups: MatchLineups = { home: side("h"), away: side("a") };
  const young = new Set(["h0", "h1", "hs", "a0", "as"]);
  const isYoung = (id: string) => young.has(id);

  it("yalnızca o tarafın gençleri; ilk 11 baştan sona 90 dakika", () => {
    expect(youthMinutesIn(lineups, [], "home", isYoung)).toBe(180);
    expect(youthMinutesIn(lineups, [], "away", isYoung)).toBe(90);
  });

  it("oyuna giren yedek girdiği dakikadan, çıkan ve atılan o dakikaya kadar", () => {
    const events = [
      // 60'ta genç yedek hs girer, genç h0 çıkar.
      { type: "substitution", minute: 60, side: "home", playerId: "hs", targetPlayerId: "h0" },
      // 80'de genç h1 kırmızı kart görür.
      { type: "redCard", minute: 80, side: "home", playerId: "h1", targetPlayerId: null },
      // Rakibin genç yedeği 70'te girer: ev sahibine yazılmaz.
      { type: "substitution", minute: 70, side: "away", playerId: "as", targetPlayerId: "a5" },
    ] as Parameters<typeof youthMinutesIn>[1];
    expect(youthMinutesIn(lineups, events, "home", isYoung)).toBe(60 + 80 + 30);
    expect(youthMinutesIn(lineups, events, "away", isYoung)).toBe(90 + 20);
  });
});
