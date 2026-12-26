import type { MatchEvent, MatchLineups, PositionFrame } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { mirrorFrame } from "../match/replay";
import { groundPlay, planDuels } from "./duels";
import { createBall, BALL_R } from "./ball";
import { motionWindow } from "./motion";

const initial = {
  home: [{ slot: 1, playerId: "h" }],
  away: [{ slot: 1, playerId: "a" }],
} as unknown as MatchLineups;
const frame: PositionFrame = {
  t: 0,
  home: [0, 0, 500, 340],
  away: [0, 0, 510, 341],
  ball: [505, 340],
};
const frames = Array.from({ length: 11 }, (_, i) => ({ ...frame, t: i * 0.5 }));
function action(type: MatchEvent["type"], t = 2): MatchEvent {
  return {
    type,
    t,
    seq: 0,
    minute: 1,
    side: "home",
    playerId: "h",
    targetPlayerId: "a",
    zone: null,
    xg: null,
    snapshot: frame,
  };
}
const plan = (events: MatchEvent[], data = frames) => planDuels(events, initial, data, 0.5, 0, 5);
describe("Ayakla kontrol ve ikili mücadele", () => {
  it("pas verildiğinde değil top alıcıya ulaştığında kontrol eder", () => {
    const pass = { ...action("pass", 0), playerId: "other", targetPlayerId: "h" };
    const list = plan(
      [pass],
      frames.map((f) => ({ ...f, ball: [505 + Math.max(0, 2 - f.t) * 38, 340] })),
    );
    expect(list).toHaveLength(1);
    expect(list[0]?.at).toBe(2);
    const contact = groundPlay(frame, list, 2, 0);
    const pull = groundPlay(frame, list, 2.2, 0);
    expect(contact.cues.home[1]?.kind).toBe("control");
    expect(pull.frame.ball[0]).toBeLessThan(contact.frame.ball[0]);
    expect(plan([{ ...pass, targetPlayerId: null }])).toEqual([]);
    expect(
      plan(
        [pass, action("shot", 0.4)],
        frames.map((f) => ({ ...f, ball: [f.t < 1 ? 600 : 505, 340] })),
      ),
    ).toEqual([]);
  });
  it("koşan alıcı boşlukta topu önüne alır, pres altında ayağına çeker", () => {
    const pass = { ...action("pass", 0), playerId: "other", targetPlayerId: "h" };
    const receive = (distance: number) => {
      const data = frames.map((f) => ({
        ...f,
        home: [0, 0, 500 + (f.t - 2) * 55, 340],
        away: [0, 0, 500 + distance, 340],
        ball: [505 + Math.max(0, 2 - f.t) * 38, 340] as [number, number],
      }));
      const contacts = plan([pass], data);
      expect(contacts).toHaveLength(1);
      const at = contacts[0]!.at;
      const source = data[4]!;
      const touch = groundPlay(source, contacts, at + 0.2, 0).frame;
      expect(groundPlay(mirrorFrame(source), contacts, at + 0.2, 0, true).frame).toEqual(
        mirrorFrame(touch),
      );
      return touch.ball[0];
    };
    expect(receive(55)).toBeGreaterThan(receive(10) + 1);
  });
  it("çalımda top yön değiştirir, savunmacı ayağını uzatır ve kayıt korunur", () => {
    const list = plan([action("dribble")]);
    const raw = structuredClone(frame);
    const first = groundPlay(frame, list, 1.93, 0);
    const exit = groundPlay(frame, list, 2.2, 0);
    expect(first.cues.home[1]?.kind).toBe("cut");
    expect(first.cues.away[1]?.kind).toBe("reach");
    expect((first.frame.ball[1] - 340) * (exit.frame.ball[1] - 340)).toBeLessThan(0);
    expect(frame).toEqual(raw);
    expect(groundPlay(frame, list, 1.93, 0)).toEqual(first);
  });
  it("aynı noktaya gelen oyuncuları ayırır ve devre değişince hareketi aynalar", () => {
    const list = motionWindow([action("tackle")], initial, frames, 0.5, 2, false).contacts;
    const overlap = { ...frame, away: [...frame.home] };
    const v = groundPlay(overlap, list, 2, 0);
    expect(v.cues.home[1]?.kind).toBe("poke");
    expect(Math.abs(v.frame.home[2]! - v.frame.away[2]!)).toBeGreaterThan(6);
    expect(overlap.away).toEqual(frame.home);
    const swapped = groundPlay(mirrorFrame(overlap), list, 2, 0, true);
    expect(swapped.frame).toEqual(mirrorFrame(v.frame));
    expect(groundPlay(frame, list, 2.15, 0).cues.away[1]?.kind).toBe("stumble");
    expect(groundPlay(frame, list, 1.3, 0).cues.away[1]?.kind).toBe("brace");
  });
  it("uzaktaki savunmacı, yüksek top ve eksik kadro için hamle çizmez", () => {
    const tackle = action("tackle");
    expect(
      plan(
        [tackle],
        frames.map((f) => ({ ...f, home: [0, 0, 550, 340] })),
      ),
    ).toEqual([]);
    expect(
      plan(
        [tackle],
        frames.map((f) => ({ ...f, ballHeight: 9 })),
      ),
    ).toEqual([]);
    expect(planDuels([tackle], null, frames, 0.5, 0, 4)).toEqual([]);
    expect(groundPlay(frame, plan([tackle]), 2, 0.5).frame).toBe(frame);
    expect(plan([action("foul")])).toEqual([]);
  });
  it("ikili mücadeleyi olaydan sonra topa gerçekten yaklaşılan ana kaydırır", () => {
    const list = plan(
      [action("tackle")],
      frames.map((f) => ({ ...f, home: [0, 0, 500 - 30 * Math.max(0, 3 - f.t), 340] })),
    );
    expect(list[0]?.at).toBeGreaterThan(2.75);
    expect(groundPlay(frame, list, 4, 0).frame).toBe(frame);
  });
  it("top çim üzerinde katettiği mesafeyle döner ve kamera sıçramasında sıfırlanır", () => {
    const b = createBall();
    b.move(1, 0, 0, true);
    b.move(1 + BALL_R * Math.PI, 0, 0, false);
    expect(Math.abs(b.mesh.quaternion.z)).toBeCloseTo(1);
    b.move(0, 0, 0, true);
    expect(b.mesh.quaternion.w).toBe(1);
  });
});

