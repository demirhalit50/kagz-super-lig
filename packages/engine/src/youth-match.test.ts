import { describe, expect, it } from "vitest";
import {
  DEFAULT_YOUTH_MATCH_RULES as RULES,
  simulateYouthMatch,
  youthTeamStrength,
  type YouthMatchPlayer,
  type YouthMatchTeam,
} from "./youth-match";

const POSITIONS = ["GK", "CB", "CB", "LB", "RB", "DM", "CM", "CM", "LW", "RW", "ST"] as const;
const squad = (prefix: string, ability: number, bench = 3): YouthMatchTeam => {
  const player = (i: number, position: YouthMatchPlayer["position"]): YouthMatchPlayer => ({
    id: `${prefix}${i}`,
    position,
    currentAbility: ability,
  });
  return {
    starters: POSITIONS.map((p, i) => player(i, p)),
    bench: Array.from({ length: bench }, (_, i) => player(11 + i, i === 0 ? "ST" : "CM")),
  };
};

describe("basit PAF maçı", () => {
  it("deterministik: aynı kadro ve tohum aynı sonucu verir", () => {
    const a = simulateYouthMatch(squad("h", 45), squad("a", 45), "paf-1");
    expect(simulateYouthMatch(squad("h", 45), squad("a", 45), "paf-1")).toEqual(a);
    expect(simulateYouthMatch(squad("h", 45), squad("a", 45), "paf-2")).not.toEqual(a);
  });

  it("skor gol atanlarla tutarlı; goller sahadaki oyunculardan, kaleci atmaz", () => {
    for (let i = 0; i < 200; i++) {
      const home = squad("h", 45);
      const away = squad("a", 45);
      const r = simulateYouthMatch(home, away, `tutarli:${i}`);
      expect(r.scorers.filter((s) => s.side === "home")).toHaveLength(r.score.home);
      expect(r.scorers.filter((s) => s.side === "away")).toHaveLength(r.score.away);
      expect(r.scorers.map((s) => s.minute)).toEqual(
        [...r.scorers.map((s) => s.minute)].sort((x, y) => x - y),
      );
      for (const s of r.scorers) {
        expect(s.minute).toBeGreaterThanOrEqual(1);
        expect(s.minute).toBeLessThanOrEqual(90);
        expect(s.playerId).not.toBe(`${s.side === "home" ? "h" : "a"}0`);
        expect(r.minutes[s.playerId]).toBeGreaterThan(0);
      }
    }
  });

  it("dakikalar: takım başına 990 dakika; yedekler 55–80 arasında girer", () => {
    for (let i = 0; i < 50; i++) {
      const r = simulateYouthMatch(squad("h", 45), squad("a", 45, 0), `dakika:${i}`);
      const total = (prefix: string) =>
        Object.entries(r.minutes)
          .filter(([id]) => id.startsWith(prefix))
          .reduce((s, [, m]) => s + m, 0);
      expect(total("h")).toBe(990);
      expect(total("a")).toBe(990);
      // Ev sahibinin üç yedeği de girer; deplasmanın yedeği yok, 11 oyuncu 90'ar dakika oynar.
      for (const id of ["h11", "h12", "h13"]) {
        expect(r.minutes[id]).toBeGreaterThanOrEqual(10);
        expect(r.minutes[id]).toBeLessThanOrEqual(35);
      }
      expect(Object.keys(r.minutes).filter((id) => id.startsWith("a"))).toHaveLength(11);
    }
  });

  it("güçlü takım daha çok kazanır; ortalama gol makul; ev sahibi biraz avantajlı", () => {
    const n = 2000;
    const tally = (homeAbility: number, awayAbility: number) => {
      let home = 0;
      let away = 0;
      let goals = 0;
      for (let i = 0; i < n; i++) {
        const r = simulateYouthMatch(squad("h", homeAbility), squad("a", awayAbility), `guc:${i}`);
        goals += r.score.home + r.score.away;
        if (r.score.home > r.score.away) home++;
        else if (r.score.home < r.score.away) away++;
      }
      return { home: home / n, away: away / n, goals: goals / n };
    };
    const even = tally(45, 45);
    expect(even.goals).toBeGreaterThan(2.2);
    expect(even.goals).toBeLessThan(3.2);
    expect(even.home).toBeGreaterThan(even.away);
    expect(even.home - even.away).toBeLessThan(0.15);
    const strong = tally(55, 45);
    expect(strong.home).toBeGreaterThan(even.home + 0.15);
    expect(strong.home).toBeLessThan(0.9);
    console.info(
      `PAF maçı (${n} maç): eşit takımlarda gol ${even.goals.toFixed(2)}, ev %${(even.home * 100).toFixed(0)} / dep %${(even.away * 100).toFixed(0)}; ` +
        `10 MY güçlü ev sahibi %${(strong.home * 100).toFixed(0)} kazanır`,
    );
  });

  it("eksik kadro zayıflatır; sahaya kimse çıkaramayan takım gol atamaz", () => {
    const full = squad("h", 45);
    const short: YouthMatchTeam = { starters: full.starters.slice(0, 8), bench: [] };
    expect(youthTeamStrength(short, RULES)).toBe(45 - 3 * RULES.missingPenalty);
    const empty: YouthMatchTeam = { starters: [], bench: [] };
    for (let i = 0; i < 30; i++) {
      const r = simulateYouthMatch(empty, squad("a", 45), `bos:${i}`);
      expect(r.score.home).toBe(0);
      expect(Object.keys(r.minutes).every((id) => id.startsWith("a"))).toBe(true);
    }
  });
});
