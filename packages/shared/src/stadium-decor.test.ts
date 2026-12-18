import { describe, expect, it } from "vitest";
import {
  DEFAULT_DECOR_RIGHTS,
  DECOR_BASIC_BANNER_ID,
  DecorItemSchema,
  DecorRightsTableSchema,
  MatchDecorSchema,
  SAMPLE_MATCH_DECOR,
  STADIUM_DECOR,
  decorPlaceLevel,
  decorProblem,
  openDecorPlaces,
  type DecorRules,
} from "./stadium-decor";

const rules: DecorRules = {
  bannerMaxLength: 40,
  boardMaxLength: 36,
  prices: { common: 500, select: 1000, rare: 2000, legendary: 6000, epic: 15000 },
  rightsTable: DEFAULT_DECOR_RIGHTS,
};

describe("stadyum süsü kataloğu", () => {
  it("şemaya uyar, kimlikler tekil, sıradan ve seçkinde 10'ar satılık eşya", () => {
    for (const d of STADIUM_DECOR) DecorItemSchema.parse(d);
    expect(new Set(STADIUM_DECOR.map((d) => d.id)).size).toBe(STADIUM_DECOR.length);
    const forSale = STADIUM_DECOR.filter((d) => !d.free);
    expect(forSale.filter((d) => d.rarity === "common")).toHaveLength(10);
    expect(forSale.filter((d) => d.rarity === "select")).toHaveLength(10);
    expect(STADIUM_DECOR.filter((d) => d.free).map((d) => d.id)).toEqual([DECOR_BASIC_BANNER_ID]);
  });
});

describe("haklar", () => {
  it("GAME_DESIGN tablosu: seviye 5'te her yer açık, deplasman kale arkası + efekt", () => {
    DecorRightsTableSchema.parse(DEFAULT_DECOR_RIGHTS);
    expect(openDecorPlaces(DEFAULT_DECOR_RIGHTS.levels[0]!)).toEqual(["endBanner1", "board1"]);
    expect(openDecorPlaces(DEFAULT_DECOR_RIGHTS.levels[4]!)).toHaveLength(12);
    expect(openDecorPlaces(DEFAULT_DECOR_RIGHTS.away)).toEqual(["endBanner1", "show1"]);
    expect(decorPlaceLevel(DEFAULT_DECOR_RIGHTS, "led2")).toBe(4);
    expect(decorPlaceLevel(DEFAULT_DECOR_RIGHTS, "endBanner2")).toBe(5);
  });
});

describe("decorProblem", () => {
  const open = openDecorPlaces(DEFAULT_DECOR_RIGHTS.levels[1]!);
  const owned = new Set(["decor-led-red"]);
  it("geçerli seçim geçer; temel pankart ve varsayılan pano bedava", () => {
    expect(
      decorProblem(
        {
          endBanner1: { itemId: DECOR_BASIC_BANNER_ID, text: "Haydi" },
          board2: { itemId: null, text: "x".repeat(36) },
          led1: { itemId: "decor-led-red", text: "GOL" },
        },
        { open, owned, rules },
      ),
    ).toBeNull();
  });
  it("kapalı yer, sahip olunmayan eşya, yanlış tür, uzun yazı ve eşyasız efekt reddedilir", () => {
    const ctx = { open, owned, rules };
    const code = (d: Parameters<typeof decorProblem>[0]) => decorProblem(d, ctx)?.code;
    expect(code({ show1: { itemId: "decor-show-paper", text: null } })).toBe("place_locked");
    expect(code({ led1: { itemId: "decor-led-green", text: null } })).toBe("not_owned");
    expect(code({ board1: { itemId: "decor-led-red", text: null } })).toBe("wrong_kind");
    expect(code({ board1: { itemId: null, text: "x".repeat(37) } })).toBe("text_too_long");
    expect(code({ endBanner1: { itemId: null, text: "a" } })).toBe("item_required");
  });
});

describe("örnek maç süsü", () => {
  it("şemaya uyar", () => {
    expect(MatchDecorSchema.parse(SAMPLE_MATCH_DECOR)).toEqual(SAMPLE_MATCH_DECOR);
  });
});
