import { describe, expect, it } from "vitest";
import { cheerAmount, crowdSeats, END_GAP, SIDE_GAP, STAND_ROWS, standRows } from "./stands";

describe("3D tribün ve seyirci", () => {
  it("dört kenarda basamaklar; sahanın ve kale arkası kamerasının dışında", () => {
    const rows = standRows();
    expect(rows).toHaveLength(4 * STAND_ROWS);
    for (const r of rows) {
      const [x, , z] = r.center;
      const [sx, , sz] = r.size;
      const inX = Math.abs(x) - sx / 2;
      const inZ = Math.abs(z) - sz / 2;
      // Kenar ya taç çizgisinin SIDE_GAP ötesinde ya da kale çizgisinin END_GAP ötesinde.
      expect(inZ >= 34 + SIDE_GAP - 1e-9 || inX >= 52.5 + END_GAP - 1e-9).toBe(true);
    }
    // Kale arkası kamerası (kale çizgisinin 22 m gerisi) tribünün içinde kalmaz.
    expect(END_GAP).toBeGreaterThan(22);
    // Arka sıralar daha yüksek.
    const north = rows.filter((r) => r.side === "north");
    expect(north[STAND_ROWS - 1]!.size[1]).toBeGreaterThan(north[0]!.size[1]);
  });

  it("seyirci rastgelesiz; kale arkaları kendi takımının, yanlar çoğunlukla ev sahibinin", () => {
    const seats = crowdSeats();
    expect(seats).toEqual(crowdSeats());
    expect(seats.length).toBeGreaterThan(1500);
    // Telefonda akıcı kalsın: binlerce, on binlerce değil.
    expect(seats.length).toBeLessThan(5000);
    const west = seats.filter((s) => s.x < -52.5 - END_GAP + 1);
    const east = seats.filter((s) => s.x > 52.5 + END_GAP - 1);
    expect(west.length).toBeGreaterThan(0);
    expect(west.every((s) => s.fan === "home")).toBe(true);
    expect(east.every((s) => s.fan === "away")).toBe(true);
    const sides = seats.filter((s) => Math.abs(s.z) > 34 + SIDE_GAP - 1);
    const home = sides.filter((s) => s.fan === "home").length / sides.length;
    expect(home).toBeGreaterThan(0.6);
    expect(home).toBeLessThan(0.8);
    for (const s of seats) {
      expect(s.phase).toBeGreaterThanOrEqual(0);
      expect(s.phase).toBeLessThan(Math.PI * 2);
    }
  });

  it("golde seyirci zıplar, 6 sn'de söner; kavgada zıplamaz", () => {
    expect(cheerAmount(99, 100)).toBe(0);
    expect(cheerAmount(100, 100)).toBe(0);
    expect(cheerAmount(100.3, 100)).toBeCloseTo(0.95);
    expect(cheerAmount(103, 100)).toBeCloseTo(0.5);
    expect(cheerAmount(106.1, 100)).toBe(0);
    expect(cheerAmount(100.3, null)).toBe(0);
  });
});
