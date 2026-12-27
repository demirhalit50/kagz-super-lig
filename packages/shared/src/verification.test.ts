import { describe, expect, it } from "vitest";
import { PERSONALITIES, PERSONALITY_DESCRIPTIONS, SECRET_PLAYER_FIELDS } from "./player";
import { DEFAULT_INSTRUCTIONS, type Tactic } from "./tactic";
import {
  MatchInputConfigSchema,
  MatchInputSchema,
  canonicalJson,
  matchInputPreimage,
  type MatchInput,
} from "./verification";

const attributes = {
  technical: {
    passing: 10,
    shooting: 10,
    dribbling: 10,
    firstTouch: 10,
    tackling: 10,
    heading: 10,
    crossing: 10,
  },
  mental: { vision: 10, decisions: 10, composure: 10, positioning: 10, workRate: 10 },
  physical: { pace: 10, stamina: 10, strength: 10, agility: 10 },
  goalkeeping: { reflexes: 10, handling: 10, gkPositioning: 10, rushingOut: 10 },
};

const team = (prefix: string) => {
  const players = Array.from({ length: 12 }, (_, i) => ({
    id: `${prefix}${i}`,
    name: `Oyuncu ${i}`,
    shirtNumber: i + 1,
    position: i === 0 ? ("GK" as const) : ("CM" as const),
    age: 24,
    attributes,
  }));
  const tactic: Tactic = {
    formation: "4-4-2",
    lineup: players.slice(0, 11).map((p, slot) => ({
      slot,
      playerId: p.id,
      role: slot === 0 ? ("goalkeeper" as const) : ("boxToBox" as const),
    })),
    bench: [players[11]!.id],
    instructions: DEFAULT_INSTRUCTIONS,
  };
  return { meta: { id: prefix, name: prefix }, players, tactic };
};

const input: MatchInput = {
  config: { homeAdvantage: 0.015, substitutions: true },
  home: team("h"),
  away: team("a"),
};

describe("sabit sıralı JSON", () => {
  it("anahtar sırasından bağımsız, dizi sırasına bağlı", () => {
    expect(canonicalJson({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}');
    expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 }));
    expect(canonicalJson([1, 2])).not.toBe(canonicalJson([2, 1]));
  });

  it("undefined alan atılır; JSON'a gidip gelmek sonucu değiştirmez", () => {
    expect(canonicalJson({ a: undefined, b: null, c: "x" })).toBe('{"b":null,"c":"x"}');
    const value = { n: 0.015, e: 1e-7, big: 123456789.125, s: 'ş"\n', list: [true, null] };
    expect(canonicalJson(JSON.parse(JSON.stringify(value)))).toBe(canonicalJson(value));
  });
});

describe("maç girdisi", () => {
  it("şema geçerli girdiyi kabul eder ve değerleri değiştirmez", () => {
    const parsed = MatchInputSchema.parse(input);
    expect(canonicalJson(parsed)).toBe(canonicalJson(input));
  });

  it("gizli oyuncu alanı içeren girdiyi reddeder", () => {
    for (const secret of SECRET_PLAYER_FIELDS) {
      const leaky = structuredClone(input) as unknown as {
        home: { players: Record<string, unknown>[] };
      };
      leaky.home.players[3]![secret] = 80;
      expect(MatchInputSchema.safeParse(leaky).success).toBe(false);
    }
  });

  it("antrenör etkileri (staff) isteğe bağlıdır; bilinmeyen alan ve sınır dışı değer reddedilir", () => {
    const withStaff = structuredClone(input);
    withStaff.home.staff = { injuryRisk: 0.85, unfamiliarity: 0.06 };
    withStaff.away.staff = {};
    expect(canonicalJson(MatchInputSchema.parse(withStaff))).toBe(canonicalJson(withStaff));
    // Etki, girdinin özetine de girer: maç yeniden oynatılarak doğrulanabilir.
    expect(matchInputPreimage("s", withStaff)).not.toBe(matchInputPreimage("s", input));
    for (const staff of [{ coachName: "x" }, { unfamiliarity: 0.9 }, { injuryRisk: -1 }]) {
      const bad = structuredClone(input) as unknown as { home: { staff: unknown } };
      bad.home.staff = staff;
      expect(MatchInputSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("kaptan ve kişilik alanları isteğe bağlıdır (eski girdi geçerli); bozuk değer reddedilir", () => {
    // Bu özellikten önce kilitlenen girdi: alanlar yok, şema kabul eder.
    expect(MatchInputSchema.safeParse(input).success).toBe(true);
    const next = structuredClone(input);
    next.config.captainMaxRelief = 0.4;
    next.config.personality = { ambitiousBonus: 0.25, lazyLateDrain: 0.15 };
    next.home.players[3]!.personality = "professional";
    expect(canonicalJson(MatchInputSchema.parse(next))).toBe(canonicalJson(next));
    // Kişilik ve ayarlar girdinin özetine girer: maç yeniden oynatılarak doğrulanabilir.
    expect(matchInputPreimage("s", next)).not.toBe(matchInputPreimage("s", input));
    for (const personality of PERSONALITIES) {
      expect(PERSONALITY_DESCRIPTIONS[personality].length).toBeGreaterThan(0);
    }
    const bad = (
      change: (i: { config: Record<string, unknown>; home: MatchInput["home"] }) => void,
    ) => {
      const copy = structuredClone(next) as unknown as {
        config: Record<string, unknown>;
        home: MatchInput["home"];
      };
      change(copy);
      return MatchInputSchema.safeParse(copy).success;
    };
    expect(bad((i) => (i.config.captainMaxRelief = 1.5))).toBe(false);
    expect(bad((i) => (i.config.personality = { ambitiousBonus: 0.25 }))).toBe(false);
    expect(
      bad((i) => (i.config.personality = { ambitiousBonus: 0, lazyLateDrain: 0.15, extra: 1 })),
    ).toBe(false);
    expect(
      bad((i) => ((i.home.players[0] as unknown as { personality: string }).personality = "shy")),
    ).toBe(false);
  });

  it("özetin ön görüntüsü seed'e ve girdinin her ayrıntısına bağlı", () => {
    const base = matchInputPreimage("seed-1", input);
    expect(base.startsWith("seed-1\n{")).toBe(true);
    expect(matchInputPreimage("seed-2", input)).not.toBe(base);
    const changed = structuredClone(input);
    changed.away.tactic.instructions = { ...DEFAULT_INSTRUCTIONS, pressing: 5 };
    expect(matchInputPreimage("seed-1", changed)).not.toBe(base);
  });
});

it("kilitli maçtaki hareket sürümünü korur, eski girdiye alan eklemez", () => {
  expect(MatchInputConfigSchema.parse({})).toEqual({});
  const config = { tacticalMovement: true };
  expect(MatchInputConfigSchema.parse(config)).toEqual(config);
});
