import type { ManagerRef } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import {
  clubsManaged,
  headToHeadOf,
  officialMatches,
  recordOf,
  seasonEndManagers,
  seasonsManaged,
  type ManagedMatch,
} from "./managers";

const A = "user-a";
const B = "user-b";
const ref = (userId: string): ManagerRef => ({ userId, name: userId, clubId: null });

let n = 0;
/** Maç: sırayla birer gün arayla; kulüp, menajere göre adlandırılır (bot: `club-bot`). */
const match = (
  home: string | null,
  away: string | null,
  score: [number, number],
  over: Partial<ManagedMatch> = {},
): ManagedMatch => ({
  fixtureId: `f${++n}`,
  season: 1,
  competition: "league",
  scheduledAt: new Date(Date.UTC(2027, 0, n)),
  homeClubId: `club-${home ?? "bot"}`,
  awayClubId: `club-${away ?? "bot"}`,
  homeScore: score[0],
  awayScore: score[1],
  penalties: null,
  forfeit: false,
  home,
  away,
  ...over,
});

describe("menajer maç sayıları", () => {
  it("skora göre, menajerin tarafından; bot maçı da sayılır", () => {
    const list = [
      match(A, B, [3, 1]),
      match(B, A, [2, 2]),
      match(null, A, [1, 0]),
      match(B, null, [4, 0]),
    ];
    expect(recordOf(list, A)).toEqual({
      played: 3,
      wins: 1,
      draws: 1,
      losses: 1,
      goalsFor: 5,
      goalsAgainst: 4,
    });
    expect(recordOf(list, B)).toMatchObject({ played: 3, wins: 1, draws: 1, losses: 1 });
  });

  it("penaltı atışlarıyla biten maç beraberliktir", () => {
    const cup = match(A, B, [1, 1], { competition: "cup", penalties: { home: 4, away: 3 } });
    expect(recordOf([cup], A)).toMatchObject({ wins: 0, draws: 1, losses: 0 });
  });

  it("resmi maç: dostluk ve hükmen biten sayılmaz; sezon sayısı bundan", () => {
    const list = [
      match(A, B, [1, 0]),
      match(A, B, [5, 0], { competition: "friendly" }),
      match(A, B, [0, 3], { forfeit: true }),
      match(A, B, [3, 0], { season: 2, forfeit: true }),
      match(B, A, [0, 0], { season: 3, competition: "playoff" }),
    ];
    expect(officialMatches(list, A).map((m) => m.season)).toEqual([1, 3]);
    expect(seasonsManaged(list, A)).toBe(2);
    expect(seasonsManaged(list, "user-x")).toBe(0);
  });

  it("yönettiği kulüpler: yeniden eskiye, sezon aralığı ve maç sayısıyla", () => {
    const list = [
      match(A, B, [1, 0], { homeClubId: "eski" }),
      match(B, A, [1, 0], { season: 2, awayClubId: "eski" }),
      match(A, B, [1, 0], { season: 3, homeClubId: "yeni" }),
    ];
    expect(clubsManaged(list, A, (id) => id.toUpperCase())).toEqual([
      { clubId: "yeni", clubName: "YENI", firstSeason: 3, lastSeason: 3, played: 1 },
      { clubId: "eski", clubName: "ESKI", firstSeason: 1, lastSeason: 2, played: 2 },
    ]);
  });

  it("sezon biterken yöneten: kulübün son lig maçının menajeri (hükmen dahil, kupa hariç)", () => {
    const list = [
      match(A, null, [1, 0], { homeClubId: "k" }),
      match(B, null, [0, 3], { homeClubId: "k", forfeit: true }),
      match(A, null, [2, 0], { homeClubId: "k", competition: "cup" }),
      match(A, null, [2, 0], { homeClubId: "k", season: 2 }),
    ];
    const atEnd = seasonEndManagers(list);
    expect(atEnd.get("1:k")).toBe(B);
    expect(atEnd.get("2:k")).toBe(A);
    expect(atEnd.get("1:club-bot")).toBeNull();
  });
});

describe("ikili geçmiş", () => {
  it("yalnızca iki menajerin maçları; sayılar soran menajer açısından", () => {
    const list = [
      match(A, B, [3, 1]),
      match(B, A, [2, 2]),
      match(A, "user-c", [9, 0]),
      match(A, null, [9, 0]),
    ];
    const h = headToHeadOf(list, ref(A), ref(B));
    expect(h.record).toEqual({
      played: 2,
      wins: 1,
      draws: 1,
      losses: 0,
      goalsFor: 5,
      goalsAgainst: 3,
    });
    expect(h.recent.map((m) => m.managerSide)).toEqual(["away", "home"]);
    expect(headToHeadOf(list, ref(B), ref(A)).record).toMatchObject({
      wins: 0,
      draws: 1,
      losses: 1,
      goalsFor: 3,
      goalsAgainst: 5,
    });
    expect(headToHeadOf(list, ref(B), ref("user-c")).record.played).toBe(0);
  });

  it("dostluk ayrı satırda; hükmen biten hiç sayılmaz", () => {
    const list = [
      match(A, B, [1, 0]),
      match(B, A, [0, 4], { competition: "friendly" }),
      match(A, B, [0, 3], { forfeit: true }),
      match(A, B, [3, 0], { competition: "friendly", forfeit: true }),
    ];
    const h = headToHeadOf(list, ref(A), ref(B));
    expect(h.record).toMatchObject({ played: 1, wins: 1 });
    expect(h.friendly).toMatchObject({ played: 1, wins: 1, goalsFor: 4, goalsAgainst: 0 });
    expect(h.recent).toHaveLength(1);
  });

  it("son 5 maç yeniden eskiye; en farklı maç: fark, sonra gol, sonra yeni olan", () => {
    const list = [
      match(A, B, [2, 0]),
      match(B, A, [3, 1]),
      match(A, B, [1, 1]),
      match(B, A, [0, 2]),
      match(A, B, [4, 2]),
      match(B, A, [4, 2], { competition: "cup", penalties: null }),
      match(A, B, [0, 0]),
    ];
    const h = headToHeadOf(list, ref(A), ref(B));
    expect(h.record.played).toBe(7);
    expect(h.recent.map((m) => m.fixtureId)).toEqual(
      list
        .slice(2)
        .reverse()
        .map((m) => m.fixtureId),
    );
    // Fark 2 olan beş maçtan golü en çok (6) ve en yeni olan.
    expect(h.biggestMargin).toMatchObject({
      fixtureId: list[5]!.fixtureId,
      competition: "cup",
      homeScore: 4,
      awayScore: 2,
      managerSide: "away",
    });
    expect(headToHeadOf([], ref(A), ref(B))).toMatchObject({ biggestMargin: null, recent: [] });
  });
});
