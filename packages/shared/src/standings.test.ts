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

  it("aralarında maç yoksa genel averaj, sonra genel atılan gol", () => {
    const rows = computeStandings(
      ["a", "b", "c", "d"],
      [game(1, "a", "d", 3, 0), game(1, "b", "c", 4, 1), game(2, "c", "d", 1, 0)],
    );
    // a ve b: 3 puan, +3 averaj; b daha çok gol attı.
    expect(rows.slice(0, 2).map((r) => r.clubId)).toEqual(["b", "a"]);
  });

  it("iki maç da oynandıysa ikili averaj genel averajdan önce gelir", () => {
    const rows = computeStandings(
      ["a", "b", "c"],
      [
        game(1, "a", "b", 2, 0),
        game(2, "b", "a", 1, 0),
        game(3, "b", "c", 5, 0),
        game(4, "a", "c", 1, 0),
      ],
    );
    const [first, second] = rows;
    // İkisi de 6 puan; b'nin genel averajı daha iyi (+4'e +2) ama aralarında a +1.
    expect(first!.points).toBe(second!.points);
    expect(second!.goalDifference).toBeGreaterThan(first!.goalDifference);
    expect(rows.map((r) => r.clubId)).toEqual(["a", "b", "c"]);
  });

  it("rövanş oynanmadan (sezon ortası) genel averaja bakılır", () => {
    const fixtures = [
      game(1, "a", "b", 1, 0),
      game(2, "b", "c", 4, 0),
      game(3, "c", "a", 0, 0),
      game(4, "b", "c", 0, 0),
      { ...game(5, "b", "a", 0, 0), status: "scheduled" as const, score: null },
    ];
    // a: 4 puan +1, b: 4 puan +3. İlk maçı a kazandı ama rövanş oynanmadı.
    expect(computeStandings(["a", "b", "c"], fixtures).map((r) => r.clubId)).toEqual([
      "b",
      "a",
      "c",
    ]);
    // Rövanş berabere biterse eşleşme tamamlanır: ikili averajda a önde.
    const played = fixtures.map((f) =>
      f.round === 5 ? { ...f, status: "played" as const, score: { home: 0, away: 0 } } : f,
    );
    expect(computeStandings(["a", "b", "c"], played).map((r) => r.clubId)).toEqual(["a", "b", "c"]);
  });

  it("iptal edilen maç beklenmez: oynanan tek maç ikili averajı belirler", () => {
    const rows = computeStandings(
      ["a", "b", "c"],
      [
        game(1, "a", "b", 1, 0),
        { ...game(2, "b", "a", 0, 0), status: "cancelled" as const, score: null },
        game(3, "b", "c", 3, 0),
        game(4, "c", "b", 0, 1),
        game(5, "a", "c", 0, 1),
        game(6, "c", "a", 0, 1),
      ],
    );
    // a ve b 6 puan; b'nin genel averajı daha iyi ama a aralarındaki tek maçı kazandı.
    expect(rows.slice(0, 2).map((r) => r.clubId)).toEqual(["a", "b"]);
  });

  it("üçlü eşitlikte biri ayrışınca kalan ikisine kendi maçlarıyla yeniden bakılır", () => {
    // a, b, c aralarında çift devre oynadı ve puanları eşit. Üçlü mini tabloda puan ve averaj
    // eşit; a daha az gol attığı için ayrışır (3.). b ile c üçlü tabloda da eşit kalır;
    // aralarındaki iki maçta c 4, b 1 puan aldığı için c birinci olur. Genel atılan golde a önde
    // olsa da (eski kural) ikili averaj önce gelir.
    const rows = computeStandings(
      ["a", "b", "c", "d"],
      [
        game(1, "a", "b", 0, 0),
        game(2, "b", "a", 1, 0),
        game(3, "a", "c", 1, 0),
        game(4, "c", "a", 0, 0),
        game(5, "b", "c", 1, 1),
        game(6, "c", "b", 1, 0),
        game(7, "a", "d", 3, 3),
        game(8, "b", "d", 0, 0),
        game(9, "c", "d", 0, 0),
      ],
    );
    const top = rows.slice(0, 3);
    expect(new Set(top.map((r) => `${r.points}/${r.goalDifference}`)).size).toBe(1);
    expect(rows.find((r) => r.clubId === "a")!.goalsFor).toBe(4);
    expect(rows.map((r) => r.clubId)).toEqual(["c", "b", "a", "d"]);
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
