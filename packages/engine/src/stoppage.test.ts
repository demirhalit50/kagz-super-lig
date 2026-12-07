import { formatMatchMinute, matchClock, matchPeriods } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import {
  advance,
  clockSeconds,
  createContext,
  eventMinute,
  owe,
  scenarioSeconds,
  settle,
  tickMinutes,
} from "./context";
import { MODEL } from "./model";
import { simulateMatch } from "./simulate";
import { buildTeam, refreshTeam } from "./team";
import { makeBalancedTeams } from "./test-helpers";
import { DEFAULT_ENGINE_CONFIG, type EngineTeam, type MatchResult } from "./types";

/**
 * Uzatma dakikaları (GAME_DESIGN › Uzatma dakikaları): duraklamalar saatten düşer, devrenin sonuna
 * eklenir; olayların `t`'si geçen süredir, `minute` / `added` ekrandaki saat.
 */

const [A, B] = makeBalancedTeams("stoppage", 2) as [EngineTeam, EngineTeam];
const ON = { recordFrames: false, substitutions: true } as const;
const HALF = DEFAULT_ENGINE_CONFIG.matchLengthSeconds / 2;
const S = MODEL.stoppage;

const play = (n: number, config: object = ON) =>
  Array.from({ length: n }, (_, i) => simulateMatch(A, B, `stoppage:${i}`, config));
const announced = (r: MatchResult) =>
  r.events.filter((e) => e.type === "addedTime").map((e) => e.added!) as [number, number];
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

describe("uzatma dakikaları", () => {
  const matches = play(150);

  it("her devrenin normal süresi dolunca eklenen süre duyurulur ve devre o kadar uzar", () => {
    for (const r of matches) {
      const notices = r.events.filter((e) => e.type === "addedTime");
      expect(notices).toHaveLength(2);
      const [first, second] = announced(r);
      expect(first).toBeGreaterThanOrEqual(S.min);
      expect(first).toBeLessThanOrEqual(S.max[0]);
      expect(second).toBeGreaterThanOrEqual(S.min);
      expect(second).toBeLessThanOrEqual(S.max[1]);

      const halfTime = r.events.find((e) => e.type === "halfTime")!;
      const fullTime = r.events.at(-1)!;
      const half = HALF + first * 60;
      const end = half + HALF + second * 60;
      expect(halfTime).toMatchObject({ t: half, minute: 45, added: first });
      expect(fullTime).toMatchObject({ type: "fullTime", t: end, minute: 90, added: second });

      // Duyuru normal süre dolar dolmaz (son aksiyon bitince) gelir; takımı ve oyuncusu yoktur.
      expect(notices[0]).toMatchObject({ minute: 45, added: first, side: null, playerId: null });
      expect(notices[0]!.t).toBeGreaterThanOrEqual(HALF);
      expect(notices[0]!.t).toBeLessThan(half);
      expect(notices[1]).toMatchObject({ minute: 90, added: second, side: null });
      expect(notices[1]!.t).toBeGreaterThanOrEqual(half + HALF);
      expect(notices[1]!.t).toBeLessThan(end);
    }
  });

  it("eklenen sürede dakika 45 / 90'da kalır, `added` kaçıncı dakika olduğunu söyler", () => {
    let inAdded = 0;
    for (const r of matches) {
      const [first, second] = announced(r);
      const periods = matchPeriods(r.events);
      expect(periods).toEqual({
        firstHalfEnd: HALF + first * 60,
        secondHalfEnd: 2 * HALF + (first + second) * 60,
      });
      const halfIndex = r.events.findIndex((e) => e.type === "halfTime");
      r.events.forEach((e, i) => {
        const firstHalf = i <= halfIndex;
        if (e.added === undefined) {
          expect(e.minute).toBeGreaterThanOrEqual(firstHalf ? 1 : 46);
          expect(e.minute).toBeLessThanOrEqual(firstHalf ? 45 : 90);
        } else {
          inAdded++;
          expect(e.minute).toBe(firstHalf ? 45 : 90);
          expect(e.added).toBeGreaterThanOrEqual(1);
          expect(e.added).toBeLessThanOrEqual(firstHalf ? first : second);
        }
        // Ekrandaki saat (shared `matchClock`) olayın dakikasıyla aynı; tam dakika sınırındaki
        // olayda saat bir önceki dakikayı gösterebilir. Devre arasında, devre düdüğünden sonra
        // yazılan olay (ikinci yarının başlama vuruşu) ikinci yarının ilk dakikasındadır.
        // Duyurunun `added`'ı eklenen toplam süredir.
        if (e.t % 60 !== 0 && e.type !== "addedTime") {
          expect(formatMatchMinute(e)).toBe(formatMatchMinute(matchClock(e.t, periods)));
        }
      });
      expect(r.events[halfIndex + 1]).toMatchObject({ type: "kickoff", minute: 46 });
      expect(r.events[halfIndex + 1]!.added).toBeUndefined();
    }
    // Eklenen sürede de oyun oynanır.
    expect(inAdded / matches.length).toBeGreaterThan(30);
  });

  it("ortalama ilk yarı +2, ikinci yarı +5 dakika; duraklaması çok olan devre daha çok uzar", () => {
    const first = mean(matches.map((r) => announced(r)[0]));
    const second = mean(matches.map((r) => announced(r)[1]));
    console.info(`Eklenen süre (150 maç): ilk yarı +${first.toFixed(2)}, ikinci yarı +${second.toFixed(2)}`);
    expect(first).toBeGreaterThan(1.6);
    expect(first).toBeLessThan(2.8);
    expect(second).toBeGreaterThan(4);
    expect(second).toBeLessThan(5.6);
    // Oyuncu değişikliği kapalıyken ikinci yarının duraklaması azalır (maç başına ~7,5 değişiklik).
    const without = play(150, { recordFrames: false, substitutions: false });
    expect(mean(without.map((r) => announced(r)[1]))).toBeLessThan(second - 1.5);
    // Gollü devre gölsüz devreden uzun sürer (gol başına 45 sn).
    const byGoals = (wanted: (goals: number) => boolean) =>
      matches
        .filter((r) =>
          wanted(
            r.events.filter((e) => e.type === "goal" && e.minute <= 45).length,
          ),
        )
        .map((r) => announced(r)[0]);
    expect(mean(byGoals((g) => g >= 2))).toBeGreaterThan(mean(byGoals((g) => g === 0)) + 0.5);
  });

  it("kondisyon örnekleri geçen dakikayladır: 90 + iki devrenin eklenen süresi", () => {
    for (const r of matches.slice(0, 40)) {
      const [first, second] = announced(r);
      expect(r.condition).toHaveLength(90 + first + second + 1);
      expect(r.condition.at(-1)!.minute).toBe(90 + first + second);
    }
  });

  it("aynı seed aynı eklenen süreyi verir", () => {
    const again = simulateMatch(A, B, "stoppage:3", ON);
    expect(again.events).toEqual(matches[3]!.events);
  });
});

