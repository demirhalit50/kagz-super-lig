import { describe, expect, it } from "vitest";
import { captainRelief, moraleAfterGoal, moraleDecay } from "./condition";
import { MODEL } from "./model";
import { scale } from "./modifiers";
import { simulateMatch } from "./simulate";
import { buildTeam, concedingRelief, sendOff, substitute } from "./team";
import { makeBalancedTeams } from "./test-helpers";
import {
  DEFAULT_ENGINE_CONFIG,
  type EnginePlayer,
  type EngineTeam,
  type MatchResult,
} from "./types";

/**
 * Kaptan (GAME_DESIGN › Vurucular ve kaptan): kaptan sahadayken takımı gol yediğinde moral düşüşü
 * azalır. Azalma kaptanın soğukkanlılık ve karar verme ortalamasına bağlıdır: 10 ve altında %0,
 * 20'de %100 (`captainMaxRelief`), arası doğrusal. Kaptan oyundan çıkınca etki biter.
 */
const ON = { recordFrames: false, substitutions: true } as const;
const MAX = DEFAULT_ENGINE_CONFIG.captainMaxRelief;
const teams = makeBalancedTeams("captain", 12);
const [A, B] = teams as [EngineTeam, EngineTeam];
const outcome = (r: MatchResult) => ({ score: r.score, stats: r.stats, events: r.events.length });

/** Soğukkanlılığı ve karar vermesi verilen değerlerde olan oyuncu (gerisi aynı). */
const minded = (p: EnginePlayer, composure: number, decisions = composure): EnginePlayer => ({
  ...p,
  attributes: {
    ...p.attributes,
    mental: { ...p.attributes.mental, composure, decisions },
  },
});
/** Takımda yalnızca `id`'li oyuncunun soğukkanlılığı ve karar vermesi değişir. */
const withMind = (team: EngineTeam, id: string, value: number): EngineTeam => ({
  ...team,
  players: team.players.map((p) => (p.id === id ? minded(p, value) : p)),
});
const withCaptain = (team: EngineTeam, captain: string): EngineTeam => ({
  ...team,
  tactic: { ...team.tactic, setPieceTakers: { ...team.tactic.setPieceTakers, captain } },
});
const starterId = (team: EngineTeam, slot: number) =>
  team.tactic.lineup.find((e) => e.slot === slot)!.playerId;

