import { DEFAULT_SET_PIECE_OPTIONS, type Tactic, type TeamInstructions } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { FORMATION_SLOTS } from "./formations";
import { crossSkill } from "./modifiers";
import {
  NO_SET_PIECES,
  aerialCornerOdds,
  cornerHeaderXg,
  freeKickPlan,
  groundCornerChance,
  leaveCounterChance,
  setPiecesOf,
  takerOdds,
} from "./set-pieces";
import { simulateMatch } from "./simulate";
import { activeScenario, buildTeam, setShape } from "./team";
import { makeBalancedTeams } from "./test-helpers";
import type { EngineTeam, MatchResult } from "./types";

/**
 * Ek taktik seçenekleri, paket 2 (GAME_DESIGN › Paket 2 ayrıntıları): yeni senaryolar ve öncelik,
 * senaryoda formasyon değişikliği, duran top talimatları ve vurucular. Kazanma oranına etkileri
 * CLI ile ölçülür (`pnpm --filter @kagz/engine tactics --only "duran top"`).
 */

const [A, B] = makeBalancedTeams("pack2", 2) as [EngineTeam, EngineTeam];
const OFF = { recordFrames: false } as const;

const withIns = (team: EngineTeam, patch: Partial<TeamInstructions>): EngineTeam => ({
  ...team,
  tactic: { ...team.tactic, instructions: { ...team.tactic.instructions, ...patch } },
});
const withTactic = (team: EngineTeam, patch: Partial<Tactic>): EngineTeam => ({
  ...team,
  tactic: { ...team.tactic, ...patch },
});
const play = (
  home: EngineTeam,
  away: EngineTeam,
  label: string,
  n: number,
  cfg: Parameters<typeof simulateMatch>[3] = OFF,
): MatchResult[] =>
  Array.from({ length: n }, (_, i) => simulateMatch(home, away, `p2:${label}:${i}`, cfg));
const outcome = (r: MatchResult) => ({
  score: r.score,
  stats: r.stats,
  events: r.events.map((e) => [e.type, e.t, e.side, e.playerId, e.targetPlayerId, e.zone, e.xg]),
});
const scoreAt = (r: MatchResult, seq: number) => {
  const s = { home: 0, away: 0 };
  for (const e of r.events) {
    if (e.seq > seq) break;
    if (e.type === "goal" && e.side) s[e.side]++;
  }
  return s;
};
const ids = (team: EngineTeam) => team.tactic.lineup.map((s) => s.playerId);

/** A'nın 11'i aynı yuva sırasıyla 4-3-3'te (kaleci 0. yuvada kalır). */
const shape433 = (team: EngineTeam) => ({
  formation: "4-3-3" as const,
  lineup: team.tactic.lineup.map((s) => ({
    ...s,
    role: FORMATION_SLOTS["4-3-3"][s.slot]!.role,
  })),
});

