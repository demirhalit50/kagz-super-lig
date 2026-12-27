import { ResolutionPace } from "./resolution";
import { describe, expect, it } from "vitest";
import { broadcastDistance, broadcastFov, broadcastZoom, fieldScale } from "./scene";

const horizontal = (fov: number, aspect: number) =>
  2 * Math.atan(Math.tan((fov / 2) * (Math.PI / 180)) * aspect) * (180 / Math.PI);

describe("3D yayın kamerası", () => {
  it("16:9 ve daha dar tuvalde açı değişmez", () => {
    expect(broadcastFov(16 / 9)).toBe(40);
    expect(broadcastFov(4 / 3)).toBe(40);
    expect(broadcastFov(9 / 16)).toBe(40);
  });

  it("geniş tuvalde (telefonda yatay sahne) yatay görüş 16:9'daki kadar kalır, oyuncular büyür", () => {
    const phone = 774 / 236;
    const fov = broadcastFov(phone);
    expect(horizontal(fov, phone)).toBeCloseTo(horizontal(40, 16 / 9), 5);
    // Oyuncunun ekrandaki boyu tan(açı/2) ile ters orantılı: en az 1,7 kat büyür.
    const grow = Math.tan((40 / 2) * (Math.PI / 180)) / Math.tan((fov / 2) * (Math.PI / 180));
    expect(grow).toBeGreaterThan(1.7);
  });

  it("çok geniş tuvalde açı alt sınırın altına inmez", () => {
    expect(broadcastFov(6)).toBe(20);
    expect(broadcastFov(Number.NaN)).toBe(40);
  });
});

it("yüksek ve dar tuvalde yayın kamerası geri çekilir, alçak telefonda yakın kalır", () => {
  const desktop = broadcastZoom(1108, 552);
  expect(desktop).toBeCloseTo(1.85);
  expect(broadcastZoom(774, 236)).toBeLessThan(1.15);
  expect(broadcastZoom(560, 560)).toBeGreaterThan(desktop);
  expect(broadcastZoom(1, 1)).toBeLessThan(1.5);
});

it("ayaktaki topa yaklaşır, uzak ve yüksek paslarda kadraj açılır", () => {
  expect(broadcastDistance(2, 0.5, 0)).toBeCloseTo(0.8);
  expect(broadcastDistance(12, 1, 0)).toBeGreaterThan(0.8);
  expect(broadcastDistance(21, 1, 0)).toBeCloseTo(1.05);
  expect(broadcastDistance(2, 9, 0)).toBeCloseTo(1.05);
  expect(broadcastDistance(0, 1, 3)).toBeCloseTo(1.05);
});
it("küçük tuvali netleştirirken hafif mod ve büyük ekran yükünü sınırlar", () => {
  expect(fieldScale(900, 480, 1, false)).toBe(1.5);
  expect(fieldScale(1920, 1080, 1, false)).toBe(1.24);
  expect(fieldScale(1920, 1080, 1, false, 1)).toBe(1);
  expect(fieldScale(900, 480, 2, false)).toBe(2);
  expect(fieldScale(2560, 1440, 2, false)).toBe(1);
  // Telefon: ekranın keskinliğine yaklaşır ama 2 katı ve piksel bütçesini aşmaz.
  expect(fieldScale(700, 390, 3, true)).toBe(2);
  expect(fieldScale(900, 480, 3, true)).toBe(1.73);
  expect(fieldScale(900, 480, 1, true)).toBe(1);
});
it("kare hızı düşünce çözünürlük adım adım iner, 1 katın altına inmez", () => {
  expect(fieldScale(700, 390, 3, true, 1)).toBe(1.6);
  expect(fieldScale(700, 390, 3, true, 2)).toBe(1.28);
  expect(fieldScale(700, 390, 3, true, 3)).toBe(1.02);
  expect(fieldScale(900, 480, 3, true, 3)).toBe(1);
});

describe("otomatik çözünürlük", () => {
  function monitor(low = false, maxStep = 3) {
    const pace = new ResolutionPace();
    let time = 1;
    pace.sample(time, low, maxStep);
    return (frames: number, dt: number) => {
      for (let i = 0; i < frames; i++) pace.sample((time += dt), low, maxStep);
      return pace.step;
    };
  }
  it("yük düşünce birer adım geri çıkar, sınırda gidip gelmez", () => {
    const run = monitor();
    expect(run(70, 30)).toBe(1);
    expect(run(150, 31)).toBe(2);
    expect(run(600, 21)).toBe(2);
    expect(run(510, 16)).toBe(1);
    expect(run(670, 16)).toBe(0);
  });
  it("tek takılma kaliteyi düşürmez, sürekli çok yavaş kareler düşürür", () => {
    const run = monitor();
    expect(run(1, 450)).toBe(0);
    expect(run(120, 16)).toBe(0);
    expect(run(20, 410)).toBe(1);
  });
  it("mobilde kararlı 30 fps ve arka plan arası düşüşe yol açmaz", () => {
    const run = monitor(true, 1);
    expect(run(200, 34)).toBe(0);
    expect(run(1, 8000)).toBe(0);
    expect(run(250, 50)).toBe(1);
    expect(run(350, 33)).toBe(0);
  });
  it("başarısız bir yükseltmeden sonra yeniden denemeyi geciktirir", () => {
    const run = monitor();
    expect(run(50, 40)).toBe(1);
    expect(run(660, 16)).toBe(0);
    expect(run(115, 40)).toBe(1);
    expect(run(670, 16)).toBe(1);
    expect(run(510, 16)).toBe(0);
  });
});
