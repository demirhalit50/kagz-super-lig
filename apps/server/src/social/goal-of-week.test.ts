import type { GoalCandidate } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import {
  closesAtOf,
  eligibleGoals,
  groupWeeks,
  isClosed,
  isComplete,
  localDate,
  mondayOf,
  pickCandidates,
  tally,
  type GoalEventRow,
  type WeekFixture,
} from "./goal-of-week";

const TZ = "Europe/Istanbul";

const fx = (id: string, iso: string, status: WeekFixture["status"] = "played", season = 1) => ({
  id,
  season,
  scheduledAt: new Date(iso),
  status,
  homeClubId: "h",
  awayClubId: "a",
  competition: "league" as const,
});

describe("haftanın golü: hafta hesabı", () => {
  it("hafta lig saat diliminde Pazartesi–Pazar", () => {
    // Pazar 22:30 UTC = İstanbul'da Pazartesi 01:30: yeni hafta.
    expect(localDate(new Date("2027-01-10T22:30:00Z"), TZ)).toBe("2027-01-11");
    expect(mondayOf("2027-01-11")).toBe("2027-01-11");
    expect(mondayOf("2027-01-17")).toBe("2027-01-11");
    expect(mondayOf("2027-01-13")).toBe("2027-01-11");
  });

  it("her lig maç günü bir oyun haftası; sezon içinde 1'den sayılır, sonraki hafta sezon değişse de bağlanır", () => {
    const weeks = groupWeeks(
      [
        fx("b", "2027-01-15T18:00:00Z"),
        fx("a", "2027-01-11T18:00:00Z"),
        fx("a2", "2027-01-11T19:00:00Z"),
        fx("c", "2027-01-18T18:00:00Z", "scheduled"),
        fx("d", "2027-06-01T18:00:00Z", "scheduled", 2),
      ],
      TZ,
    );
    expect(weeks.map((w) => [w.season, w.week, w.from, w.to])).toEqual([
      [1, 1, "2027-01-11", "2027-01-11"],
      [1, 2, "2027-01-15", "2027-01-15"],
      [1, 3, "2027-01-18", "2027-01-18"],
      [2, 1, "2027-06-01", "2027-06-01"],
    ]);
    expect(weeks[0]!.fixtures.map((f) => f.id)).toEqual(["a", "a2"]);
    expect(weeks[2]!.next.map((f) => f.id)).toEqual(["d"]);
  });

  it("araya düşen kupa maçı önceki lig gününün haftasına girer; ilk lig gününden önceki kupa kendi haftası", () => {
    const cup = (id: string, iso: string) => ({ ...fx(id, iso), competition: "cup" as const });
    const weeks = groupWeeks(
      [
        cup("k0", "2027-01-07T18:00:00Z"),
        fx("a", "2027-01-11T18:00:00Z"),
        fx("b", "2027-01-13T18:00:00Z"),
        cup("k1", "2027-01-14T18:00:00Z"),
        fx("c", "2027-01-15T18:00:00Z"),
      ],
      TZ,
    );
    expect(weeks.map((w) => [w.week, w.from, w.to, w.fixtures.map((f) => f.id)])).toEqual([
      [1, "2027-01-07", "2027-01-07", ["k0"]],
      [2, "2027-01-11", "2027-01-11", ["a"]],
      [3, "2027-01-13", "2027-01-14", ["b", "k1"]],
      [4, "2027-01-15", "2027-01-15", ["c"]],
    ]);
  });

  it("bütün maçlar bitince tamam; sonraki haftanın ilk maçı kilitlenince kapanır", () => {
    const [w] = groupWeeks(
      [fx("a", "2027-01-12T18:00:00Z"), fx("c", "2027-01-19T18:00:00Z", "scheduled")],
      TZ,
    );
    expect(isComplete(w!)).toBe(true);
    expect(isClosed(w!)).toBe(false);
    w!.next[0]!.status = "locked";
    expect(isClosed(w!)).toBe(true);
    w!.fixtures.push(fx("x", "2027-01-13T18:00:00Z", "live"));
    expect(isComplete(w!)).toBe(false);
  });

  it("sonraki haftanın bütün maçları iptal edilince (lig iptali) oylama kapanır", () => {
    const [w] = groupWeeks(
      [
        fx("a", "2027-01-12T18:00:00Z"),
        fx("c", "2027-01-19T18:00:00Z", "cancelled"),
        fx("d", "2027-01-19T19:00:00Z", "scheduled"),
      ],
      TZ,
    );
    expect(isClosed(w!)).toBe(false);
    w!.next[1]!.status = "cancelled";
    expect(isClosed(w!)).toBe(true);
  });

  it("sezonun son haftası lig bitince kapanır; sonradaki play-off beklenmez", () => {
    const playoff = {
      ...fx("p", "2027-01-22T18:00:00Z", "scheduled"),
      competition: "playoff" as const,
    };
    const next = fx("n", "2027-02-10T18:00:00Z", "scheduled", 2);
    const open = groupWeeks(
      [fx("a", "2027-01-12T18:00:00Z"), fx("b", "2027-01-19T18:00:00Z", "live"), playoff, next],
      TZ,
    );
    expect(open.map((w) => w.seasonOver)).toEqual([false, false, false]);
    expect(isComplete(open[1]!)).toBe(false);
    // Sonraki sezonun ilk maçı son haftanın kapanış saati değil.
    expect(closesAtOf(open[1]!)).toBeNull();
    expect(closesAtOf(open[0]!)).toBe("2027-01-19T18:00:00.000Z");

    const [first, last] = groupWeeks(
      [fx("a", "2027-01-12T18:00:00Z"), fx("b", "2027-01-19T18:00:00Z"), playoff, next],
      TZ,
    );
    expect(last!.fixtures.map((f) => f.id)).toEqual(["b", "p"]);
    expect([first!.seasonOver, last!.seasonOver]).toEqual([false, true]);
    expect(isComplete(last!)).toBe(true);
    expect(isClosed(last!)).toBe(true);
  });
});

