import { DEFAULT_TACTIC_OPTIONS, type TeamInstructions } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { FORMATION_SLOTS } from "./formations";
import { MODEL } from "./model";
import {
  NO_OPTIONS,
  aggressionCard,
  aggressionFoul,
  aggressionWin,
  buildUpLongBall,
  buildUpLongOdds,
  buildUpLongTarget,
  buildUpOdds,
  focusLane,
  manBeatenChance,
  manMarkingOdds,
  optionsDrain,
  optionsOf,
  sideOdds,
  sideWeight,
  tightDrain,
  tightGap,
  tightReceive,
  tightSuccess,
  tightVacate,
  transitionCounter,
  transitionForward,
  transitionPassOdds,
  trapBeatenChance,
  trapCatchChance,
  trapQuality,
} from "./options";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import type { EngineTeam, MatchResult } from "./types";

/**
 * Ayrıntılı talimatlar (GAME_DESIGN › Ayrıntılı talimatlar). Kazanma oranına etkileri CLI ile
 * ölçülür (`pnpm --filter @kagz/engine tactics`); buradaki testler kuralları ve mekanizmaları
 * doğrular.
 */

const [A, B] = makeBalancedTeams("options", 2) as [EngineTeam, EngineTeam];
const OFF = { recordFrames: false } as const;

const withIns = (team: EngineTeam, patch: Partial<TeamInstructions>): EngineTeam => ({
  ...team,
  tactic: { ...team.tactic, instructions: { ...team.tactic.instructions, ...patch } },
});
const play = (home: EngineTeam, away: EngineTeam, label: string, n: number): MatchResult[] =>
  Array.from({ length: n }, (_, i) => simulateMatch(home, away, `opt:${label}:${i}`, OFF));
/** Konumlar hariç sonuç. */
const outcome = (r: MatchResult) => ({
  score: r.score,
  stats: r.stats,
  events: r.events.map((e) => [e.type, e.t, e.side, e.playerId, e.targetPlayerId, e.zone, e.xg]),
  finalCondition: r.finalCondition,
});
const count = (rs: MatchResult[], pick: (e: MatchResult["events"][number]) => boolean) =>
  rs.reduce((sum, r) => sum + r.events.filter(pick).length, 0);

