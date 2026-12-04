import { describe, expect, it } from "vitest";
import { ATTRIBUTE_DISPLAY_MAX, displayAttribute } from "./attribute-scale";

describe("özellikler 100 üzerinden", () => {
  it("1–20 değer ×5 ile gösterilir; ortalamalar tam sayıya yuvarlanır", () => {
    expect(ATTRIBUTE_DISPLAY_MAX).toBe(100);
    expect(displayAttribute(1)).toBe(5);
    expect(displayAttribute(14)).toBe(70);
    expect(displayAttribute(20)).toBe(100);
    expect(displayAttribute(14.5)).toBe(73);
    expect(displayAttribute(12.43)).toBe(62);
  });
});
