import { describe, expect, it } from "vitest";
import { computeStandings, StandingsSchema } from "./standings";

const game = (round: number, home: string, away: string, h: number, a: number) => ({
  round,
  homeClubId: home,
  awayClubId: away,
  scheduledAt: `2026-01-${String(round).padStart(2, "0")}T21:00:00+03:00`,
  status: "played" as const,
  score: { home: h, away: a },
});

describe("puan tablosu", () => {
  it("galibiyet 3, beraberlik 1 puan; oynanmamış maçlar sayılmaz", () => {
    const rows = computeStandings(
      ["a", "b", "c"],
      [
        game(1, "a", "b", 2, 0),
        game(2, "b", "c", 1, 1),
        { ...game(3, "c", "a", 0, 0), status: "scheduled", score: null },
      ],
    );
    expect(rows.map((r) => [r.clubId, r.points, r.played])).toEqual([
      ["a", 3, 1],
      ["c", 1, 1],
      ["b", 1, 2],
    ]);
    expect(StandingsSchema.safeParse({ season: 1, rows }).success).toBe(true);
  });

  it("puan eşitliğinde averaj, sonra atılan gol", () => {
    const rows = computeStandings(
      ["a", "b", "c", "d"],
      [game(1, "a", "d", 3, 0), game(1, "b", "c", 4, 1), game(2, "c", "d", 1, 0)],
    );
    // a ve b: 3 puan, +3 averaj; b daha çok gol attı.
    expect(rows.slice(0, 2).map((r) => r.clubId)).toEqual(["b", "a"]);
  });

  it("üçlü puan eşitliğinde averaj önce gelir", () => {
    const rows = computeStandings(
      ["a", "b", "c"],
      [game(1, "a", "b", 0, 1), game(2, "a", "c", 2, 0), game(3, "b", "c", 0, 1)],
    );
    // Üçü de 3 puan; a +1, b 0, c -1 averajda.
    const a = rows.find((r) => r.clubId === "a")!;
    expect(a.goalDifference).toBe(1);
    expect(rows[0]!.clubId).toBe("a");
  });

  it("tam eşitlikte ikili maçı kazanan öne geçer", () => {
    // a ve b aynı puan/averaj/gol; aralarındaki maçı b kazandı.
    const rows = computeStandings(
      ["a", "b", "c", "d"],
      [
        game(1, "a", "b", 0, 1),
        game(2, "a", "c", 1, 0),
        game(3, "b", "d", 0, 1),
        game(4, "c", "d", 0, 0),
      ],
    );
    const ab = rows.filter((r) => r.clubId === "a" || r.clubId === "b");
    expect(ab[0]!.points).toBe(ab[1]!.points);
    expect(ab[0]!.goalDifference).toBe(ab[1]!.goalDifference);
    expect(ab[0]!.goalsFor).toBe(ab[1]!.goalsFor);
    expect(ab[0]!.clubId).toBe("b");
  });

  it("üçlü eşitlikte biri ayrışınca kalan ikisine kendi maçlarıyla yeniden bakılır", () => {
    // a, b, c: puan, averaj ve atılan golde eşit. Üçlü mini tabloda a öne geçer (daha çok gol),
    // b ile c mini tabloda da eşit kalır; aralarındaki maçı c kazandığı için c ikinci olur.
    const rows = computeStandings(
      ["a", "b", "c", "d"],
      [
        game(1, "a", "c", 2, 1),
        game(2, "c", "b", 1, 0),
        game(3, "b", "a", 2, 1),
        game(4, "a", "d", 0, 0),
        game(5, "b", "d", 1, 1),
        game(6, "c", "d", 1, 1),
      ],
    );
    const top = rows.slice(0, 3);
    expect(new Set(top.map((r) => `${r.points}/${r.goalDifference}/${r.goalsFor}`)).size).toBe(1);
    expect(rows.map((r) => r.clubId)).toEqual(["a", "c", "b", "d"]);
  });

  it("ikili maçlar da eşitse verilen kulüp sırası (kura sırası) belirler", () => {
    // Hiç maç yok: sıra id'ye göre değil, verilen sıraya göre.
    expect(computeStandings(["c", "a", "b"], []).map((r) => r.clubId)).toEqual(["c", "a", "b"]);
    // İki maç da berabere: b ve a her ölçütte eşit.
    const rows = computeStandings(["b", "a"], [game(1, "a", "b", 1, 1), game(2, "b", "a", 1, 1)]);
    expect(rows.map((r) => r.clubId)).toEqual(["b", "a"]);
    expect(rows.map((r) => r.position)).toEqual([1, 2]);
  });

  it("form son 5 maçı eskiden yeniye verir", () => {
    const games = [1, 2, 3, 4, 5, 6].map((r) => game(r, "a", "b", r % 2 ? 1 : 0, 0));
    const a = computeStandings(["a", "b"], games).find((r) => r.clubId === "a")!;
    expect(a.form).toEqual(["D", "W", "D", "W", "D"]);
  });
});
