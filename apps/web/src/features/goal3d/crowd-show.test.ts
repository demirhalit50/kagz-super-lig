import { describe, expect, it, vi } from "vitest";
import { crowdShow } from "./crowd-show";

// Test ortamında 2D tuval yok: her çağrıyı yutan sahte bağlam (desen çizimi burada önemsiz).
const noop: unknown = new Proxy(() => noop, {
  get: () => noop,
  set: () => true,
  apply: () => noop,
});
vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(noop as never);

describe("tribün şovu", () => {
  const show = crowdShow({
    home: { primary: "#1e88e5", secondary: "#ffffff" },
    away: { primary: "#c62828", secondary: "#000000" },
    teamNames: { home: "Mavi", away: "Kırmızı" },
  });

  it("iki kale arkasında koreografi, ev sahibi tarafında meşale", () => {
    const tifos = show.group.children.filter((o) => o.name === "Tifo");
    expect(tifos).toHaveLength(2);
    // Ev sahibi batıda (x < 0), deplasman doğuda.
    const xs = tifos.map((t) =>
      (t as import("three").Mesh).geometry.getAttribute("position").getX(0),
    );
    expect(Math.min(...xs)).toBeLessThan(-60);
    expect(Math.max(...xs)).toBeGreaterThan(60);
  });

  it("konfeti golde atan takımın kale arkasına atılır", () => {
    show.update(10, 10, "away");
    const points = show.group.children.find(
      (o) =>
        (o as import("three").Points).isPoints &&
        o.children.length === 0 &&
        (o as import("three").Points).geometry.getAttribute("color"),
    ) as import("three").Points;
    const pos = points.geometry.getAttribute("position");
    let east = 0;
    for (let i = 0; i < pos.count; i++) if (pos.getX(i) > 0) east++;
    expect(east).toBe(pos.count);
    show.dispose();
  });
});
