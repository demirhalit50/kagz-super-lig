import { describe, expect, it } from "vitest";
import { GoalOfWeekSchema, VoteGoalOfWeekBodySchema } from "./goal-of-week";

const candidate = {
  id: "c1",
  fixtureId: "f1",
  competition: "league",
  t: 1234,
  minute: 20,
  clubId: "club-1",
  opponentClubId: "club-2",
  playerId: "p1",
  playerName: "Ali Veli",
  assistName: null,
  difficulty: 77,
  votes: null,
};
const week = {
  season: 1,
  week: 1,
  from: "2026-01-05",
  to: "2026-01-11",
  status: "open",
  closesAt: "2026-01-13T18:00:00.000Z",
  candidates: [candidate],
  myVoteId: null,
  winnerId: null,
  totalVotes: null,
};

describe("haftanın golü şeması", () => {
  it("açık haftayı gizli oylarla kabul eder", () => {
    expect(GoalOfWeekSchema.safeParse(week).success).toBe(true);
  });
  it("fazla alanı ve bozuk zorluğu reddeder", () => {
    expect(GoalOfWeekSchema.safeParse({ ...week, votesByUser: {} }).success).toBe(false);
    expect(
      GoalOfWeekSchema.safeParse({ ...week, candidates: [{ ...candidate, difficulty: 101 }] })
        .success,
    ).toBe(false);
  });
  it("oy gövdesi sıkıdır", () => {
    expect(
      VoteGoalOfWeekBodySchema.safeParse({ season: 1, week: 1, candidateId: "c1" }).success,
    ).toBe(true);
    expect(
      VoteGoalOfWeekBodySchema.safeParse({ season: 1, week: 1, candidateId: "c1", userId: "u" })
        .success,
    ).toBe(false);
  });
});