describe("duran toplar: kurallar", () => {
  it("motorun varsayılanları shared ile aynı; verilmeyen alan varsayılandır", () => {
    expect(NO_SET_PIECES).toEqual(DEFAULT_SET_PIECE_OPTIONS);
    expect(setPiecesOf({})).toEqual(NO_SET_PIECES);
    expect(setPiecesOf({ corners: "short" })).toEqual({ ...NO_SET_PIECES, corners: "short" });
  });

  it("varsayılan seçenekte ve güç 0'da etkiler tam olarak 1", () => {
    const neutral = {
      routine: "mixed",
      defense: "mixed",
      leaveForward: false,
      aerialEdge: 3,
      keeperClaim: 2,
    } as const;
    for (const s of [0, 1, 2]) {
      expect(aerialCornerOdds(neutral, s)).toBe(1);
      expect(cornerHeaderXg("mixed", "mixed", s)).toBe(1);
    }
    const all = { routine: "farPost", defense: "man", leaveForward: true } as const;
    expect(aerialCornerOdds({ ...neutral, ...all }, 0)).toBe(1);
    expect(cornerHeaderXg("nearPost", "zone", 0)).toBe(1);
    expect(leaveCounterChance(false, 1)).toBe(0);
    expect(leaveCounterChance(true, 0)).toBe(0);
    expect(freeKickPlan("mixed")).toEqual({ centralShot: 0.35, centralCross: 0, wideCross: 0.5 });
  });

  it("yakın direk çıkışı iyi kaleciye karşı kazandırır ama kafa xG'si düşer", () => {
    const at = (keeperClaim: number) =>
      aerialCornerOdds(
        { routine: "nearPost", defense: "mixed", leaveForward: false, aerialEdge: 0, keeperClaim },
        1,
      );
    expect(at(4)).toBeGreaterThan(at(0));
    expect(cornerHeaderXg("nearPost", "mixed", 1)).toBeLessThan(1);
  });

  it("uzak direk kafa gücü üstünlüğüne dayanır: üstünken kazandırır, zayıfken kaybettirir", () => {
    const at = (aerialEdge: number) =>
      aerialCornerOdds(
        { routine: "farPost", defense: "mixed", leaveForward: false, aerialEdge, keeperClaim: 0 },
        1,
      );
    expect(at(4)).toBeGreaterThan(1);
    expect(at(0)).toBeLessThan(1);
    expect(at(-3)).toBeLessThan(at(0));
  });

  it("alan savunması havadan topu keser ama boştaki koşucu iyi vurur; kısa ve yay kornerine açık", () => {
    const aerial = (defense: "mixed" | "zone" | "man", aerialEdge: number) =>
      aerialCornerOdds(
        { routine: "mixed", defense, leaveForward: false, aerialEdge, keeperClaim: 0 },
        1,
      );
    expect(aerial("zone", 0)).toBeLessThan(1);
    expect(cornerHeaderXg("mixed", "zone", 1)).toBeGreaterThan(1);
    // Alan, kafası iyi rakibin üstünlüğünü azaltır; adam savunmasında üstünlük daha belirleyici.
    expect(aerial("zone", 4) / aerial("zone", 0)).toBeLessThan(1);
    expect(aerial("man", 4) / aerial("man", 0)).toBeGreaterThan(1);
    const passer = A.players[5]!.attributes;
    const ground = (defense: "mixed" | "zone" | "man") =>
      groundCornerChance("short", passer, defense, false, 1, 1);
    expect(ground("zone")).toBeGreaterThan(ground("mixed"));
    expect(ground("man")).toBeLessThan(ground("mixed"));
    // İleride adam bırakan takım kornerde bir eksik savunur.
    expect(groundCornerChance("edgeOfBox", passer, "mixed", true, 1, 1)).toBeGreaterThan(
      groundCornerChance("edgeOfBox", passer, "mixed", false, 1, 1),
    );
  });

  it("iyi ortacının ortası daha çok arkadaşına ulaşır", () => {
    const sorted = [...A.players].sort(
      (a, b) => crossSkill(a.attributes) - crossSkill(b.attributes),
    );
    expect(takerOdds(sorted.at(-1)!.attributes)).toBeGreaterThan(takerOdds(sorted[0]!.attributes));
  });
});