describe("Temas mesafesi ve koşudan müdahale", () => {
  const distance = (a: number[], b: number[]) => Math.hypot(a[2]! - b[2]!, a[3]! - b[3]!);
  it("üç oyuncu aynı yerdeyken dengeler, kayıt ve top değişmez", () => {
    const crowd = { ...frame, home: [0, 0, 500, 340, 500, 340], away: [0, 0, 500, 340] };
    const v = groundPlay(crowd, [], 1, 0).frame;
    const third = [0, 0, ...v.home.slice(4)];
    for (const d of [distance(v.home, v.away), distance(v.home, third), distance(third, v.away)])
      expect(d).toBeGreaterThan(7);
    expect(v.ball).toEqual(frame.ball);
    expect(crowd.home[2]).toBe(500);
    expect(groundPlay(mirrorFrame(crowd), [], 1, 0, true).frame).toEqual(mirrorFrame(v));
  });
  it("kırmızı kart gören oyuncunun konumu diğer oyuncuyu itmez", () => {
    const overlap = { ...frame, away: frame.home.slice() };
    const roster = {
      home: [{ playerId: "g" }, { playerId: "h" }],
      away: [{ playerId: "k" }, { playerId: "a" }],
    } as unknown as MatchLineups;
    const v = groundPlay(overlap, [], 1, 0, false, {
      frames,
      interval: 0.5,
      lineups: roster,
      sentOff: new Set(["a"]),
    });
    expect(v.frame).toBe(overlap);
  });
  it("kesişen oyuncular yana açılır ve devre arasında aynalanır", () => {
    const series = frames.map((f) => ({
      ...f,
      home: [0, 0, 500 + 30 * (f.t - 2), 340],
      away: [0, 0, 500 - 30 * (f.t - 2), 340],
    }));
    const data = { frames: series, interval: 0.5 };
    const meeting = series[4]!;
    const v = groundPlay(meeting, [], 2, 0, false, data).frame;
    expect(v.home[2]).toBeCloseTo(500);
    expect(Math.abs(v.home[3]! - v.away[3]!)).toBeGreaterThan(7);
    expect(groundPlay(mirrorFrame(meeting), [], 2, 0, true, data).frame).toEqual(mirrorFrame(v));
  });
  it("aynı yerde bekleyen oyuncular santimetrelik sapmalarda yer değiştirmez", () => {
    const series = frames.map((f) => ({ ...f, away: [0, 0, f.t > 3 ? 490 : 500, 340] }));
    const data = { frames: series, interval: 0.5 };
    const x = (dx: number) =>
      groundPlay({ ...frame, away: [0, 0, 500 + dx, 340] }, [], 2, 0, false, data).frame.home[2]!;
    expect(Math.abs(x(0.1) - x(-0.1))).toBeLessThan(0.25);
  });
  it("hızlı gelen futbolcu kayar, dururken ayakta hamle yapar", () => {
    const series = frames.map((f) => ({ ...f, home: [0, 0, 500 + 64 * (f.t - 2), 340] }));
    const fast = plan([action("tackle")], series);
    expect(plan([action("tackle"), action("pass", 2.4)], series)[0]?.slide).toBe(false);
    expect(groundPlay(frame, fast, 2, 0).cues.home[1]?.kind).toBe("slide");
    const exit = groundPlay(series[5]!, fast, 2.5, 0);
    expect(exit.cues.home[1]?.kind).toBe("slide");
    expect(groundPlay(frame, plan([action("tackle")]), 2, 0).cues.home[1]?.kind).toBe("poke");
    expect(groundPlay(frame, fast, 3.2, 0).cues.home[1]).toBeUndefined();
  });
  it("çalımı sürüş izler, yüksekteki topu ayağa çekmez", () => {
    const list = plan([action("dribble")]);
    expect(groundPlay(frame, list, 2.85, 0).cues.home[1]?.kind).toBe("carry");
    expect(groundPlay(frame, list, 2.85, 1).cues.home[1]).toBeUndefined();
  });
});

