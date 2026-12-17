import type { AwardCandidate, SeasonAwards, TrainingReport } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { growthCelebration } from "@/features/training/TrainingReport";
import { ownHonours } from "@/pages/AwardsPage";

const candidate = (id: string, clubId: string, playerName: string): AwardCandidate => ({
  id,
  playerId: `p-${id}`,
  playerName,
  clubId,
  age: 24,
  matches: 20,
  averageRating: 7.4,
  transferFee: null,
  goal: null,
  votes: 3,
});

const ceremony = (over: Partial<SeasonAwards>): SeasonAwards =>
  ({
    season: 3,
    status: "revealed",
    closesAt: null,
    championClubId: "club-2",
    cupWinnerClubId: "club-2",
    awards: [
      {
        kind: "kurdondor",
        candidates: [candidate("a", "club-1", "Ali Veli"), candidate("b", "club-2", "Can Er")],
        myVoteId: null,
        winnerId: "a",
        totalVotes: 10,
      },
      {
        kind: "flop",
        candidates: [candidate("c", "club-1", "Deniz Ay")],
        myVoteId: null,
        winnerId: "c",
        totalVotes: 10,
      },
    ],
    rules: {} as SeasonAwards["rules"],
    ...over,
  }) as SeasonAwards;

describe("törende kulübün kazandıkları", () => {
  it("oyuncusunun ödülü kutlanır; Yılın Çöpü kutlanmaz", () => {
    expect(ownHonours(ceremony({}), "club-1")).toEqual({
      title: "Ödül sizin!",
      subtitle: "3. sezon · Kürdon'dor: Ali Veli",
    });
  });

  it("şampiyonluk başlığı öne geçer, kupa ve ödül satıra eklenir", () => {
    const h = ownHonours(
      ceremony({ championClubId: "club-1", cupWinnerClubId: "club-1" }),
      "club-1",
    );
    expect(h?.title).toBe("Şampiyonluk!");
    expect(h?.subtitle).toBe("3. sezon · Lig şampiyonu · Kupa şampiyonu · Kürdon'dor: Ali Veli");
    expect(ownHonours(ceremony({ cupWinnerClubId: "club-3" }), "club-3")?.title).toBe(
      "Kupa sizin!",
    );
  });

  it("tören açıklanmadıysa, kulüp yoksa ya da bir şey kazanılmadıysa kutlama yok", () => {
    expect(ownHonours(ceremony({ status: "voting" }), "club-1")).toBeNull();
    expect(ownHonours(ceremony({}), null)).toBeNull();
    expect(ownHonours(ceremony({}), "club-9")).toBeNull();
    expect(ownHonours(undefined, "club-1")).toBeNull();
  });
});

const entry = (n: number, abilityChange: number): TrainingReport["players"][number] => ({
  playerId: `p${n}`,
  firstName: `Ad${n}`,
  lastName: `Soyad${n}`,
  position: "CM",
  squad: "first",
  currentAbility: 70,
  abilityChange,
  changes: { passing: 1 },
});

const report = (changes: number[], day: string | null = "2026-12-17"): TrainingReport => ({
  clubId: "club-1",
  day,
  trained: 20,
  players: changes.map((c, i) => entry(i + 1, c)),
});

describe("günlük gelişim kutlaması", () => {
  it("MY'si artan tek oyuncu adıyla yazılır", () => {
    expect(growthCelebration(report([1, 0]))).toEqual({
      key: "growth:club-1:2026-12-17",
      title: "Oyuncun gelişti!",
      subtitle: "Ad1 Soyad1 +1 MY",
      size: "small",
    });
  });

  it("çok oyuncu gelişince ilk ikisi yazılır, kalanı sayılır", () => {
    const c = growthCelebration(report([2, 1, 1, 1, 0]));
    expect(c?.title).toBe("4 oyuncun gelişti!");
    expect(c?.subtitle).toBe("Ad1 Soyad1 +2 MY, Ad2 Soyad2 +1 MY ve 2 oyuncu daha");
  });

  it("MY artışı yoksa ya da rapor günü yoksa kutlama yok", () => {
    expect(growthCelebration(report([0, -1]))).toBeNull();
    expect(growthCelebration(report([1], null))).toBeNull();
    expect(growthCelebration(undefined)).toBeNull();
  });
});
