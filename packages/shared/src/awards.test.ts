import { describe, expect, it } from "vitest";
import { AWARD_KINDS, AWARD_LABELS, SeasonAwardsSchema, VoteAwardBodySchema } from "./awards";

const rules = {
  votingDays: 3,
  candidates: 5,
  minMatchShare: 0.5,
  youngMaxAge: 21,
  potentialChance: 0.25,
  potentialBoost: 3,
  growthChance: 0.25,
  growthBoost: 0.1,
};
const candidate = {
  id: "a1",
  playerId: "p1",
  playerName: "Ali Veli",
  clubId: "club-1",
  age: 20,
  matches: 18,
  averageRating: 7.1,
  transferFee: null,
  goal: null,
  votes: null,
};
const awards = {
  season: 1,
  status: "voting",
  closesAt: "2026-04-10T18:00:00.000Z",
  awards: AWARD_KINDS.map((kind) => ({
    kind,
    candidates: [candidate],
    myVoteId: null,
    winnerId: null,
    totalVotes: null,
  })),
  championClubId: "club-1",
  cupWinnerClubId: null,
  rules,
};

describe("sezon sonu ödülleri şeması", () => {
  it("dört ödül ve Kürdon'dor adı", () => {
    expect(AWARD_KINDS).toHaveLength(4);
    expect(AWARD_LABELS.kurdondor).toBe("Kürdon'dor");
    expect(SeasonAwardsSchema.safeParse(awards).success).toBe(true);
  });
  it("gizli değerleri ve fazla alanları reddeder", () => {
    for (const extra of [{ potential: 80 }, { growthRate: 1.1 }, { agingProfile: "late" }]) {
      const bad = {
        ...awards,
        awards: [{ ...awards.awards[0]!, candidates: [{ ...candidate, ...extra }] }],
      };
      expect(SeasonAwardsSchema.safeParse(bad).success).toBe(false);
    }
  });
  it("oy gövdesi sıkıdır", () => {
    expect(
      VoteAwardBodySchema.safeParse({ season: 1, kind: "flop", candidateId: "a1" }).success,
    ).toBe(true);
    expect(
      VoteAwardBodySchema.safeParse({ season: 1, kind: "altinTop", candidateId: "a1" }).success,
    ).toBe(false);
  });
});