describe("kaptan", () => {
  it("azalma: ortalama 10 ve altında 0, 20'de en çok, arası doğrusal", () => {
    const captain = (composure: number, decisions: number) =>
      minded(A.players[0]!, composure, decisions);
    expect(MAX).toBe(1);
    expect(captainRelief(captain(10, 10), MAX)).toBe(0);
    expect(captainRelief(captain(4, 12), MAX)).toBe(0);
    expect(captainRelief(captain(20, 20), MAX)).toBe(1);
    expect(captainRelief(captain(15, 15), MAX)).toBeCloseTo(0.5, 10);
    expect(captainRelief(captain(20, 10), MAX)).toBeCloseTo(0.5, 10);
    expect(captainRelief(captain(12, 12), MAX)).toBeCloseTo(0.2, 10);
    // Ayar küçükse etki o oranda; 0'sa yok; bozuk ayar sınırda kalır.
    expect(captainRelief(captain(20, 20), 0.4)).toBe(0.4);
    expect(captainRelief(captain(15, 15), 0.4)).toBeCloseTo(0.2, 10);
    expect(captainRelief(captain(20, 20), 0)).toBe(0);
    expect(captainRelief(captain(20, 20), 5)).toBe(1);
  });

  it("gol yiyince moral düşüşü azalma oranında küçülür; atan takım etkilenmez", () => {
    const M = MODEL.morale;
    expect(moraleAfterGoal(0, false)).toBe(-M.goalAgainst);
    expect(moraleAfterGoal(0, false, 0)).toBe(-M.goalAgainst);
    expect(moraleAfterGoal(0, false, 0.4)).toBeCloseTo(-M.goalAgainst * 0.6, 10);
    expect(moraleAfterGoal(0, true, 0.4)).toBe(M.goalFor);
    // En iyi kaptanla (azalma 1) gol yiyen takımın morali hiç düşmez.
    expect(moraleAfterGoal(0, false, 1)).toBe(0);
  });

  it("moral ölçülebilir büyüklükte: gol sonrası oran farkı ev sahibi avantajı kadar, ~17 dakikada yarılanır", () => {
    const M = MODEL.morale;
    // Kaptansız takım gol yedi: atanla arasındaki moral farkı ve başarı oranına çarpan.
    const gap = moraleAfterGoal(0, true) - moraleAfterGoal(0, false);
    const odds = scale(gap, M.effect);
    const home = 1 + MODEL.homeOdds * DEFAULT_ENGINE_CONFIG.homeAdvantage;
    expect(odds).toBeGreaterThan(1.04);
    expect(odds).toBeLessThan(home + 0.03);
    // En iyi kaptan farkın büyük kısmını siler: geriye yalnızca atanın sevinci kalır.
    const calm = moraleAfterGoal(0, true) - moraleAfterGoal(0, false, 1);
    expect(calm).toBeLessThan(gap / 3);
    // Sönme: 17 dakika sonra yarısı civarı.
    let m = gap;
    for (let i = 0; i < 17; i++) m = moraleDecay(m);
    expect(m / gap).toBeGreaterThan(0.4);
    expect(m / gap).toBeLessThan(0.6);
  });

  it("taktikteki kaptan ilk 11'deyse o; değilse ya da seçilmediyse motor en iyisini seçer", () => {
    expect(buildTeam(withCaptain(A, starterId(A, 7)), "home").captain).toBe(7);

    // Motorun seçimi: soğukkanlılık + karar verme toplamı en yüksek ilk 11 oyuncusu.
    const boosted = withMind(A, starterId(A, 4), 20);
    expect(buildTeam(boosted, "home").captain).toBe(4);
    // Yedekteki oyuncu kaptan seçilmişse (ilk 11'de değil) yine motor seçer.
    expect(buildTeam(withCaptain(boosted, A.tactic.bench[0]!), "home").captain).toBe(4);
    // Eşitlikte küçük yuva (kaleci dahil).
    const equal: EngineTeam = { ...A, players: A.players.map((p) => minded(p, 12)) };
    expect(buildTeam(equal, "home").captain).toBe(0);
  });

  it("kaptan oyundan çıkınca (değişiklik, kırmızı kart, sakatlık) etki biter", () => {
    const captain = starterId(A, 6);
    const team = withCaptain(withMind(A, captain, 20), captain);
    const fresh = () => buildTeam(team, "home");
    expect(concedingRelief(fresh(), MAX)).toBe(1);

    const subbed = fresh();
    substitute(subbed, 6, 0);
    expect(concedingRelief(subbed, MAX)).toBe(0);
    // Başka bir oyuncu çıkınca kaptanın etkisi sürer.
    const other = fresh();
    substitute(other, 5, 0);
    expect(concedingRelief(other, MAX)).toBe(1);

    const sentOff = fresh();
    sendOff(sentOff, 6, 600);
    expect(concedingRelief(sentOff, MAX)).toBe(0);

    const injured = fresh();
    injured.injured[6] = true;
    expect(concedingRelief(injured, MAX)).toBe(0);
  });

  it("ayar 0'ken kaptan seçimi maçı değiştirmez; açıkken değiştirir", () => {
    // Aynı kadro, yalnızca kol bandı değişir: kaptan çok soğukkanlı (20) ya da hiç değil (1).
    const calm = starterId(A, 3);
    const nervous = starterId(A, 9);
    const squad = withMind(withMind(A, calm, 20), nervous, 1);
    const off = { ...ON, captainMaxRelief: 0 };
    let changed = 0;
    for (let i = 0; i < 30; i++) {
      const seed = `kaptan:${i}`;
      expect(outcome(simulateMatch(withCaptain(squad, calm), B, seed, off))).toEqual(
        outcome(simulateMatch(withCaptain(squad, nervous), B, seed, off)),
      );
      const good = simulateMatch(withCaptain(squad, calm), B, seed, ON);
      const bad = simulateMatch(withCaptain(squad, nervous), B, seed, ON);
      if (JSON.stringify(outcome(good)) !== JSON.stringify(outcome(bad))) changed++;
    }
    expect(changed).toBeGreaterThan(0);
  });

  it("kaptan seçilmeyen maç, motorun seçeceği oyuncu kaptan yazılmış maçla birebir aynı", () => {
    for (let i = 0; i < 10; i++) {
      const home = teams[i % 12]!;
      const away = teams[(i + 5) % 12]!;
      const auto = buildTeam(home, "home").captain;
      const explicit = withCaptain(home, starterId(home, auto));
      expect(outcome(simulateMatch(explicit, away, `kaptan-oto:${i}`, ON))).toEqual(
        outcome(simulateMatch(home, away, `kaptan-oto:${i}`, ON)),
      );
    }
  });
});
