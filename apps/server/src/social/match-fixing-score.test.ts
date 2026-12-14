import { Rng, autoPickTactic, computeCurrentAbility, generateSquad } from "@kagz/engine";
import type { MatchInput } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { SETTINGS } from "../settings/defaults";
import { betAgainst, computeSuspicion, type SuspicionContext } from "./match-fixing-score";

const rules = SETTINGS["matchFixing.rules"].default;

function team(): MatchInput["home"] {
  const squad = generateSquad(new Rng("şike-testi"));
  const players = squad.map((p, i) => ({
    id: `p${i}`,
    name: `Oyuncu ${i}`,
    shirtNumber: i + 1,
    position: p.position,
    age: p.age,
    attributes: p.attributes,
    condition: 100,
  }));
  const tactic = autoPickTactic(
    players.map((p) => ({
      id: p.id,
      position: p.position,
      currentAbility: computeCurrentAbility(p.attributes, p.position),
      attributes: p.attributes,
    })),
  );
  return { players, tactic };
}

const calm: SuspicionContext = {
  liveInstructions: [],
  recent: [],
  ownBetAgainst: false,
  othersAgainstStake: 0,
  opponentInRace: false,
  unbalancedTrade: false,
  unavailable: 0,
  rotation: false,
  youthGoal: false,
};

/** İlk 11'i yedeklerle ve kaleyi bir saha oyuncusuyla doldurur, en pasif taktik. */
function sabotage(t: MatchInput["home"]): MatchInput["home"] {
  const starters = new Set(t.tactic.lineup.map((s) => s.playerId));
  const bench = t.players.filter((p) => !starters.has(p.id) && p.position !== "GK");
  const outfield = t.players.filter((p) => p.position !== "GK");
  const pool = [...bench, ...outfield.filter((p) => starters.has(p.id))];
  const lineup = t.tactic.lineup.map((s, i) => ({ ...s, playerId: pool[i]!.id }));
  return {
    ...t,
    tactic: {
      ...t.tactic,
      lineup,
      bench: [],
      instructions: { ...t.tactic.instructions, mentality: 1, pressing: 1 },
    },
  };
}

describe("şüphe puanı", () => {
  it("canlı maçta güçlü oyuncunun yerine zayıf oyuncu ve kaleye saha oyuncusu puan getirir", () => {
    const t = team();
    const starters = new Set(t.tactic.lineup.map((l) => l.playerId));
    const strength = (id: string) => {
      const p = t.players.find((x) => x.id === id)!;
      return computeCurrentAbility(p.attributes, p.position);
    };
    // En güçlü saha oyuncusu çıkar, en zayıf yedek girer.
    const out = [...t.tactic.lineup]
      .filter((l) => l.slot > 0)
      .sort((a, b) => strength(b.playerId) - strength(a.playerId))[0]!.playerId;
    const weakest = t.players
      .filter((p) => !starters.has(p.id) && p.position !== "GK")
      .sort((a, b) => strength(a.id) - strength(b.id))[0]!;
    const slot = t.players.find((p) => p.id === out)!.position;
    const sub = computeSuspicion(
      t,
      { ...calm, liveSubs: [{ outPlayerId: out, inPlayerId: weakest.id, slot }] },
      rules,
    );
    expect(sub.signals.map((x) => x.kind)).toContain("liveSubs");
    // Aynı oyuncu sakat çıkınca (bağlam listesi boş) puan yok.
    expect(computeSuspicion(t, { ...calm, liveSubs: [] }, rules).points).toBe(0);

    // Canlı dizilişte kaleye saha oyuncusu: mevki işareti.
    const keeper = t.tactic.lineup.find((l) => l.slot === 0)!.playerId;
    const field = t.tactic.lineup.find((l) => l.slot === 5)!.playerId;
    const shape = {
      formation: t.tactic.formation,
      lineup: t.tactic.lineup.map((l) =>
        l.slot === 0 ? { ...l, playerId: field } : l.slot === 5 ? { ...l, playerId: keeper } : l,
      ),
    };
    const moved = computeSuspicion(t, { ...calm, liveShapes: [shape] }, rules);
    expect(moved.signals.map((x) => x.kind)).toContain("position");
  });

  it("en iyi dizilim ve olağan taktikle puan yok", () => {
    const r = computeSuspicion(team(), calm, rules);
    expect(r.points).toBe(0);
    expect(r.flagged).toBe(false);
    expect(r.played).toHaveLength(11);
    expect(r.best).toHaveLength(11);
  });

  it("yedeklerle, kalede saha oyuncusuyla ve en pasif taktikle kırmızı bülten", () => {
    const r = computeSuspicion(sabotage(team()), calm, rules);
    const kinds = r.signals.map((s) => s.kind);
    expect(kinds).toEqual(expect.arrayContaining(["strength", "position", "passive"]));
    expect(r.flagged).toBe(true);
    expect(r.points).toBeLessThanOrEqual(100);
  });

  it("istisnalar kadro ve mevki puanını yarıya indirir; bağlam yalnızca işaret varsa", () => {
    const t = sabotage(team());
    const full = computeSuspicion(t, calm, rules);
    const excused = computeSuspicion(t, { ...calm, unavailable: 4, rotation: true }, rules);
    const strength = (r: typeof full) => r.signals.find((s) => s.kind === "strength")?.points ?? 0;
    expect(strength(excused)).toBeLessThan(strength(full));
    expect(excused.exceptions).toEqual(["injuries", "rotation"]);

    const clean = computeSuspicion(
      team(),
      { ...calm, opponentInRace: true, unbalancedTrade: true },
      rules,
    );
    expect(clean.points).toBe(0);
    const ownBet = computeSuspicion(team(), { ...calm, ownBetAgainst: true }, rules);
    expect(ownBet.points).toBe(rules.ownBet);
  });

  it("canlı değişiklikteki pasiflik de sayılır", () => {
    const t = team();
    const live = computeSuspicion(
      t,
      { ...calm, liveInstructions: [{ ...t.tactic.instructions, mentality: 1, pressing: 1 }] },
      rules,
    );
    expect(live.signals.map((s) => s.kind)).toContain("passive");
    expect(live.tactic).toMatchObject({ minMentality: 1, minPressing: 1, liveChanges: 1 });
  });
});

describe("takımın kazanmamasına iddia", () => {
  it("sonuç, çifte şans, İY/MS ve skor", () => {
    expect(betAgainst("result", "2", "home")).toBe(true);
    expect(betAgainst("result", "X", "home")).toBe(true);
    expect(betAgainst("result", "1", "home")).toBe(false);
    expect(betAgainst("doubleChance", "X2", "home")).toBe(true);
    expect(betAgainst("doubleChance", "1X", "away")).toBe(true);
    expect(betAgainst("htft", "1/2", "home")).toBe(true);
    expect(betAgainst("correctScore", "0-3", "home")).toBe(true);
    expect(betAgainst("correctScore", "2-1", "away")).toBe(true);
    expect(betAgainst("correctScore", "2-1", "home")).toBe(false);
    expect(betAgainst("btts", "yes", "home")).toBe(false);
  });
});
