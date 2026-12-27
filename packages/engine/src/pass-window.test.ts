import { it, expect } from "vitest";
import type { MatchContext } from "./context";
import { hasExit, readWindow } from "./pass-window";
import { zoneKey, type Zone } from "./zones";
const to: Zone = { band: 2, lane: 1 };
const setup = () => {
  const slots = Array.from({ length: 11 }, () => ({ x: 0.6, y: 0.5 }));
  const home = [
    50, 340, 500, 340, 650, 340, 610, 410, 680, 300, 250, 490, 260, 300, 270, 200, 310, 490, 390,
    130, 400, 180,
  ];
  const away = [
    1000, 340, 580, 340, 810, 200, 850, 440, 810, 540, 760, 260, 770, 490, 790, 90, 880, 610, 820,
    110, 840, 150,
  ];
  const team = {
    side: "home",
    ins: { transition: "direct" },
    sentOffAt: Array(11).fill(Infinity),
    players: [],
    personalOwners: [],
    personal: [],
    slots,
    attackWeights: { [zoneKey(to)]: [0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0] },
    attrs: slots.map(() => ({ physical: { pace: 14 }, mental: { decisions: 17, vision: 17 } })),
  };
  return {
    t: 10,
    zone: to,
    holder: 1,
    pending: [],
    pos: "home",
    keyframes: [{ phase: "open" }],
    teams: { home: team, away: { ...team, side: "away" } },
    lab: { frame: { t: 10, home, away, ball: [500, 340] } },
  } as unknown as MatchContext;
};
it("gölgedeki alıcı yerine aynı bölgedeki açık çapraz desteği bulur", () => {
  const c = setup();
  expect(readWindow(c, to, 2, -1, 2)).toBe(3);
  expect(readWindow(c, to, 3, -1, 2)).toBe(3);
  expect(readWindow(c, to, 2, 3, 2)).toBe(2);
});
it("üçüncü oyuncunun çıkış koridoru ve açısı açık olmalı", () => {
  expect(hasExit([50, 34], [61, 41], [[68, 30]], [])).toBe(true);
  expect(hasExit([50, 34], [61, 41], [[68, 30]], [[64.5, 35.5]])).toBe(false);
  expect(hasExit([50, 34], [61, 41], [[72, 48]], [])).toBe(false);
});
it("kart, özel markaj, ofsayt, ulaşılamayan destek ve kapalı hat alternatif değildir", () => {
  for (const reason of ["card", "mark", "offside", "far", "blocked", "order"]) {
    const c = setup(),
      f = c.lab!.frame!;
    if (reason === "card") c.teams.home.sentOffAt[3] = 5;
    if (reason === "mark") c.teams.home.doubleMarkedSlot = 3;
    if (reason === "offside") f.home[6] = 920;
    if (reason === "far") f.home[7] = 620;
    if (reason === "blocked") f.away.splice(4, 2, 555, 375);
    if (reason === "order")
      c.teams.home.personal[3] = { ...c.teams.home.personal[3]!, positioning: "holdPosition" };
    expect(readWindow(c, to, 2, -1, 2), reason).toBe(2);
  }
});
it("iki hücum yönünde de aynı kararı verir", () => {
  const c = setup(),
    f = c.lab!.frame!;
  const turn = (a: number[]) => a.map((v, i) => (i % 2 ? 680 : 1050) - v);
  [f.home, f.away] = [turn(f.away), turn(f.home)];
  f.ball = [550, 340];
  c.pos = "away";
  expect(readWindow(c, to, 2, -1, 2)).toBe(3);
});
it("kontra, duran top ve ceza sahası pasını değiştirmez", () => {
  const c = setup();
  expect(readWindow(c, { ...to, band: 4 }, 2, -1, 2)).toBe(2);
  expect(readWindow({ ...c, onCounter: true }, to, 2, -1, 2)).toBe(2);
  expect(readWindow({ ...c, inTransition: true }, to, 2, -1, 2)).toBe(2);
  expect(readWindow({ ...c, lab: undefined }, to, 2, -1, 2)).toBe(2);
});

import { simulateMatch } from "./simulate";
import { makeBalancedTeams, relabel } from "./test-helpers";
import { replayVerification } from "./verify";
import { ENGINE_VERSION, type EngineTeam } from "./types";
it("taktik maçında tekrar, kimlik değişimi ve önceki sürümün doğrulaması", () => {
  const [h, a] = makeBalancedTeams("pas-31", 2) as [EngineTeam, EngineTeam];
  const config = { tacticalMovement: true, matchLengthSeconds: 720, substitutions: true };
  const seed = "pas-seed";
  const r = simulateMatch(h, a, seed, config);
  const other = simulateMatch(relabel(h, "cc", "C"), relabel(a, "dd", "D"), seed, config);
  const trace = (m: typeof r) =>
    m.events.map((e) => [e.side, e.t, e.zone, e.type, e.xg, e.snapshot.ball]);
  expect(trace(r)).toEqual(trace(other));
  for (const legacy of ["0.66.0", "0.67.0", "0.68.0", null]) {
    const m = legacy
      ? simulateMatch(h, a, seed, {
          ...config,
          legacyReceiver066: legacy === "0.66.0",
          legacyRuns067: legacy === "0.67.0",
          legacyCover068: legacy === "0.68.0",
        })
      : r;
    expect(
      replayVerification({
        input: { home: h, away: a, config },
        seed,
        engineVersion: legacy ?? ENGINE_VERSION,
        score: m.score,
        stats: m.stats,
      }),
    ).toMatchObject({ ok: true, sameEngineVersion: !legacy });
  }
}, 60000);
