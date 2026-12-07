import { describe, expect, it } from "vitest";
import { SETTINGS } from "./defaults";

describe("auction.pool", () => {
  it("varsayılan: olgunlar lig ortalamasından en çok 5 uzak, sapma 2,5", () => {
    const def = SETTINGS["auction.pool"];
    expect(def.schema.parse(def.default)).toMatchObject({ abilitySd: 2.5, abilitySpread: 5 });
  });
});
