import { describe, expect, it } from "vitest";
import { FORMATION_LAYOUTS, POSITION_ROLES, rolesWithoutPosition } from "./formation";
import { FORMATIONS } from "./tactic";

describe("formasyon tablosu", () => {
  it.each(FORMATIONS)("%s: 11 yuva, ilki kaleci, varsayılan rol mevkiye uygun", (f) => {
    const slots = FORMATION_LAYOUTS[f];
    expect(slots).toHaveLength(11);
    expect(slots[0]!.position).toBe("GK");
    expect(slots.filter((s) => s.position === "GK")).toHaveLength(1);
    for (const s of slots) {
      expect(POSITION_ROLES[s.position]).toContain(s.role);
      expect(s.x).toBeGreaterThanOrEqual(0);
      expect(s.x).toBeLessThanOrEqual(1);
    }
  });

  it("her rol en az bir mevkide seçilebilir", () => {
    expect(rolesWithoutPosition()).toEqual([]);
  });
});