describe("duran toplar: maçta", () => {
  it("varsayılanı açıkça vermek maçı birebir aynı bırakır", () => {
    for (let i = 0; i < 6; i++) {
      const seed = `p2:default:${i}`;
      const plain = simulateMatch(A, B, seed, OFF);
      const explicit = simulateMatch(
        withIns(A, DEFAULT_SET_PIECE_OPTIONS),
        withIns(B, DEFAULT_SET_PIECE_OPTIONS),
        seed,
        OFF,
      );
      expect(outcome(explicit)).toEqual(outcome(plain));
    }
  });

  /** Ev sahibinin kornerlerinden sonraki ilk olay türleri. */
  const afterCorners = (rs: MatchResult[]) => {
    const next: string[] = [];
    for (const r of rs) {
      r.events.forEach((e, i) => {
        if (e.type === "corner" && e.side === "home") next.push(r.events[i + 1]?.type ?? "");
      });
    }
    return next;
  };

  it("kısa korner ve ceza yayı yerden oynanır; karışık havadan", () => {
    const mixed = afterCorners(play(A, B, "corner-mixed", 30));
    const short = afterCorners(play(withIns(A, { corners: "short" }), B, "corner-short", 30));
    const edge = afterCorners(play(withIns(A, { corners: "edgeOfBox" }), B, "corner-edge", 30));
    expect(mixed.length).toBeGreaterThan(50);
    expect(mixed.every((t) => t === "cross")).toBe(true);
    for (const list of [short, edge]) {
      expect(list.length).toBeGreaterThan(50);
      expect(list.every((t) => t === "pass")).toBe(true);
    }
  });

  it("serbest vuruşta direkt şut seçen takım daha çok serbest vuruştan şut çeker", () => {
    const fkShots = (rs: MatchResult[]) =>
      rs.reduce(
        (n, r) =>
          n +
          r.events.filter(
            (e, i) =>
              e.type === "freeKick" &&
              e.side === "home" &&
              r.events[i + 1]?.type === "shot" &&
              r.events[i + 1]?.playerId === e.playerId,
          ).length,
        0,
      );
    const mixed = fkShots(play(A, B, "fk", 60));
    const shoot = fkShots(play(withIns(A, { freeKicks: "shoot" }), B, "fk", 60));
    const cross = fkShots(play(withIns(A, { freeKicks: "cross" }), B, "fk", 60));
    expect(shoot).toBeGreaterThan(mixed * 1.5);
    expect(cross).toBeLessThan(mixed);
  });

  it("vurucular: seçilen kornerci ve penaltıcı sahadayken duran topları o kullanır", () => {
    const outfield = ids(A).slice(1);
    const cornerTaker = outfield[2]!;
    const penaltyTaker = outfield[6]!;
    const team = withTactic(A, {
      setPieceTakers: { corner: cornerTaker, penalty: penaltyTaker, captain: outfield[0]! },
    });
    let corners = 0;
    let penalties = 0;
    for (const r of play(team, B, "takers", 40)) {
      const sentOff = r.events.find((e) => e.type === "redCard" && e.side === "home");
      for (const e of r.events) {
        if (e.side !== "home" || (sentOff && e.seq > sentOff.seq)) continue;
        if (e.type === "corner") {
          corners++;
          expect(e.playerId).toBe(cornerTaker);
        }
        if (e.type === "penalty") {
          penalties++;
          expect(e.playerId).toBe(penaltyTaker);
        }
      }
    }
    expect(corners).toBeGreaterThan(50);
    expect(penalties).toBeGreaterThan(0);
  });

  it("vurucu seçilmezse motor sahadaki en iyi ortacıyı seçer; oyundan çıkan vurucu yerine de", () => {
    const state = buildTeam(A, "home");
    const best = state.attrs
      .map((a, i) => ({ i, v: i === 0 ? -1 : crossSkill(a) }))
      .sort((a, b) => b.v - a.v || a.i - b.i)[0]!.i;
    for (const r of play(A, B, "auto-taker", 10)) {
      const corner = r.events.find((e) => e.type === "corner" && e.side === "home");
      // Sakatlanan oyuncunun kondisyonu düşer: en iyi ortacı değişebilir, o maç sayılmaz.
      const changed = (e: MatchResult["events"][number]) =>
        (e.type === "substitution" || e.type === "injury") && e.seq < corner!.seq;
      if (corner && !r.events.some(changed)) {
        expect(corner.playerId).toBe(ids(A)[best]);
      }
    }
    // Seçilen kornerci oyundan çıkınca: değişiklikten sonraki kornerler başkasının.
    const taker = ids(A)[best === 1 ? 2 : 1]!;
    const subbed = withTactic(A, {
      setPieceTakers: { corner: taker },
      substitutions: {
        winning: [{ outPlayerId: taker, inPlayerId: A.tactic.bench[0]!, minute: 1 }],
      },
      scenarios: { winning: { mentality: 2 } },
    });
    let after = 0;
    for (const r of play(subbed, B, "subbed-taker", 40, { ...OFF, substitutions: true })) {
      const out = r.events.find((e) => e.type === "substitution" && e.targetPlayerId === taker);
      if (!out) continue;
      for (const e of r.events) {
        if (e.type === "corner" && e.side === "home" && e.seq > out.seq) {
          after++;
          expect(e.playerId).not.toBe(taker);
        }
      }
    }
    expect(after).toBeGreaterThan(0);
  });
});