it("pas alıcısına yalnızca top yerde ve aynı hızla giderken bağlanır", () => {
  const carrier = { side: "home" as const, slot: 1 };
  const run = frames.map((f, i): PositionFrame => ({
    ...f,
    home: [0, 0, 430 + i * 20, 340],
    ball: [436 + i * 20, 340],
  }));
  const current = run[5]!;
  const motion = { frames: run, interval: 0.5, lineups: initial };
  const cue = (swapped = false, height = 0, sentOff = new Set<string>()) =>
    groundPlay(
      swapped ? mirrorFrame(current) : current,
      [],
      2.5,
      height,
      swapped,
      { ...motion, sentOff },
      carrier,
    ).cues.home[1];
  expect(cue()).toMatchObject({ kind: "carry", weight: 1 });
  expect(cue(true)?.weight).toBeCloseTo(1);
  expect(cue(false, 0.6)).toBeUndefined();
  expect(cue(false, 0, new Set(["h"]))).toBeUndefined();
  // Top alıcının bir an için ayağının dibinde olsa da yanından geçiyor.
  run[4]!.ball[0] -= 70;
  run[6]!.ball[0] += 70;
  expect(cue()).toBeUndefined();
  expect(cue(true)).toBeUndefined();
});

it("iki omuz aynı kuvveti zıt yönde alır, rakip uzaklaşınca baskı biter", () => {
  const close = { ...frame, t: 2, away: [0, 0, 508, 340] };
  const run = frames.map((f) => ({ ...f, away: [0, 0, 508 + Math.max(0, 2 - f.t) * 60, 340] }));
  const motion = { frames: run, interval: 0.5, lineups: initial };
  const carrier = { side: "home" as const, slot: 1 };
  const check = (f: PositionFrame, swapped = false, sentOff = new Set<string>()) =>
    groundPlay(f, [], 2, 0, swapped, { ...motion, sentOff }, carrier).cues;
  const hit = check(close);
  const a = hit.home[1]!.pressure!,
    b = hit.away[1]!.pressure!;
  expect(a.impact).toBeGreaterThan(0.6);
  expect(a.load).toBeCloseTo(b.load);
  expect(a.x).toBeCloseTo(-b.x);
  expect(a.shield).toBe(true);
  expect(b.shield).toBe(false);
  expect(check(mirrorFrame(close), true).home[1]?.pressure?.x).toBeCloseTo(-a.x);
  expect(check(close, false, new Set(["a"])).home[1]?.pressure).toBeUndefined();
  expect(check({ ...close, away: [0, 0, 516, 340] }).home[1]?.pressure).toBeUndefined();
});

it("sert pası alan oyuncu ayağını daha fazla geri çeker", () => {
  const pass = { ...action("pass", 0), playerId: "p", targetPlayerId: "h" };
  const pull = (speed: number) => {
    const contacts = plan(
      [pass],
      frames.map((f) => ({ ...f, ball: [505 + Math.max(0, 2 - f.t) * speed, 340] })),
    );
    const t = contacts[0]!.at;
    return (
      groundPlay(frame, contacts, t, 0).frame.ball[0] -
      groundPlay(frame, contacts, t + 0.16, 0).frame.ball[0]
    );
  };
  expect(pull(180)).toBeGreaterThan(pull(38) + 0.45);
});

