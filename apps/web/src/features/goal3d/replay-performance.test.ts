import { frameMeter } from "./frame-meter";
import { broadcastBody } from "./broadcast-body";
import { ResolutionPace } from "./resolution";
import { expect, it, vi } from "vitest";
import { Vector3, InstancedMesh, PlaneGeometry, Uint16BufferAttribute } from "three";
import { replayStepper } from "./replay-step";
import { buildStands } from "./stands";

it("normal ve ağır çekim için ekran hızından bağımsız süre", () => {
  for (const fps of [10, 15, 30, 60, 120]) {
    const tick = replayStepper();
    let seconds = 0;
    for (let i = 0; i <= fps * 10; i++) seconds += tick((i * 1000) / fps, true);
    expect(seconds).toBeGreaterThanOrEqual(9.89);
    expect(seconds).toBeLessThan(10.01);
  }
});

it("tek takılmayı yayar, duraklamayı ve gizli sekmeyi biriktirmez", () => {
  const tick = replayStepper();
  tick(0, true);
  expect(tick(130, true)).toBe(0.05);
  expect(tick(146, true)).toBeLessThan(0.019);
  tick(160, false);
  expect(tick(50000, true, true)).toBe(0);
  expect(tick(50016, true)).toBe(0.016);
});

it("geniş planda aynı koltukları ve taraftar hareketlerini daha az üçgenle çizer", () => {
  const kit = { primary: "#1166ff", secondary: "#ffffff" };
  const stands = buildStands(kit, kit);
  const seat = stands.group.children.find((m): m is InstancedMesh => m instanceof InstancedMesh)!;
  const eye = new Vector3(0, 20, 0);
  stands.setView(eye, 5);
  const medium = seat.geometry;
  stands.setView(eye, 5, 12);
  expect(seat.geometry.index!.count).toBeLessThan(medium.index!.count);
  expect(seat.geometry.getAttribute("aWho")).toBe(medium.getAttribute("aWho"));
  stands.setView(eye, 5, 200);
  expect(seat.geometry).toBe(medium);
  stands.disposeInactive();
});

it("uzak gövde dizisi aynı kemik ve kaplama verisini kullanır, yakın diziyi değiştirmez", () => {
  const g = new PlaneGeometry(1, 1, 80, 80);
  g.setAttribute("skinIndex", new Uint16BufferAttribute(new Uint16Array(81 * 81 * 4), 4));
  const count = g.index!.count;
  const low = broadcastBody(g);
  expect(low.index!.count).toBeGreaterThan(0);
  expect(low.index!.count).toBeLessThan(count);
  expect(low.getAttribute("skinIndex")).toBe(g.getAttribute("skinIndex"));
  expect(low.getAttribute("uv")).toBe(g.getAttribute("uv"));
  expect(g.index!.count).toEqual(count);
  expect(broadcastBody(g)).toBe(low);
});

it("masaüstünde 45 FPS sürerse yükü azaltır, 60 FPS'de sabit kalır", () => {
  for (const fps of [45, 60]) {
    const pace = new ResolutionPace();
    for (let i = 1; i < fps * 3; i++) pace.sample((i * 1000) / fps, false, 3);
    expect(pace.step).toBe(fps === 45 ? 1 : 0);
  }
});

it("FPS ölçeri yinelenen çizimi saymaz ve çıkışta temizler", () => {
  const canvas = document.createElement("canvas");
  const wrap = document.createElement("div");
  wrap.append(canvas);
  const original = location.href;
  let next: FrameRequestCallback = () => {};
  const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    next = cb;
    return 1;
  });
  try {
    history.replaceState(null, "", "?fps=1");
    const meter = frameMeter(canvas)!;
    for (let i = 0; i <= 100; i++) {
      meter.frame();
      meter.frame();
      next(20 * i);
    }
    expect(raf).toHaveBeenCalledTimes(101);
    expect(wrap.textContent).toContain("50.0 FPS");
    meter.dispose();
    expect(wrap.childElementCount).toBe(1);
  } finally {
    history.replaceState(null, "", original);
    raf.mockRestore();
  }
});