const ev = (seq: number, type: string, extra: Partial<GoalEventRow> = {}): GoalEventRow => ({
  seq,
  t: seq * 10,
  minute: seq,
  type,
  side: "home",
  playerId: "p1",
  targetPlayerId: null,
  difficulty: null,
  ...extra,
});

describe("haftanın golü: adaylar ve sayım", () => {
  it("penaltı ve kendi kalesine goller aday olamaz; penaltı kaçtıktan sonraki gol olabilir", () => {
    const goals = eligibleGoals([
      ev(1, "penalty"),
      ev(2, "shot"),
      ev(3, "goal", { difficulty: 5 }),
      ev(4, "ownGoal"),
      ev(5, "goal"),
      ev(6, "penalty"),
      ev(7, "shot"),
      ev(8, "save"),
      ev(9, "shot"),
      ev(10, "goal", { difficulty: 70 }),
    ]);
    expect(goals.map((g) => g.seq)).toEqual([10]);
  });

  const cand = (id: string, difficulty: number, at: number) =>
    ({ id, difficulty, at, votes: null }) as unknown as GoalCandidate & { at: number };

  it("zorluğa göre ilk N; eşitlikte önce atılan", () => {
    const list = pickCandidates([cand("a", 50, 2), cand("b", 80, 5), cand("c", 50, 1)], 2);
    expect(list.map((c) => c.id)).toEqual(["b", "c"]);
    expect(list[0]).not.toHaveProperty("at");
  });

  it("en çok oy kazanır; eşitlikte listede önce gelen; aday dışı oy sayılmaz", () => {
    const list = pickCandidates([cand("a", 90, 1), cand("b", 80, 2)], 5);
    expect(tally(list, ["b", "a"]).winnerId).toBe("a");
    const r = tally(list, ["b", "b", "a", "eski"]);
    expect(r).toMatchObject({ winnerId: "b", totalVotes: 3 });
    expect(r.candidates.map((c) => c.votes)).toEqual([1, 2]);
    expect(tally([], []).winnerId).toBeNull();
  });
});
