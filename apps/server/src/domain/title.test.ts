import { describe, expect, it } from "vitest";
import { clinchedChampion, type TitleFixture } from "./title";

const CLUBS = ["a", "b", "c", "d"];

/** Çift devreli 4 takım: 6 hafta, haftada 2 maç. `scores` verilen maçlar oynanmış sayılır. */
function league(scores: Record<string, [number, number]>): TitleFixture[] {
  const pairs: [string, string][] = [
    ["a", "b"],
    ["c", "d"],
    ["a", "c"],
    ["b", "d"],
    ["a", "d"],
    ["b", "c"],
    ["b", "a"],
    ["d", "c"],
    ["c", "a"],
    ["d", "b"],
    ["d", "a"],
    ["c", "b"],
  ];
  return pairs.map(([home, away], i) => {
    const score = scores[`${home}-${away}`];
    return {
      homeClubId: home,
      awayClubId: away,
      round: Math.floor(i / 2) + 1,
      scheduledAt: new Date(Date.UTC(2027, 0, 1 + i)).toISOString(),
      status: score ? "played" : "scheduled",
      score: score ? { home: score[0], away: score[1] } : null,
    };
  });
}

describe("şampiyonluğun kesinleşmesi", () => {
  it("sezon başında ve fikstür yokken kimse şampiyon değildir", () => {
    expect(clinchedChampion(CLUBS, [])).toBeNull();
    expect(clinchedChampion(CLUBS, league({}))).toBeNull();
  });

  it("rakipler puanca yetişemeyince kesinleşir; eşitlik ihtimali varken kesinleşmez", () => {
    // 4 hafta: a 12 puan; b ve d 6'şar puan, ikişer maçları kaldı.
    const four = {
      "a-b": [1, 0],
      "c-d": [0, 1],
      "a-c": [2, 0],
      "b-d": [1, 0],
      "a-d": [1, 0],
      "b-c": [2, 0],
      "b-a": [0, 1],
      "d-c": [1, 0],
    } satisfies Record<string, [number, number]>;
    // b ve d 6 + 6 = 12'ye ulaşabilir: puan eşitliği mümkün, henüz kesin değil.
    expect(clinchedChampion(CLUBS, league(four))).toBeNull();
    // 5. haftada a berabere kalır (13 puan): artık kimse yetişemez.
    expect(clinchedChampion(CLUBS, league({ ...four, "c-a": [0, 0] }))).toBe("a");
  });

  it("yayındaki ya da ertelenen maç kalan maç sayılır", () => {
    const fixtures = league({
      "a-b": [1, 0],
      "c-d": [0, 1],
      "a-c": [2, 0],
      "b-d": [1, 0],
      "a-d": [1, 0],
      "b-c": [2, 0],
      "b-a": [0, 1],
      "d-c": [1, 0],
      "c-a": [0, 0],
    });
    const live = fixtures.map((f) =>
      f.homeClubId === "c" && f.awayClubId === "a" ? { ...f, status: "live" as const } : f,
    );
    expect(clinchedChampion(CLUBS, live)).toBeNull();
  });

  it("bütün maçlar oynandıysa eşitlik kurallarıyla lider şampiyondur", () => {
    const all: Record<string, [number, number]> = {};
    for (const f of league({})) all[`${f.homeClubId}-${f.awayClubId}`] = [1, 1];
    // Herkes 6 puan, averajlar eşit: son ölçüt kura sırası.
    expect(clinchedChampion(CLUBS, league(all))).toBe("a");
    expect(clinchedChampion(["d", "c", "b", "a"], league(all))).toBe("d");
  });
});
