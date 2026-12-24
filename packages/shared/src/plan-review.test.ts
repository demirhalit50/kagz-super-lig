import { describe, expect, it } from "vitest";
import {
  DEFAULT_PLAN_RULES as R,
  planFacts,
  planReview,
  planTimeline,
  type PlanEvent,
} from "./plan-review";
import { DEFAULT_INSTRUCTIONS, type Tactic, type TeamInstructions } from "./tactic";

type E = [t: number, type: PlanEvent["type"], side: "home" | "away", x: number, hit?: boolean];
/** `x`: metre, ev sahibi 105'e hücum eder. */
const events = (list: E[]): PlanEvent[] =>
  list.map(([t, type, side, x, hit]) => ({
    t,
    type,
    side,
    playerId: "p",
    targetPlayerId: hit ? "q" : null,
    ball: [x * 10, 340],
  }));
const kinds = (list: E[]) => planFacts(events(list), R).map((f) => `${f.side}:${f.kind}`);
const tactic = (patch: Partial<TeamInstructions> = {}, extra: Partial<Tactic> = {}) =>
  ({ instructions: { ...DEFAULT_INSTRUCTIONS, ...patch }, ...extra }) as Tactic;

describe("olaylardan sayım", () => {
  it("rakip yarıda kapılan top; taca çıkan ya da kendi yarısındaki sayılmaz", () => {
    expect(
      kinds([
        [1, "tackle", "home", 70],
        [2, "pass", "home", 70, true],
      ]),
    ).toContain("home:wonHigh");
    expect(
      kinds([
        [1, "tackle", "home", 70],
        [2, "throwIn", "away", 70],
      ]),
    ).not.toContain("home:wonHigh");
    expect(
      kinds([
        [1, "tackle", "home", 30],
        [2, "pass", "home", 30, true],
      ]),
    ).not.toContain("home:wonHigh");
    expect(
      kinds([
        [1, "interception", "away", 30],
        [2, "pass", "away", 30],
      ]),
    ).toContain("away:wonHigh");
  });

  it("presin geçilmesi: kendi yarısından hızla ceza sahasına; yavaş atak sayılmaz", () => {
    const run = (dt: number): E[] => [
      [0, "pass", "away", 80, true],
      [dt, "dribble", "away", 10],
    ];
    expect(kinds(run(8))).toContain("away:breakthrough");
    expect(kinds(run(40))).not.toContain("away:breakthrough");
  });

  it("arkaya top, ofsayt, şut yeri, orta, kontra", () => {
    const k = kinds([
      [0, "interception", "home", 20],
      [2, "longBall", "home", 20, true],
      [6, "shot", "home", 95],
      [10, "cross", "away", 10],
      [12, "longBall", "home", 40],
      [14, "offside", "home", 90],
      [20, "freeKick", "away", 90],
      [30, "shot", "away", 35],
    ]);
    for (const x of ["behind", "boxShot", "counterShot", "attackShot", "longHit", "caughtOffside"])
      expect(k).toContain(`home:${x}`);
    expect(k).toContain("away:crossMiss");
    expect(k).toContain("away:farShot");
  });
});

/** 60 pasın üstüne `extra`: kayıt yeterli sayılsın. */
const match = (extra: E[]): PlanEvent[] =>
  events([
    ...Array.from({ length: 60 }, (_, i): E => [i * 90, "pass", "home", 50, true]),
    [2700, "halfTime", "home", 50],
    ...extra,
  ]).sort((a, b) => a.t - b.t);
const wins = (from: number, n: number): E[] =>
  Array.from({ length: n }, (_, i): E => [from + i * 90, "tackle", "home", 80]);
const review = (a: Partial<Parameters<typeof planReview>[0]> = {}) =>
  planReview({
    side: "home",
    tactic: tactic({ pressing: 5 }),
    orders: [],
    events: match(wins(45, 14)),
    goalsFor: 1,
    goalsAgainst: 1,
    level: 3,
    recent: [],
    rules: R,
    ...a,
  });

describe("plan kartı", () => {
  it("cümle maçta olandan gelir; ayar yalnızca başlıktadır", () => {
    const press = review()!.rows.find((r) => r.key === "pressing")!;
    expect(press.setting).toBe("Yoğun");
    expect(press.text).toMatch(/^Önde 14 top kaptın/);
    expect(press.tone).toBe("plus");
    expect(JSON.stringify(review())).not.toMatch(/işe yara/i);
  });

  it("ağır yenilgide artı yok, önce kötü yan ve skor notu", () => {
    const r = review({ goalsFor: 0, goalsAgainst: 4 })!;
    expect(r.rows.some((x) => x.tone === "plus")).toBe(false);
    expect(r.note).toMatch(/0-4 kaybettin; plan skora yetmedi/);
    expect(review({ goalsFor: 4, goalsAgainst: 0 })!.note).toMatch(/^4-0 kazandın/);
  });

  it("canlı emir: yalnızca değişen ayar, öncesi ve sonrası dakikasıyla ayrılır", () => {
    const orders = [
      {
        side: "home" as const,
        minute: 60,
        change: { instructions: { ...DEFAULT_INSTRUCTIONS, pressing: 1 } },
      },
      {
        side: "away" as const,
        minute: 20,
        change: { instructions: { ...DEFAULT_INSTRUCTIONS, width: 5 } },
      },
    ];
    const rows = review({ orders, events: match([...wins(45, 10), ...wins(3645, 4)]) })!.rows;
    const press = rows.find((r) => r.key === "pressing")!;
    expect(press.phases).toMatchObject([
      { minutes: "1'–60'", setting: "Yoğun", good: 10 },
      { setting: "Düşük", good: 4 },
    ]);
    expect(press.phases[1]!.minutes).toMatch(/^61'/);
    expect(press.good.value).toBe(14);
    expect(rows.filter((r) => r.key !== "pressing").every((r) => r.phases.length === 0)).toBe(true);
  });

  it("senaryo: tacticChange anında skora göre", () => {
    const t = tactic({}, { scenarios: { losing: { pressing: 5 }, winning: { tempo: 1 } } });
    const list = events([
      [600, "goal", "away", 0],
      [600, "tacticChange", "home", 50],
      [1200, "goal", "home", 105],
      [1200, "tacticChange", "home", 50],
    ]);
    expect(planTimeline(t, "home", [], list).map((x) => x.instructions.pressing)).toEqual([
      3, 5, 3,
    ]);
  });

  it("analistsiz: dengeden en uzak iki ayar, ortalama yok", () => {
    const recent = [{ side: "home" as const, events: match(wins(45, 6)) }];
    const basic = review({ level: 0, tactic: tactic({ pressing: 5, width: 1 }), recent })!;
    expect(basic.rows.map((r) => r.key)).toEqual(["pressing", "width"]);
    expect(basic.hiddenRows).toBe(3);
    expect(basic.rows[0]!.good.recent).toBeNull();
    expect(review({ recent })!.rows[0]!.good.recent).toBe(6);
  });

  it("eksik kayıt (eski maç): null", () => {
    expect(review({ events: [] })).toBeNull();
    expect(review({ events: match([]).map((e) => ({ ...e, ball: null })) })).toBeNull();
  });
});