describe("ayrıntılı talimatlar: kurallar", () => {
  it("motorun varsayılanları shared ile aynı; verilmeyen alan varsayılandır", () => {
    expect(NO_OPTIONS).toEqual(DEFAULT_TACTIC_OPTIONS);
    expect(optionsOf({})).toEqual(NO_OPTIONS);
    expect(optionsOf({ marking: "man" })).toEqual({ ...NO_OPTIONS, marking: "man" });
  });

  it("varsayılan seçeneklerde bütün çarpanlar tam olarak 1'dir", () => {
    for (const s of [0, 1, 2]) {
      expect(transitionCounter("balanced", s)).toBe(1);
      expect(transitionForward("balanced", s)).toBe(0);
      expect(transitionPassOdds("balanced", 1, 5, s)).toBe(1);
      expect(manMarkingOdds("zone", 3, s)).toBe(1);
      expect(manBeatenChance("zone", s)).toBe(0);
      expect(sideOdds("mixed", 3, 1, 4, s)).toBe(1);
      expect(buildUpLongOdds("mixed", 0, 5, 4, s)).toBe(1);
      expect(tightGap(0, s)).toBe(1);
      expect(buildUpOdds("mixed", 0, 5, s)).toBe(1);
      expect(aggressionWin("normal", s)).toBe(1);
      expect(aggressionFoul("normal", s)).toBe(1);
      expect(aggressionCard("normal", s)).toBe(1);
      expect(optionsDrain(NO_OPTIONS, s)).toBe(1);
    }
    expect(sideWeight("mixed", 0)).toBe(1);
    expect(buildUpLongBall("mixed", 0)).toBe(1);
    expect(focusLane("mixed")).toBeNull();
  });

  it("taktik gücü 0 iken güce bağlı etkiler kapanır", () => {
    expect(transitionCounter("direct", 0)).toBe(1);
    expect(transitionPassOdds("hold", 1, 5, 0)).toBe(1);
    expect(manMarkingOdds("man", 5, 0)).toBe(1);
    expect(manBeatenChance("man", 0)).toBe(0);
    expect(trapQuality(18, 5, 0)).toBe(1);
    expect(sideOdds("center", 3, 1, 4, 0)).toBe(1);
    expect(buildUpLongOdds("long", 0, 5, 4, 0)).toBe(1);
    expect(tightGap(0.5, 0)).toBe(1);
    expect(aggressionFoul("hard", 0)).toBe(1);
    expect(optionsDrain({ ...NO_OPTIONS, marking: "man", transition: "hold" }, 0)).toBe(1);
    expect([tightReceive(0), tightSuccess(0), tightDrain(0), tightVacate(0)]).toEqual([1, 1, 1, 1]);
  });

  it("top kazanınca: hemen ileri kontrayı artırır ama aceleyle oynar; topu tut tersini yapar", () => {
    expect(transitionCounter("direct", 1)).toBeGreaterThan(1);
    expect(transitionCounter("hold", 1)).toBeLessThan(1);
    expect(transitionForward("direct", 1)).toBeGreaterThan(0);
    expect(transitionForward("hold", 1)).toBeLessThan(0);
    expect(transitionPassOdds("direct", 2, 3, 1)).toBeLessThan(1);
    // Topu tut: pres yapmayan rakibe karşı rahat, yoğun preste kendi yarısında kayıp.
    expect(transitionPassOdds("hold", 1, 1, 1)).toBeGreaterThan(
      transitionPassOdds("hold", 1, 3, 1),
    );
    expect(transitionPassOdds("hold", 1, 5, 1)).toBeLessThan(transitionPassOdds("hold", 1, 3, 1));
    // Rakip yarı sahada pres farkı etkilemez.
    expect(transitionPassOdds("hold", 3, 5, 1)).toBe(transitionPassOdds("hold", 3, 1, 1));
  });

  it("adam adama: tekniği zayıf oyuncu ezilir, çok iyi olan kurtulur; yorar", () => {
    expect(manMarkingOdds("man", 6, 1)).toBeLessThan(1);
    expect(manMarkingOdds("man", 18, 1)).toBeGreaterThan(1);
    // Ortalama oyuncuya karşı savunan kazançlıdır (yakın takip avantajı).
    expect(manMarkingOdds("man", MODEL.pivot.outfield, 1)).toBeLessThan(1);
    expect(manBeatenChance("man", 1)).toBeGreaterThan(0);
    expect(optionsDrain({ ...NO_OPTIONS, marking: "man" }, 1)).toBeGreaterThan(1);
    expect(optionsDrain({ ...NO_OPTIONS, transition: "hold" }, 1)).toBeLessThan(1);
  });

  it("ofsayt tuzağı: yüksek hat ve iyi pozisyon alma tuzağı tutturur, tersi bozar", () => {
    const good = trapQuality(15, 5, 1);
    const neutral = trapQuality(MODEL.pivot.outfield, 3, 1);
    const bad = trapQuality(6, 1, 1);
    expect(neutral).toBe(1);
    expect(trapCatchChance(good)).toBeGreaterThan(trapCatchChance(neutral));
    expect(trapCatchChance(neutral)).toBeGreaterThan(trapCatchChance(bad));
    expect(trapBeatenChance(bad)).toBeGreaterThan(trapBeatenChance(neutral));
    expect(trapBeatenChance(neutral)).toBeGreaterThan(trapBeatenChance(good));
  });

  it("hücum yönü: seçilen koridor öne çıkar; zayıf savunmacıya karşı kazandırır, güçlüye karşı tıkanır", () => {
    expect([focusLane("left"), focusLane("center"), focusLane("right")]).toEqual([0, 1, 2]);
    expect(sideWeight("left", 0)).toBeGreaterThan(1);
    expect(sideWeight("left", 1)).toBe(1);
    // Yalnız kalan savunmacı sınanır: pozisyon alması zayıfsa hücum kazançlı, güçlüyse zararlı.
    expect(sideOdds("left", 3, 0, 6, 1)).toBeGreaterThan(1);
    expect(sideOdds("left", 3, 0, 15, 1)).toBeLessThan(1);
    // Seçilmeyen koridor ve kendi yarı sahası etkilenmez.
    expect(sideOdds("left", 3, 2, 6, 1)).toBe(1);
    expect(sideOdds("left", 1, 0, 6, 1)).toBe(1);
    // Merkez en çok kapanan yerdir: aynı savunmaya karşı kanattan daha zor.
    const pivot = MODEL.pivot.outfield;
    expect(sideOdds("center", 3, 1, pivot, 1)).toBeLessThan(sideOdds("left", 3, 0, pivot, 1));
  });

  it("oyun kurulumu: kısa kurulum prese göre, uzun kurulum yalnızca kendi ceza sahasında", () => {
    expect(buildUpLongBall("short", 0)).toBeLessThan(1);
    expect(buildUpLongBall("long", 0)).toBeGreaterThan(1);
    expect(buildUpLongBall("long", 2)).toBe(1);
    expect(buildUpOdds("short", 0, 1, 1)).toBeGreaterThan(1);
    expect(buildUpOdds("short", 1, 5, 1)).toBeLessThan(1);
    expect(buildUpOdds("short", 2, 5, 1)).toBe(1);
    expect(buildUpOdds("long", 0, 5, 1)).toBe(1);
    // Uzun kurulum: uzun top daha çok kaybedilir ama yoğun presi atlar.
    expect(buildUpLongOdds("long", 0, 3, 0, 1)).toBeLessThan(1);
    expect(buildUpLongOdds("long", 0, 5, 0, 1)).toBeGreaterThan(
      buildUpLongOdds("long", 0, 3, 0, 1),
    );
    // Kafası iyi forvetle işe yarar, havada güçlü stoperlere karşı etkisizdir.
    expect(buildUpLongOdds("long", 0, 3, 4, 1)).toBeGreaterThan(
      buildUpLongOdds("long", 0, 3, -4, 1),
    );
    expect(buildUpLongOdds("long", 2, 5, 4, 1)).toBe(1);
    expect(buildUpLongOdds("short", 0, 5, 4, 1)).toBe(1);
    // Kendi ceza sahasından atılan uzun top forvetlere gider.
    expect(buildUpLongTarget("long", 0)).toBe(true);
    expect(buildUpLongTarget("long", 1)).toBe(false);
    expect(buildUpLongTarget("mixed", 0)).toBe(false);
  });

  it("yakın markaj: hedef zorlanır; markajı yapan yorulur ve bölgesinde boşluk bırakır", () => {
    expect(tightReceive(1)).toBeLessThan(1);
    expect(tightSuccess(1)).toBeLessThan(1);
    expect(tightDrain(1)).toBeGreaterThan(1);
    expect(tightVacate(1)).toBeLessThan(1);
    expect(tightGap(0.4, 1)).toBeGreaterThan(tightGap(0.1, 1));
  });

  it("sertlik: sert daha çok top kazanır, daha çok faul ve kart; dikkatli tersi", () => {
    for (const f of [aggressionWin, aggressionFoul, aggressionCard]) {
      expect(f("hard", 1)).toBeGreaterThan(1);
      expect(f("careful", 1)).toBeLessThan(1);
      expect(f("hard", 1) * f("careful", 1)).toBeCloseTo(1, 10);
    }
  });
});

