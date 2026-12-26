import type { MatchEvent, PositionFrame } from "@kagz/shared";
import { expect, it } from "vitest";
import { motionWindow } from "./motion";
import { playFrame, trackOf, describePlay } from "./play-track";
import { chooseKind, flutter, STYLES, type StrikeContext } from "./shot-kinds";
import { spillChance, spillHeight } from "./spill";

const lineup = (side: string) =>
  Array.from({ length: 11 }, (_, slot) => ({
    playerId: side + slot,
    slot,
    position: slot ? "CB" : "GK",
  }));
const lineups = { home: lineup("h"), away: lineup("a") } as never;
const HIT = 11;

/** Uzaktan sert şut; kayıtta kaleci tutar, yarım saniye sonra `to` noktasına atar. */
function match(seq: number, to: [number, number], land: number) {
  const events = [
    { seq, t: 10, type: "shot", side: "home", playerId: "h9", shotKind: "foot", xg: 0.15 },
    { seq: seq + 1, t: HIT, type: "save", side: "away", playerId: "a0" },
    { seq: seq + 2, t: 12, type: "pass", side: "away", playerId: "a0", targetPlayerId: "a5" },
    { seq: seq + 3, t: land, type: "pass", side: "away", playerId: "a5", targetPlayerId: "a6" },
  ] as unknown as MatchEvent[];
  const frames = Array.from({ length: 50 }, (_, i): PositionFrame => {
    const t = i * 0.5;
    const home = Array.from({ length: 22 }, (_, k) => (k % 2 ? 60 + 25 * k : 500));
    const away = Array.from({ length: 22 }, (_, k) => (k % 2 ? 60 + 25 * k : 700));
    home.splice(18, 2, 794, 340); // h9
    home.splice(14, 2, 900, 380); // h7: ceza sahasındaki rakip
    away.splice(0, 2, 1020, 340);
    away.splice(4, 2, 930, 290); // a2 ve a3: savunmanın ortası
    away.splice(6, 2, 935, 400);
    away.splice(10, 2, to[0] + 6, to[1]); // a5: pasın alıcısı
    const shot = Math.min(1, Math.max(0, t - 10));
    const out = Math.min(1, Math.max(0, (t - 12) / (land - 12)));
    const ball: [number, number] =
      t <= 12 ? [800 + 214 * shot, 340] : [1014 + (to[0] - 1014) * out, 340 + (to[1] - 340) * out];
    return { t, home, away, ball } as PositionFrame;
  });
  describePlay(frames, events, lineups, true);
  return { events, frames, spill: trackOf(frames, 0.5).spills[0] };
}
/** Bu yerleşimde topun seken ilk sırası. */
const spilled = (to: [number, number], land: number) => {
  for (let seq = 1; seq < 200; seq += 4) {
    const m = match(seq, to, land);
    if (m.spill) return { ...m, spill: m.spill };
  }
  throw new Error("seken top yok");
};

it("yumuşak şut tutulur, sertleştikçe top daha çok seker", () => {
  expect(spillChance(50)).toBeLessThan(0.1);
  expect(spillChance(110)).toBeGreaterThan(spillChance(80));
  expect(spillChance(220)).toBeGreaterThan(0.6);
  let kept = 0;
  let loose = 0;
  for (let seq = 1; seq < 200; seq += 4)
    if (match(seq, [600, 420], 15.5).spill) loose++;
    else kept++;
  expect(kept).toBeGreaterThan(5);
  expect(loose).toBeGreaterThan(15);
});

