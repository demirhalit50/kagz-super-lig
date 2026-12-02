import { describe, expect, it } from "vitest";
import { secretSeed } from "./secret-seed";

describe("gizli anahtarlı tohum", () => {
  it("aynı etiket ve anahtar her zaman aynı tohumu verir", () => {
    expect(secretSeed("kagz-development:1:2:p1", "anahtar-a")).toBe(
      secretSeed("kagz-development:1:2:p1", "anahtar-a"),
    );
  });

  it("etiket ya da anahtar değişince tohum değişir", () => {
    const base = secretSeed("kagz-squad-fill:1:c1:0", "anahtar-a");
    expect(secretSeed("kagz-squad-fill:1:c1:1", "anahtar-a")).not.toBe(base);
    expect(secretSeed("kagz-squad-fill:1:c1:0", "anahtar-b")).not.toBe(base);
  });

  it("tohum etiketin kendisini içermez", () => {
    const seed = secretSeed("kagz-replacement:3:p9", "anahtar-a");
    expect(seed).toMatch(/^[0-9a-f]{64}$/);
    expect(seed).not.toContain("kagz");
  });
});
