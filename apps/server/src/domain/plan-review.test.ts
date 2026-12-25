import { Rng, autoPickTactic, generateBalancedSquads, simulateMatch } from "@kagz/engine";
import {
  DEFAULT_INSTRUCTIONS,
  DEFAULT_PLAN_RULES,
  planReview,
  toPlanEvent,
  type LiveTacticOrder,
} from "@kagz/shared";
import { describe, expect, it } from "vitest";

/** "Planın tuttu mu?" kartı gerçek motor maçlarıyla (Burak'ın örneği: 4-0 yenilene övgü yok). */
const instructions = { ...DEFAULT_INSTRUCTIONS, pressing: 5, defensiveLine: 5 };
const [strong, weak] = generateBalancedSquads(new Rng("plan-karti"), 2).map((squad, side) => {
  const players = squad.map((p, i) => {
    // Biri çok güçlü, öteki çok zayıf: farklı skor az denemede bulunur.
    const shift = (g: Record<string, number>) =>
      Object.fromEntries(
        Object.entries(g).map(([k, v]) => [
          k,
          Math.min(20, Math.max(1, v + (side === 0 ? 4 : -4))),
        ]),
      );
    return {
      id: `t${side}-${i}`,
      name: `${p.firstName} ${p.lastName}`,
      shirtNumber: i + 1,
      position: p.position,
      age: p.age,
      attributes: Object.fromEntries(
        Object.entries(p.attributes).map(([k, g]) => [k, shift(g)]),
      ) as unknown as typeof p.attributes,
      currentAbility: p.currentAbility,
    };
  });
  return {
    meta: { id: `t${side}`, name: `t${side}`, owner: null },
    players: players.map(({ currentAbility: _, ...p }) => p),
    tactic: autoPickTactic(players, "4-4-2", instructions),
  };
});

const play = (seed: string, orders: LiveTacticOrder[] = []) =>
  simulateMatch(strong!, weak!, seed, { recordFrames: false }, orders);
const card = (r: ReturnType<typeof play>, side: "home" | "away", orders: LiveTacticOrder[] = []) =>
  planReview({
    side,
    tactic: (side === "home" ? strong! : weak!).tactic,
    orders,
    events: r.events.map(toPlanEvent),
    goalsFor: r.score[side],
    goalsAgainst: r.score[side === "home" ? "away" : "home"],
    level: 1,
    recent: [],
    rules: DEFAULT_PLAN_RULES,
  })!;

describe("plan kartı, motor maçıyla", () => {
  it("farklı skorda yenilene artı yok, yenene var; iki yan aynı sayıları görür", () => {
    const r = Array.from({ length: 30 }, (_, i) => play(`plan-${i}`)).find(
      (x) => x.score.home >= 4 && x.score.away === 0,
    );
    expect(r).toBeDefined();
    const lost = card(r!, "away");
    const won = card(r!, "home");
    expect(lost.note).toMatch(/yetmedi/);
    expect(lost.rows.some((x) => x.tone === "plus")).toBe(false);
    expect(won.rows.some((x) => x.tone === "plus")).toBe(true);
    const press = (c: typeof won) => c.rows.find((x) => x.key === "pressing")!;
    expect(press(won).good.value).toBe(press(lost).good.opponent);
    expect(press(won).bad.value).toBe(press(lost).bad.opponent);
  }, 60_000);

  it("canlı emirli maç: dönemlerin toplamı maçın toplamı", () => {
    const orders: LiveTacticOrder[] = [
      { side: "home", minute: 60, change: { instructions: { ...instructions, pressing: 1 } } },
    ];
    const press = card(play("plan-canli", orders), "home", orders).rows.find(
      (x) => x.key === "pressing",
    )!;
    expect(press.phases.map((p) => p.setting)).toEqual(["Yoğun", "Düşük"]);
    expect(press.phases[0]!.good + press.phases[1]!.good).toBe(press.good.value);
    expect(press.phases[0]!.minutes).toBe("1'–60'");
  });
});