describe("yeni senaryolar ve öncelik", () => {
  const all: Tactic["scenarios"] = {
    losing: { mentality: 4 },
    winning: { mentality: 2 },
    concededEarly: { pressing: 5 },
    drawingLate: { tempo: 5 },
    downToTen: { mentality: 1 },
  };

  it("öncelik: 10 kişi > son 15 dakika > erken gol > geride / önde; tanımsız senaryo atlanır", () => {
    const state = buildTeam(withTactic(A, { scenarios: all }), "home");
    const min = (m: number) => m * 60;
    expect(activeScenario(state, 0, min(30))).toBe("base");
    expect(activeScenario(state, -1, min(30))).toBe("losing");
    expect(activeScenario(state, 1, min(80))).toBe("winning");
    expect(activeScenario(state, 0, min(75))).toBe("drawingLate");
    expect(activeScenario(state, 0, min(74.9))).toBe("base");
    state.concededEarly = true;
    expect(activeScenario(state, -1, min(30))).toBe("concededEarly");
    expect(activeScenario(state, -1, min(45))).toBe("losing");
    expect(activeScenario(state, 0, min(30))).toBe("base");
    state.missing = 1;
    expect(activeScenario(state, -1, min(30))).toBe("downToTen");
    expect(activeScenario(state, 0, min(80))).toBe("downToTen");

    const onlyLosing = buildTeam(
      withTactic(A, { scenarios: { losing: { mentality: 4 } } }),
      "home",
    );
    onlyLosing.missing = 1;
    onlyLosing.concededEarly = true;
    expect(activeScenario(onlyLosing, -1, min(30))).toBe("losing");
    expect(activeScenario(onlyLosing, 0, min(80))).toBe("base");
    // Yalnızca oyuncu değişikliği olan senaryo da tanımlıdır; boş talimat değildir.
    const subsOnly = buildTeam(
      withTactic(A, {
        scenarios: { drawingLate: {} },
        substitutions: {
          downToTen: [{ outPlayerId: ids(A)[10]!, inPlayerId: A.tactic.bench[0]! }],
        },
      }),
      "home",
    );
    expect(activeScenario(subsOnly, 0, min(80))).toBe("base");
    subsOnly.missing = 1;
    expect(activeScenario(subsOnly, 0, min(80))).toBe("downToTen");
  });

  it("10 kişi kalınca senaryo kırmızı kartla hemen devreye girer", () => {
    const team = withTactic(A, { scenarios: { downToTen: { mentality: 1, pressing: 1 } } });
    let reds = 0;
    for (const r of play(team, B, "ten", 150, { ...OFF, cardMultiplier: 3 })) {
      const red = r.events.find((e) => e.type === "redCard" && e.side === "home");
      const change = r.events.find((e) => e.type === "tacticChange" && e.side === "home");
      if (!red) {
        expect(change).toBeUndefined();
        continue;
      }
      reds++;
      expect(change!.seq).toBeGreaterThan(red.seq);
      expect(change!.t).toBe(red.t);
    }
    expect(reds).toBeGreaterThan(3);
  });

  it("son 15 dakika: 75. dakikadan sonra berabereyken", () => {
    const team = withTactic(A, { scenarios: { drawingLate: { mentality: 5, tempo: 5 } } });
    let changes = 0;
    for (const r of play(team, B, "late", 60)) {
      for (const e of r.events.filter((x) => x.type === "tacticChange" && x.side === "home")) {
        changes++;
        expect(e.t).toBeGreaterThanOrEqual(75 * 60);
      }
      const first = r.events.find((e) => e.type === "tacticChange" && e.side === "home");
      if (first) {
        const s = scoreAt(r, first.seq);
        expect(s.home).toBe(s.away);
      }
    }
    expect(changes).toBeGreaterThan(10);
  });

  it("erken gol yiyince: ilk 20 dakikada gol yiyip geride, 45. dakikaya kadar", () => {
    const team = withTactic(A, { scenarios: { concededEarly: { mentality: 5 } } });
    let triggered = 0;
    for (const r of play(team, B, "early", 120)) {
      const changes = r.events.filter((e) => e.type === "tacticChange" && e.side === "home");
      if (changes.length === 0) continue;
      triggered++;
      const first = changes[0]!;
      // İlk 20 dakikada gol yenmiş olmalı; senaryo geride olunan ilk anda (45'e kadar) açılır.
      const earlyConceded = r.events.some(
        (e) => e.type === "goal" && e.side === "away" && e.t < 20 * 60 + 60 && e.seq < first.seq,
      );
      expect(earlyConceded).toBe(true);
      // İlk yarının eklenen süresi de 45. dakikadan sayılmaz: senaryo devre düdüğüne kadar sürer.
      const half = r.events.find((e) => e.type === "halfTime")!.t;
      expect(first.t).toBeLessThanOrEqual(half);
      const s = scoreAt(r, first.seq);
      expect(s.home).toBeLessThan(s.away);
      // Sonra asıl taktiğe dönülür: eşitlenince ya da en geç devre arasında.
      expect(changes[1]).toBeDefined();
      expect(changes[1]!.t).toBeLessThanOrEqual(half);
    }
    expect(triggered).toBeGreaterThan(3);
  });
});

