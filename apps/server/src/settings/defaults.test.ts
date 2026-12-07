import { describe, expect, it } from "vitest";
import { SETTINGS } from "./defaults";

describe("auction.pool", () => {
  const def = SETTINGS["auction.pool"];

  it("varsayılan: olgunların merkezi lig ortalamasının 3 altı, en çok 5 uzak", () => {
    expect(def.schema.parse(def.default)).toMatchObject({
      abilityOffset: -3,
      abilitySd: 2.5,
      abilitySpread: 5,
    });
  });

  it("abilityOffset'siz eski kayıtlı satır geçerli kalır ve −3 alır", () => {
    const old = {
      abilitySd: 6,
      abilitySpread: 12,
      starShare: 0.1,
      starPotentialMin: 82,
      starPotentialMax: 92,
    };
    expect(def.schema.parse(old)).toEqual({ ...old, abilityOffset: -3 });
  });
});