describe("ayrıntılı talimatlar: maçta", () => {
  it("talimat seçilmeyince maç eskisiyle birebir aynı (varsayılanı açıkça vermek de aynı)", () => {
    for (let i = 0; i < 8; i++) {
      const seed = `opt:default:${i}`;
      const plain = simulateMatch(A, B, seed, OFF);
      const explicit = simulateMatch(
        withIns(A, DEFAULT_TACTIC_OPTIONS),
        withIns(B, DEFAULT_TACTIC_OPTIONS),
        seed,
        OFF,
      );
      expect(outcome(explicit)).toEqual(outcome(plain));
    }
  });

  it("sert takım daha çok faul yapar ve kart görür; dikkatli takım daha az", () => {
    const n = 80;
    const fouls = (rs: MatchResult[]) => rs.reduce((s, r) => s + r.stats.fouls.home, 0) / n;
    const cards = (rs: MatchResult[]) =>
      count(rs, (e) => e.side === "home" && e.type === "yellowCard") / n;
    const normal = play(A, B, "sertlik", n);
    const hard = play(withIns(A, { aggression: "hard" }), B, "sertlik", n);
    const careful = play(withIns(A, { aggression: "careful" }), B, "sertlik", n);
    expect(fouls(hard)).toBeGreaterThan(fouls(normal) * 1.12);
    expect(fouls(careful)).toBeLessThan(fouls(normal) * 0.9);
    expect(cards(hard)).toBeGreaterThan(cards(normal));
    expect(cards(careful)).toBeLessThan(cards(normal));
  });

  it("hücum yönü: paslar seçilen koridora yığılır", () => {
    const n = 30;
    // Ev sahibinin çıktı bölgeleri: 0–2 sol koridor, 3–5 merkez, 6–8 sağ.
    const share = (rs: MatchResult[], lane: number) => {
      const passes = (e: MatchResult["events"][number]) => e.side === "home" && e.type === "pass";
      return (
        count(rs, (e) => passes(e) && e.zone !== null && Math.floor(e.zone / 3) === lane) /
        count(rs, passes)
      );
    };
    const mixed = play(A, B, "yon", n);
    const left = play(withIns(A, { attackSide: "left" }), B, "yon", n);
    const right = play(withIns(A, { attackSide: "right" }), B, "yon", n);
    const center = play(withIns(A, { attackSide: "center" }), B, "yon", n);
    expect(share(left, 0)).toBeGreaterThan(share(mixed, 0) + 0.08);
    expect(share(right, 2)).toBeGreaterThan(share(mixed, 2) + 0.08);
    expect(share(center, 1)).toBeGreaterThan(share(mixed, 1) + 0.08);
  });

  it("oyun kurulumu: kaleci uzun kurulumda daha çok, kısa kurulumda daha az uzun top atar", () => {
    const n = 40;
    const keeper = A.tactic.lineup.find((s) => s.slot === 0)!.playerId;
    const longBalls = (rs: MatchResult[]) =>
      count(rs, (e) => e.type === "longBall" && e.playerId === keeper) / n;
    const mixed = longBalls(play(A, B, "kurulum", n));
    const short = longBalls(play(withIns(A, { buildUp: "short" }), B, "kurulum", n));
    const long = longBalls(play(withIns(A, { buildUp: "long" }), B, "kurulum", n));
    expect(long).toBeGreaterThan(mixed * 1.15);
    expect(short).toBeLessThan(mixed * 0.7);
  });

  it("ofsayt tuzağı: tuzak kuran takım faul olmadan serbest vuruş kazanır (ofsayt)", () => {
    const n = 25;
    /** Önünde faul olmayan, deplasman takımının kullandığı serbest vuruşlar. */
    const offsides = (rs: MatchResult[]) =>
      rs.reduce((sum, r) => {
        let found = 0;
        r.events.forEach((e, i) => {
          if (e.type !== "freeKick" || e.side !== "away") return;
          const before = r.events[i - 1];
          if (
            before &&
            before.type !== "foul" &&
            before.type !== "yellowCard" &&
            before.type !== "redCard" &&
            before.type !== "injury"
          )
            found++;
        });
        return sum + found;
      }, 0);
    expect(offsides(play(A, B, "tuzak", n))).toBe(0);
    const trapped = offsides(
      play(A, withIns(B, { offsideTrap: true, defensiveLine: 5 }), "tuzak", n),
    );
    expect(trapped).toBeGreaterThan(n * 0.5);
  });

  it("adam adama yorar, topu tutmak dinlendirir (maç sonu kondisyonu)", () => {
    const end = (team: EngineTeam) => {
      const r = simulateMatch(team, B, "opt:kondisyon", OFF);
      const starters = r.lineups.home.slice(1).map((p) => p.playerId);
      return starters.reduce((s, id) => s + r.finalCondition.home[id]!, 0) / starters.length;
    };
    const base = end(A);
    expect(end(withIns(A, { marking: "man" }))).toBeLessThan(base);
    expect(end(withIns(A, { transition: "hold" }))).toBeGreaterThan(base);
  });

  it("yakın markaj: hedef topla daha az buluşur; sahada olmayan oyuncu seçilirse etkisizdir", () => {
    const n = 60;
    const slots = FORMATION_SLOTS[B.tactic.formation];
    const star = [...B.tactic.lineup].sort((a, b) => slots[b.slot]!.x - slots[a.slot]!.x)[0]!
      .playerId;
    const received = (rs: MatchResult[]) =>
      count(rs, (e) => e.type === "pass" && e.targetPlayerId === star) / n;
    const mark = (id: string): EngineTeam => ({ ...A, tactic: { ...A.tactic, tightMarking: id } });
    const free = play(A, B, "yakin", n);
    const marked = play(mark(star), B, "yakin", n);
    expect(received(marked)).toBeLessThan(received(free) * 0.85);

    // Yedekteki (oynamayan) ya da bilinmeyen oyuncu: maç birebir aynı.
    const benched = B.tactic.bench[0]!;
    for (const id of [benched, "boyle-biri-yok"]) {
      const same = simulateMatch(mark(id), B, "opt:yakin:0", OFF);
      expect(outcome(same)).toEqual(outcome(free[0]!));
    }
  });

  it("senaryoda ayrıntılı talimat değişince taktik değişikliği sayılır", () => {
    const team: EngineTeam = {
      ...A,
      tactic: { ...A.tactic, scenarios: { losing: { aggression: "hard", transition: "direct" } } },
    };
    const changed = play(team, B, "senaryo", 30).filter((r) =>
      r.events.some((e) => e.type === "tacticChange" && e.side === "home"),
    );
    // Ev sahibi 30 maçın bir kısmında geriye düşer: her seferinde senaryoya geçilir.
    expect(changed.length).toBeGreaterThan(5);
  });

  it("taktik gücü 0 iken güce bağlı talimatlar maçı değiştirmez", () => {
    const zero = { ...OFF, tacticStrength: 0 };
    const tuned = withIns(A, { transition: "direct", marking: "man", aggression: "hard" });
    const marked: EngineTeam = {
      ...tuned,
      tactic: { ...tuned.tactic, tightMarking: B.tactic.lineup[9]!.playerId },
    };
    for (let i = 0; i < 4; i++) {
      const seed = `opt:sifir:${i}`;
      expect(outcome(simulateMatch(marked, withIns(B, { offsideTrap: true }), seed, zero))).toEqual(
        outcome(simulateMatch(A, B, seed, zero)),
      );
    }
  });
});