it("şut öncesi hızla yaklaşan savunmacı kaymadan son adımda müdahale eder", () => {
  const contacts = plan(
    [action("tackle"), action("shot", 2.48)],
    frames.map((f) => ({ ...f, home: [0, 0, 500 - 65 * Math.max(0, 2 - f.t), 340] })),
  );
  const hit = contacts[0]!;
  expect(hit.at).toBeGreaterThan(1.95);
  expect(hit.close).toBeGreaterThan(0.5);
  expect(groundPlay(frame, contacts, hit.at - 0.21, 0).cues.home[1]?.kind).toBe("brace");
  expect(groundPlay(frame, contacts, hit.at, 0).cues.home[1]?.kind).toBe("poke");
});

it("omuzdan ayrılma iki oyuncuda aynı anda başlar, müdahale uydurmaz", () => {
  const close = { ...frame, t: 2, away: [0, 0, 508, 340] };
  const run = frames.map((f) => ({ ...f, away: [0, 0, 508 + Math.max(0, f.t - 2) * 62, 340] }));
  const copy = structuredClone(run);
  const { cues } = groundPlay(
    close,
    [],
    2,
    0,
    false,
    { frames: run, interval: 0.5, lineups: initial },
    { side: "home", slot: 1 },
  );
  expect(cues.home[1]?.pressure?.release).toBeGreaterThan(0.6);
  expect(cues.away[1]?.pressure?.release).toEqual(cues.home[1]?.pressure?.release);
  expect(cues.away[1]?.kind).toBe("press");
  expect(run).toEqual(copy);
});

it("pası alanın sonraki vuruşu geçse de gelişi yakalar, kayıp ve faulde uzatmaz", () => {
  const pass = { ...action("pass", 0), playerId: "sender", targetPlayerId: "h" };
  const out = { ...action("pass", 1.3), seq: 1, playerId: "h", targetPlayerId: null };
  const run = frames.map((f) => ({
    ...f,
    ball: [505 + Math.max(0, 2 - f.t) * 38, 340] as [number, number],
  }));
  const kick = {
    kind: "kick",
    slot: 1,
    side: "home",
    t: 2,
    drive: { release: 2.5 },
  } as import("./clip").ClipAction;
  const find = (e: typeof out) =>
    planDuels([pass, e], initial, run, 0.5, 0, 5, new Map([[1, kick]])).find((c) => c.seq === 0);
  expect(find(out)?.at).toBeCloseTo(2);
  expect(find({ ...out, type: "foul" })).toBeUndefined();
  expect(find({ ...out, side: "away" })).toBeUndefined();
});

describe("Pas arasına girme", () => {
  const pass = { ...action("pass", 0), targetPlayerId: null };
  const cut = {
    ...action("interception", 2),
    side: "away" as const,
    playerId: "a",
    targetPlayerId: null,
    seq: 1,
  };
  const flight: PositionFrame[] = frames.map((f) => ({
    ...f,
    ball: [505 - Math.max(0, 2 - f.t) * 75, 340],
  }));
  it("kesilen pası kayıtlı rakip karşılar, olay ve konumlar korunur", () => {
    const events = [pass, cut];
    const saved = structuredClone({ events, flight });
    const list = plan(events, flight);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      kind: "control",
      at: 2,
      player: { side: "away", slot: 1 },
      trap: false,
    });
    expect(groundPlay(frame, list, 2, 0).cues.away[1]?.kind).toBe("control");
    expect({ events, flight }).toEqual(saved);
  });
  it("yakındaki rastgele oyuncuya top vermez, düdüğü ve vuruşu aşmaz", () => {
    expect(plan([pass, { ...cut, playerId: "other" }], flight)).toEqual([]);
    expect(plan([pass, action("foul", 1), cut], flight)).toEqual([]);
    expect(plan([pass, { ...cut, t: 1 }, action("shot", 1)], flight)).toEqual([]);
    expect(
      plan(
        [pass, cut],
        flight.map((f) => ({ ...f, ballHeight: 12 })),
      ),
    ).toEqual([]);
    expect(
      plan(
        [pass, cut],
        flight.map((f) => ({ ...f, away: [0, 0, 600, 340] })),
      ),
    ).toEqual([]);
  });
});
