import { describe, expect, it } from "vitest";
import { POSITIONS } from "./player";
import { keyAttributesFor } from "./slot-ability";

describe("öne çıkan özellikler", () => {
  it("mevkinin MY'sinde en ağır dört özellik; eşitlikte tablo sırası", () => {
    expect(keyAttributesFor("GK")).toEqual(["reflexes", "handling", "gkPositioning", "rushingOut"]);
    expect(keyAttributesFor("CB")).toEqual(["positioning", "heading", "tackling", "strength"]);
    expect(keyAttributesFor("CM")).toEqual(["passing", "tackling", "decisions", "vision"]);
    expect(keyAttributesFor("ST")).toEqual(["heading", "shooting", "composure", "positioning"]);
    expect(keyAttributesFor("LW")).toEqual(keyAttributesFor("RW"));
    for (const p of POSITIONS) expect(new Set(keyAttributesFor(p)).size).toBe(4);
  });
});