it.each([
  ["yakındaki alıcı topa kendisi koşar", [870, 440], 15],
  ["uzağa giden topu en yakın savunmacı uzaklaştırır", [600, 420], 15.5],
] as const)("%s; top ve oyuncular sıçramaz, sonuç kayıttaki gibidir", (_, to, land) => {
  const { events, frames, spill } = spilled([...to], land);
  const input = structuredClone(frames);
  expect(spill.keeper).toEqual({ side: "away", slot: 0 });
  expect(spill.receiver.side).toBe("away");
  expect(spill.clear === undefined).toBe(to[0] > 800);
  expect(spill.receiver.slot === 5).toBe(to[0] > 800);
  // Rakip de topa gelir, savunmacının gerisinde kalır.
  expect(spill.runners.some((r) => r.who.side === "home")).toBe(true);
  const j = 2 * spill.receiver.slot;
  const met = playFrame(frames, spill.met - 0.001, 0.5)!;
  expect(Math.hypot(met.ball[0] - met.away[j]!, met.ball[1] - met.away[j + 1]!)).toBeLessThan(9);
  let before = playFrame(frames, spill.hit, 0.5)!;
  for (let t = spill.hit + 0.02; t < land + 1; t += 0.02) {
    const now = playFrame(frames, t, 0.5)!;
    expect(Math.hypot(now.ball[0] - before.ball[0], now.ball[1] - before.ball[1])).toBeLessThan(8);
    for (const side of ["home", "away"] as const)
      for (let k = 2; k < 22; k += 2)
        expect(
          Math.hypot(now[side][k]! - before[side][k]!, now[side][k + 1]! - before[side][k + 1]!),
        ).toBeLessThan(2.2);
    before = now;
  }
  // Pasın kayıttaki varışı değişmez.
  const end = playFrame(frames, land, 0.5)!.ball;
  expect(Math.hypot(end[0] - to[0], end[1] - to[1])).toBeLessThan(12);
  expect(frames).toEqual(input);
  // Kaleci topu iter, kayıttaki elle dağıtımı oynanmaz.
  const { actions } = motionWindow(events, lineups, frames, 0.5, 11, false);
  const save = actions.find((a) => a.shotSeq !== undefined)!;
  expect(save.parry).toBe(true);
  expect(save.spill).toBe(spill.met);
  expect(actions.some((a) => a.kind === "keeperThrow")).toBe(false);
  if (spill.clear)
    expect(actions.some((a) => a.kind === "kick" && a.slot === spill.receiver.slot)).toBe(true);
});

it("seken top eldiven yüksekliğinden düşer, sekerek savunmacının ayağına iner", () => {
  expect(spillHeight(1.2, 0, 1.2)).toBeCloseTo(1.2);
  expect(spillHeight(1.2, 1.2, 1.2)).toBeCloseTo(0);
  for (let t = 0; t < 1.2; t += 0.01) {
    expect(spillHeight(1.2, t, 1.2)).toBeGreaterThanOrEqual(0);
    expect(spillHeight(1.2, t, 1.2)).toBeLessThan(1.3);
  }
});

it("dış ayak falsosu ve ölü yaprak uzaktan, uygun koşuda seçilir", () => {
  const far: StrikeContext = {
    foot: 1,
    power: 0.95,
    distance: 24,
    height: 1.2,
    freeKick: false,
    penalty: false,
    speed: 3,
    lateral: 0.8,
    offset: 0.2,
    nearest: 4,
    angle: 0.2,
    duration: 1,
  };
  const kinds = Array.from({ length: 100 }, (_, i) => chooseKind({ ...far, seed: i / 100 }, 0.1));
  const share = (k: string) => kinds.filter((v) => v === k).length;
  expect(share("trivela")).toBeGreaterThan(15);
  expect(share("leaf")).toBeGreaterThan(10);
  expect(chooseKind({ ...far, distance: 9, range: 9, seed: 0.95 }, 0.1)).not.toBe("trivela");
  // Dış ayak iç ayağın tersine döner.
  expect(STYLES.trivela.arc * STYLES.curl.arc).toBeLessThan(0);
  expect(flutter("leaf", 0)[0]).toBeCloseTo(0);
  expect(flutter("leaf", 1)[0]).toBeCloseTo(0);
});
