import { describe, expect, it } from "vitest";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import type { EngineTeam, MatchResult } from "./types";

/** Kupa: uzatma ve penaltı atışları (GAME_DESIGN › Lig kupası). */
const LEAGUE = { recordFrames: false, substitutions: true } as const;
const CUP = { ...LEAGUE, extraTimeSeconds: 1800, penaltyShootout: true } as const;
const teams = makeBalancedTeams("kupa", 12);
const pair = (i: number): [EngineTeam, EngineTeam] => {
  const h = i % 12;
  return [teams[h]!, teams[(h + 1 + (Math.floor(i / 12) % 11)) % 12]!];
};
const winner = (r: MatchResult) => {
  if (r.score.home !== r.score.away) return r.score.home > r.score.away ? "home" : "away";
  if (!r.penalties) return null;
  return r.penalties.home > r.penalties.away ? "home" : "away";
};

/** Normal süresi berabere biten maç bulur (uzatma testleri için). */
function drawnSeeds(n: number): { home: EngineTeam; away: EngineTeam; seed: string }[] {
  const out: { home: EngineTeam; away: EngineTeam; seed: string }[] = [];
  for (let i = 0; out.length < n && i < 400; i++) {
    const [home, away] = pair(i);
    const seed = `uzatma:${i}`;
    const r = simulateMatch(home, away, seed, LEAGUE);
    if (r.score.home === r.score.away) out.push({ home, away, seed });
  }
  return out;
}

describe("uzatma ve penaltı atışları", () => {
  it("lig ayarıyla (uzatma yok) maç eskisi gibi: 90 dakika, atış yok", () => {
    const [home, away] = pair(0);
    const r = simulateMatch(home, away, "lig", LEAGUE);
    expect(r.extraTime).toBe(false);
    expect(r.penalties).toBeNull();
    expect(r.shootout).toEqual([]);
    // Maç 90 dakika + iki devrenin eklenen süresi kadar sürer (GAME_DESIGN › Uzatma dakikaları).
    const added = r.events.filter((e) => e.type === "addedTime").map((e) => e.added!);
    expect(added).toHaveLength(2);
    expect(r.events.at(-1)).toMatchObject({
      type: "fullTime",
      minute: 90,
      added: added[1],
      t: 5400 + (added[0]! + added[1]!) * 60,
    });
  });

  it("normal süre kazananı belli maç kupada da aynı biter (uzatma oynanmaz)", () => {
    for (let i = 0; i < 30; i++) {
      const [home, away] = pair(i);
      const league = simulateMatch(home, away, `karar:${i}`, LEAGUE);
      if (league.score.home === league.score.away) continue;
      const cup = simulateMatch(home, away, `karar:${i}`, CUP);
      expect(cup.extraTime).toBe(false);
      expect(cup.score).toEqual(league.score);
      expect(cup.events.length).toBe(league.events.length);
    }
  });

  it("berabere biten maç 120 dakikaya uzar; uzatmada da olay, kondisyon ve konum var", () => {
    const [{ home, away, seed }] = drawnSeeds(1) as [
      { home: EngineTeam; away: EngineTeam; seed: string },
    ];
    const league = simulateMatch(home, away, seed, LEAGUE);
    const cup = simulateMatch(home, away, seed, { ...CUP, recordFrames: true });
    expect(cup.extraTime).toBe(true);
    // Normal süre (eklenen süreyle) birebir aynı oynanır; son olay tam bitiş anında olabilir:
    // uzatmanın başlama vuruşuna kadar kesilir.
    const regulationEnd = league.events.at(-1)!.t;
    const extraKickoff = cup.events.findIndex((e) => e.type === "kickoff" && e.t >= regulationEnd);
    const regular = cup.events.slice(0, extraKickoff).filter((e) => e.type !== "fullTime");
    expect(regular.map((e) => e.type)).toEqual(
      league.events.filter((e) => e.type !== "fullTime").map((e) => e.type),
    );
    const last = cup.events.at(-1)!;
    // Uzatmanın eklenen süresi yoktur: 30 dakika sonra biter, saat 120'yi gösterir.
    expect(last).toMatchObject({ type: "fullTime", minute: 120, t: regulationEnd + 1800 });
    expect(last.added).toBeUndefined();
    expect(cup.events.some((e) => e.minute > 90 && e.minute <= 120 && e.type === "pass")).toBe(
      true,
    );
    // Uzatmanın başlama vuruşu (golden sonraki başlama vuruşları da "kickoff" olduğundan sayılmaz).
    expect(cup.events[extraKickoff]).toMatchObject({
      type: "kickoff",
      t: regulationEnd,
      minute: 91,
    });
    // Kondisyon örnekleri geçen dakikayladır (eklenen süre dahil).
    expect(cup.condition.at(-1)!.minute).toBe((regulationEnd + 1800) / 60);
    expect(cup.frames.at(-1)!.t).toBeGreaterThan(regulationEnd + 1790);
    // Uzatmada oyuncular daha çok yorulur.
    const tiredLeague = Object.values(league.finalCondition.home);
    const tiredCup = Object.values(cup.finalCondition.home);
    const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
    expect(avg(tiredCup)).toBeLessThan(avg(tiredLeague));
  });

  it("kupada her maçın kazananı var; eşitlik sürerse penaltı atışları kuralına uygun", () => {
    let shootouts = 0;
    let kicks = 0;
    let scored = 0;
    for (const { home, away, seed } of drawnSeeds(60)) {
      const r = simulateMatch(home, away, seed, CUP);
      expect(winner(r)).not.toBeNull();
      if (!r.penalties) continue;
      shootouts++;
      expect(r.score.home).toBe(r.score.away);
      expect(r.penalties.home).not.toBe(r.penalties.away);
      const s = r.shootout;
      expect(s.filter((k) => k.side === "home" && k.scored).length).toBe(r.penalties.home);
      expect(s.filter((k) => k.side === "away" && k.scored).length).toBe(r.penalties.away);
      // Sırayla atılır; iki taraf arasındaki atış farkı en çok 1.
      for (let i = 1; i < s.length; i++) expect(s[i]!.side).not.toBe(s[i - 1]!.side);
      const taken = (side: string) => s.filter((k) => k.side === side).length;
      expect(Math.abs(taken("home") - taken("away"))).toBeLessThanOrEqual(1);
      // İlk 5 atış bitmeden sonuç kesinleşirse durur; sonra her iki taraf eşit sayıda atar.
      if (s.length > 10) expect(s.length % 2).toBe(0);
      kicks += s.length;
      scored += s.filter((k) => k.scored).length;
    }
    expect(shootouts).toBeGreaterThan(5);
    // Gerçek futbolda atışların ~%75'i gol.
    expect(scored / kicks).toBeGreaterThan(0.62);
    expect(scored / kicks).toBeLessThan(0.88);
  });

  it("aynı girdi aynı sonucu verir (atışlar dahil)", () => {
    const [{ home, away, seed }] = drawnSeeds(1) as [
      { home: EngineTeam; away: EngineTeam; seed: string },
    ];
    const a = simulateMatch(home, away, seed, CUP);
    const b = simulateMatch(home, away, seed, CUP);
    expect(b.score).toEqual(a.score);
    expect(b.penalties).toEqual(a.penalties);
    expect(b.shootout).toEqual(a.shootout);
  });
});
