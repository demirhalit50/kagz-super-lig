import { expect, it } from "vitest";
import type { MatchContext } from "./context";
import { approachDepth, finishWindow, finishSide, receptionX, diagonalTarget } from "./finish-plan";
import { timedReceiver, reviewRun, supportBand } from "./tactical-lab";

function context(x: number) {
  const home = Array(22).fill(0),
    away = Array(22).fill(0);
  home[2] = x;
  home[3] = 340;
  home[4] = 920;
  home[5] = 365;
  home[6] = 809;
  home[7] = 348;
  away[0] = 1020;
  away[2] = 840;
  return {
    t: 21,
    pos: "home",
    holder: 1,
    pending: [],
    keyframes: [{ phase: "open" }],
    lab: {
      frame: { home, away, ball: [x, 340] },
      skipped: new Set(),
      calls: new Set(),
      probes: [],
    },
    teams: {
      home: {
        side: "home",
        ins: { passingStyle: 3 },
        players: [{}, { id: "A" }],
        attrs: [{}, { mental: { vision: 14, decisions: 13 } }],
        sentOffAt: Array(11).fill(Infinity),
      },
      away: { side: "away", ins: { defensiveLine: 5 }, sentOffAt: Array(11).fill(Infinity) },
    },
  } as unknown as MatchContext;
}
it("taşıma hedefini kaleye yürütmek yerine baskıyla daha erken hazırlar", () => {
  expect(approachDepth(4, 0, 8, true)).toBeCloseTo(11.8);
  expect(approachDepth(4, 0, 1, true)).toBeGreaterThan(approachDepth(4, 0, 8, true));
});
it("kanadı ve uzaktan hazırlığı kısıtlamaz", () => {
  expect(approachDepth(3, -19, 2, true)).toBe(3);
  expect(approachDepth(20, 3, 1, false)).toBe(20);
});
it("ara pas koşusu taşıma hedefinden ileride olabilir", () => {
  expect(approachDepth(4, 3, 6, false)).toBeLessThan(approachDepth(4, 3, 6, true));
});
it("penaltı noktasında ve yakın mesafede vuruşu açık tutar", () => {
  for (const d of [4, 11]) {
    const plan = finishWindow(d, true, 0.7, 0.6);
    expect(plan.shot).toBeGreaterThan(1);
    expect(plan.carry).toBeLessThan(0.1);
  }
  expect(finishWindow(21, true, 0.7, 0.6).shot).toBeGreaterThan(
    finishWindow(21, false, 0.7, 0.6).shot,
  );
});
it("iki köşeyi kullanır ve kale içinde kalır", () => {
  const shots = Array.from({ length: 50 }, (_, i) => finishSide(5, 18, i));
  expect(Math.max(...shots)).toBeGreaterThan(2);
  expect(Math.min(...shots)).toBeLessThan(-2);
  expect(shots.every((v) => Math.abs(v) < 3.66)).toBe(true);
});
it("erken koşan yerine uygun ikinci oyuncuyu seçer, kırmızı kartlıyı seçmez", () => {
  const c = context(730);
  expect(timedReceiver(c, 2)).toBe(3);
  c.teams.home.sentOffAt[3] = 10;
  expect(timedReceiver(c, 2)).toBe(2);
});
it("taç ve aut muaf, açık oyun ve serbest vuruş denetlenir", () => {
  const c = context(730);
  for (const phase of ["throwIn", "goalKick", "corner", "freeKick", "open"]) {
    Object.assign(c, { keyframes: [{ phase }] });
    reviewRun(c, 2);
  }
  expect(c.lab!.probes).toHaveLength(2);
});
it("çelişkili karede erken koşuyu tekrarlamaz, gerideki desteğe döner", () => {
  const c = context(730);
  c.lab!.skipped.add(0);
  Object.assign(c.lab!.frame!.home, { 8: 630, 9: 330 });
  expect(timedReceiver(c, 2)).toBe(4);
});
it("geri pasta iki kaleci de öne çıkar, rakibin topunda yerini korur", () => {
  expect(receptionX(3, 105, 11, 0, 4)).toBe(8.5);
  expect(receptionX(102, 105, 11, 11, 16)).toBe(96.5);
  expect(receptionX(3, 105, 11, 0, 16)).toBe(3);
  expect(receptionX(102, 105, 11, 11, 4)).toBe(102);
});
it("çapraz koşuda süreyi ve mevcut koşu açısını korur", () => {
  expect(diagonalTarget(27, 28, 9, 3, 6)).toBeCloseTo(31.9);
  expect(diagonalTarget(41, 40, 9, 3, 6)).toBeCloseTo(36.1);
  expect(diagonalTarget(27, 28, 9, 1, 6)).toBeNull();
  expect(diagonalTarget(27, 33, 9, 3, 6)).toBeNull();
});

it("yüksek pres kırıldığında yalnız boş ve ulaşılabilir bağlantıya çıkar", () => {
  const c = context(250);
  Object.assign(c, { zone: { band: 1, lane: 1 }, pending: [{ type: "pass", side: "home" }] });
  Object.assign(c.teams.home.ins, { passingStyle: 1 });
  Object.assign(c.teams.away.ins, { pressing: 5 });
  expect(supportBand(c, 1)).toBe(1);
  const frame = c.lab!.frame!;
  Object.assign(frame.home, { 4: 385, 5: 387 });
  expect(supportBand(c, 1)).toBe(2);
  Object.assign(frame.away, { 2: 381, 3: 386 });
  expect(supportBand(c, 1)).toBe(1);
  Object.assign(frame.away, { 2: 252, 3: 341 });
  expect(supportBand(c, 1)).toBe(1);
});