describe("saat ve duraklama (birim)", () => {
  const context = () =>
    createContext({ ...DEFAULT_ENGINE_CONFIG }, "stoppage-unit", {
      home: buildTeam(A, "home"),
      away: buildTeam(B, "away"),
    });

  it("duraklama bir sonraki ölü topta saatten düşer; o sürede kondisyon düşmez", () => {
    const c = context();
    const before = [...c.teams.home.condition];
    owe(c, 40);
    owe(c, 20);
    expect(c.t).toBe(0);
    settle(c);
    expect(c.t).toBe(60);
    expect(c.owed).toBe(0);
    expect(c.paused).toBe(60);
    // Topa sahip olma süresine yazılmaz.
    expect(c.possessionTime.home + c.possessionTime.away).toBe(0);
    tickMinutes(c, refreshTeam);
    expect(c.minute).toBe(1);
    expect(c.teams.home.condition).toEqual(before);
    // Oyun sürerken dakika başına kondisyon düşer.
    advance(c, 60);
    tickMinutes(c, refreshTeam);
    expect(c.minute).toBe(2);
    expect(c.teams.home.condition[5]!).toBeLessThan(before[5]!);
    // Yarım dakikalık duraklama: o dakikanın yarısı kadar yorulma.
    const mid = c.teams.home.condition[5]!;
    const drained = before[5]! - mid;
    owe(c, 30);
    settle(c);
    advance(c, 30);
    tickMinutes(c, refreshTeam);
    expect(mid - c.teams.home.condition[5]!).toBeCloseTo(drained / 2, 1);
  });

  it("olay dakikası: normal sürede 1–45, eklenen sürede 45+x; devre bitince eklenen toplam süre", () => {
    const first = { start: 0, clock: 0, regulationEnd: 2700, end: 2820 };
    expect(eventMinute(first, 0)).toEqual({ minute: 1 });
    expect(eventMinute(first, 59.9)).toEqual({ minute: 1 });
    expect(eventMinute(first, 60)).toEqual({ minute: 2 });
    expect(eventMinute(first, 2699.9)).toEqual({ minute: 45 });
    expect(eventMinute(first, 2700)).toEqual({ minute: 45 });
    expect(eventMinute(first, 2700.1)).toEqual({ minute: 45, added: 1 });
    expect(eventMinute(first, 2760)).toEqual({ minute: 45, added: 2 });
    expect(eventMinute(first, 2819.9)).toEqual({ minute: 45, added: 2 });
    expect(eventMinute(first, 2820)).toEqual({ minute: 45, added: 2 });
    // İkinci yarı ilk yarının bittiği anda, 45:00'te başlar.
    const second = { start: 2820, clock: 2700, regulationEnd: 5400, end: 5760 };
    expect(eventMinute(second, 2820)).toEqual({ minute: 46 });
    expect(eventMinute(second, 2820 + 2700)).toEqual({ minute: 90 });
    expect(eventMinute(second, 5700.5)).toEqual({ minute: 90, added: 4 });
    expect(eventMinute(second, 5760)).toEqual({ minute: 90, added: 4 });
    // Kupa uzatması: eklenen süre yok, 120'de biter.
    const extra = { start: 5760, clock: 5400, regulationEnd: 7200, end: 7560 };
    expect(eventMinute(extra, 5760)).toEqual({ minute: 91 });
    expect(eventMinute(extra, 7560)).toEqual({ minute: 120 });
  });

  it("senaryo saati ilk yarının eklenen süresinde 45'e geçmez; devre düdüğüyle 45:00 olur", () => {
    const c = context();
    c.limit = 2820;
    c.t = 2600;
    expect(scenarioSeconds(c)).toBe(2600);
    c.t = 2750;
    expect(clockSeconds(c)).toBe(2750);
    expect(scenarioSeconds(c)).toBe(2699);
    c.periods[0]!.end = 2820;
    expect(scenarioSeconds(c)).toBe(2699);
    c.t = 2820;
    expect(scenarioSeconds(c)).toBe(2700);
    // İkinci yarıda maç saati: ilk yarının eklenen süresi sayılmaz.
    c.periods.push({ start: 2820, clock: 2700, regulationEnd: 5400, end: Infinity });
    c.t = 2880;
    expect(clockSeconds(c)).toBe(2760);
    expect(scenarioSeconds(c)).toBe(2760);
  });
});