describe("senaryoda formasyon değişikliği", () => {
  it("oyuncunun yuvası (indeksi) aynı kalır; yeri, rolü ve taktik uyumu senaryonunki olur", () => {
    const team = withTactic(
      { ...A, staff: { unfamiliarity: 0.1, scenarioUnfamiliarity: { losing: 0.3 } } },
      { scenarioShapes: { losing: shape433(A) } },
    );
    const state = buildTeam(team, "home");
    expect(state.familiarity).toBeCloseTo(0.9, 10);
    expect(setShape(state, "losing")).toBe(true);
    expect(state.slots).toEqual(FORMATION_SLOTS["4-3-3"]);
    expect(state.roles[5]).toBe(FORMATION_SLOTS["4-3-3"][5]!.role);
    expect(state.familiarity).toBeCloseTo(0.7, 10);
    expect(state.players.map((p) => p.id)).toEqual(ids(A));
    expect(setShape(state, "losing")).toBe(false);
    expect(setShape(state, "base")).toBe(true);
    expect(state.slots).toEqual(FORMATION_SLOTS["4-4-2"]);
    expect(state.familiarity).toBeCloseTo(0.9, 10);
  });

  it("kalecisi değişen ya da ilk 11'i tutmayan senaryo formasyonu yok sayılır", () => {
    const good = shape433(A);
    const swapped = {
      ...good,
      lineup: good.lineup.map((s) => ({
        ...s,
        slot: s.slot === 0 ? 1 : s.slot === 1 ? 0 : s.slot,
      })),
    };
    const stranger = {
      ...good,
      lineup: good.lineup.map((s, i) => (i === 4 ? { ...s, playerId: A.tactic.bench[0]! } : s)),
    };
    const state = buildTeam(
      withTactic(A, { scenarioShapes: { losing: swapped, winning: stranger, drawingLate: good } }),
      "home",
    );
    expect(state.shapes.losing).toBeUndefined();
    expect(state.shapes.winning).toBeUndefined();
    expect(state.shapes.drawingLate).toBeDefined();
  });

  it("maçta: geride kalınca formasyon değişir (talimat aynı olsa da), kadro çıktısı asıl formasyonda", () => {
    const team = withTactic(A, { scenarioShapes: { losing: shape433(A) } });
    let changes = 0;
    for (const r of play(team, B, "shape", 40, { recordFrames: true })) {
      expect(r.lineups.home.map((p) => p.position)).toEqual(
        FORMATION_SLOTS["4-4-2"].map((s) => s.position),
      );
      for (const e of r.events.filter((x) => x.type === "tacticChange" && x.side === "home")) {
        changes++;
        const s = scoreAt(r, e.seq);
        expect(s.home <= s.away).toBe(true);
      }
      expect(r.frames.length).toBeGreaterThan(10_000);
    }
    expect(changes).toBeGreaterThan(5);
  });

  it("alışılmamış senaryo formasyonu (taktik uyumu kaybı) geride kalınca daha az gol getirir", () => {
    const shaped = withTactic(A, { scenarioShapes: { losing: shape433(A) } });
    const goalsWhileBehind = (team: EngineTeam) =>
      play(team, B, "familiarity", 200).reduce((n, r) => {
        const s = { home: 0, away: 0 };
        for (const e of r.events) {
          if (e.type !== "goal" || !e.side) continue;
          if (e.side === "home" && s.home < s.away) n++;
          s[e.side]++;
        }
        return n;
      }, 0);
    const used = goalsWhileBehind(shaped);
    const unused = goalsWhileBehind({
      ...shaped,
      staff: { scenarioUnfamiliarity: { losing: 0.5 } },
    });
    expect(unused).toBeLessThan(used);
  });
});
