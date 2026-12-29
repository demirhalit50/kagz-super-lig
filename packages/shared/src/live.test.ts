import { describe, expect, it } from "vitest";
import {
  GOAL_PAUSE_MS,
  LIVE_SPEEDS,
  LiveMessageSchema,
  LiveSpeedSchema,
  liveEndMs,
  liveLookaheadSeconds,
  liveMatchTime,
  liveRevealedSeconds,
  liveSpeedAt,
  liveStreamPath,
  SHOOTOUT_HIT,
  SHOOTOUT_INTRO_MS,
  shootoutDurationMs,
  shootoutKickMs,
  shootoutRevealed,
  shootoutScore,
  shootoutView,
  shootoutWinner,
  type LiveClock,
} from "./live";
import type { ShootoutKick } from "./match";

const clock = (speedChanges: LiveClock["speedChanges"] = [], end = 5400) => ({
  speedChanges,
  endMatchSeconds: end,
});
const at = (c: ReturnType<typeof clock>, realMs: number, goals: number[] = []) =>
  liveMatchTime(c, realMs, goals);

describe("ortak canlı saat", () => {
  it("1x 0,9 hızda oynar: 90 dakika yaklaşık 33 gerçek dakika sürer; 2x değişmez", () => {
    expect(at(clock(), 0).matchSeconds).toBe(0);
    expect(at(clock(), 15 * 60_000).matchSeconds).toBeCloseTo(2430);
    expect(at(clock(), 30 * 60_000).finished).toBe(false);
    expect(at(clock([{ realMs: 0, speed: 2 }]), 60_000).matchSeconds).toBeCloseTo(360);
    const end = at(clock(), 33.34 * 60_000);
    expect(end).toMatchObject({ matchSeconds: 5400, finished: true });
    expect(at(clock(), 60 * 60_000).matchSeconds).toBe(5400);
  });

  it("2x'e geçince hızlanır, 1x'e dönünce yavaşlar", () => {
    // 1. dakikada (gerçek) 2x, 3. dakikada 1x.
    const c = clock([
      { realMs: 60_000, speed: 2 },
      { realMs: 180_000, speed: 1 },
    ]);
    expect(at(c, 60_000).matchSeconds).toBeCloseTo(162);
    expect(at(c, 120_000).matchSeconds).toBeCloseTo(162 + 360);
    expect(at(c, 180_000).matchSeconds).toBeCloseTo(162 + 720);
    expect(at(c, 240_000).matchSeconds).toBeCloseTo(882 + 162);
  });

  it("her golde GOAL_PAUSE_MS durur, sonra kaldığı yerden devam eder", () => {
    const goals = [270]; // 270. maç saniyesi = 100. gerçek saniye (1x)
    expect(at(clock(), 100_001, goals)).toMatchObject({ matchSeconds: 270, goalPause: true });
    expect(at(clock(), 100_000 + GOAL_PAUSE_MS - 1, goals)).toMatchObject({
      matchSeconds: 270,
      goalPause: true,
    });
    const after = at(clock(), 100_000 + GOAL_PAUSE_MS + 1000, goals);
    expect(after.goalPause).toBe(false);
    expect(after.matchSeconds).toBeCloseTo(272.7);
  });

  it("aynı anda iki gol: iki duraklama arka arkaya", () => {
    const goals = [270, 270];
    expect(at(clock(), 100_000 + GOAL_PAUSE_MS + 10, goals).goalPause).toBe(true);
    expect(at(clock(), 100_000 + 2 * GOAL_PAUSE_MS + 1000, goals).matchSeconds).toBeCloseTo(272.7);
  });

  it("duraklama sırasında hız değişirse duraklama bitince yeni hız geçerli", () => {
    const c = clock([{ realMs: 101_000, speed: 2 }]);
    const r = at(c, 100_000 + GOAL_PAUSE_MS + 1000, [270]);
    expect(r.matchSeconds).toBeCloseTo(276);
  });

  it("istemci ve sunucu aynı girdiyle aynı sonucu verir (deterministik)", () => {
    const c = clock([{ realMs: 30_000, speed: 2 }], 5520);
    const goals = [120, 2000, 5500];
    for (const ms of [0, 45_000, 700_000, 1_000_000, 2_000_000]) {
      expect(at(c, ms, goals)).toEqual(at(c, ms, [...goals]));
    }
    expect(at(c, 2_000_000, goals).finished).toBe(true);
  });
});

describe("hızlı yayın", () => {
  it("hız listesi 1x–60x; 60x'te maç 30 gerçek saniye sürer", () => {
    expect(LIVE_SPEEDS).toEqual([1, 2, 3, 5, 15, 30, 60]);
    for (const speed of LIVE_SPEEDS) expect(LiveSpeedSchema.parse(speed)).toBe(speed);
    expect(LiveSpeedSchema.safeParse(4).success).toBe(false);
    const c = clock([{ realMs: 0, speed: 60 }]);
    expect(at(c, 15_000).matchSeconds).toBeCloseTo(2700);
    expect(at(c, 30_000)).toMatchObject({ matchSeconds: 5400, finished: true });
    expect(at(clock([{ realMs: 0, speed: 30 }]), 60_000).finished).toBe(true);
  });

  it("önden gönderilen süre en az 30 maç saniyesi, gerçek zamanda en az 2 saniye", () => {
    expect([1, 2, 3, 5].map((s) => liveLookaheadSeconds(s as 1))).toEqual([30, 30, 30, 30]);
    expect(liveLookaheadSeconds(15)).toBe(90);
    expect(liveLookaheadSeconds(30)).toBe(180);
    expect(liveLookaheadSeconds(60)).toBe(360);
  });

  it("o ana kadarki hız", () => {
    const changes = [
      { realMs: 0, speed: 5 as const },
      { realMs: 10_000, speed: 60 as const },
    ];
    expect(liveSpeedAt([], 5000)).toBe(1);
    expect(liveSpeedAt(changes, -1)).toBe(1);
    expect(liveSpeedAt(changes, 0)).toBe(5);
    expect(liveSpeedAt(changes, 9_999)).toBe(5);
    expect(liveSpeedAt(changes, 10_000)).toBe(60);
  });

  it("önden gönderilen an hızla ilerler, hız düşünce geri gelmez", () => {
    // 1x: saat + 30.
    expect(liveRevealedSeconds(clock(), 60_000, [])).toBeCloseTo(162 + 30);
    // Başlamadan önce başlangıçtaki hız geçerli.
    expect(liveRevealedSeconds(clock([{ realMs: 0, speed: 60 }]), -5000, [])).toBe(360);
    // 10. sn'de 60x (saat 27), 12. sn'de 1x'e dönüş (saat 27 + 360 = 387): 60x'te 387 + 360'a
    // kadar gönderilmişti; 1x'te saat oraya varana kadar bu an kalır.
    const c = clock([
      { realMs: 10_000, speed: 60 },
      { realMs: 12_000, speed: 1 },
    ]);
    expect(liveRevealedSeconds(c, 11_000, [])).toBeCloseTo(27 + 180 + 360);
    expect(liveRevealedSeconds(c, 12_000, [])).toBeCloseTo(387 + 360);
    expect(liveRevealedSeconds(c, 20_000, [])).toBeCloseTo(387 + 360);
    // 1x'te saat 387'den 717'yi geçince (yaklaşık 122 gerçek sn sonra) yine saat + 30.
    expect(liveRevealedSeconds(c, 12_000 + 140_000, [])).toBeCloseTo(387 + 378 + 30);
  });
});

describe("canlı mesajlar", () => {
  it("bilinmeyen mesaj türünü ve fazla alanı reddeder", () => {
    expect(LiveMessageSchema.safeParse({ type: "events", events: [] }).success).toBe(true);
    expect(LiveMessageSchema.safeParse({ type: "result", score: {} }).success).toBe(false);
    expect(LiveMessageSchema.safeParse({ type: "events", events: [], seed: "x" }).success).toBe(
      false,
    );
  });

  it("akış yolu fixture id'sini kodlar", () => {
    expect(liveStreamPath("fx 1")).toBe("/matches/fx%201/live");
  });
});

describe("penaltı atışlarının yayını", () => {
  const kicks = (text: string): ShootoutKick[] =>
    [...text].map((c, i) => ({
      side: i % 2 ? "away" : "home",
      playerId: `p${i}`,
      scored: c === "1",
    }));

  it("liveEndMs saatin bittiği andır: hız değişikliği ve gol duraklaması dahil", () => {
    const c = clock([
      { realMs: 0, speed: 2 },
      { realMs: 600_000, speed: 15 },
    ]);
    const goals = [100, 5000];
    const end = liveEndMs(c, goals);
    expect(end).toBeCloseTo(600_000 + ((5400 - 3588) / 45) * 1000 + GOAL_PAUSE_MS, 0);
    expect(at(c, end - 5, goals).finished).toBe(false);
    expect(at(c, end + 5, goals).finished).toBe(true);
  });

  it("atışlar sırayla açılır; sonuç top kaleye varınca görünür", () => {
    const all = kicks("1101");
    const kick = shootoutKickMs(2);
    expect(shootoutKickMs(15)).toBeLessThan(kick);
    expect(shootoutRevealed(0, 2, 4)).toBe(0);
    expect(shootoutRevealed(SHOOTOUT_INTRO_MS, 2, 4)).toBe(1);
    expect(shootoutRevealed(SHOOTOUT_INTRO_MS + kick, 2, 4)).toBe(2);
    expect(shootoutRevealed(1e9, 2, 4)).toBe(4);
    expect(shootoutView(all, 0, 2)).toEqual({ shown: [], current: null, progress: 0 });
    const before = shootoutView(all, SHOOTOUT_INTRO_MS + kick * (1 + SHOOTOUT_HIT - 0.1), 2);
    expect(before).toMatchObject({ shown: all.slice(0, 1), current: all[1] });
    const after = shootoutView(all, SHOOTOUT_INTRO_MS + kick * (1 + SHOOTOUT_HIT + 0.1), 2);
    expect(after.shown).toEqual(all.slice(0, 2));
    // Sıradaki atış henüz gelmediyse öncekiler ekranda kalır.
    expect(shootoutView(all, SHOOTOUT_INTRO_MS + kick * 4.5, 2)).toEqual({
      shown: all,
      current: null,
      progress: 0,
    });
    expect(shootoutDurationMs(0, 2)).toBe(0);
    expect(shootoutDurationMs(4, 2)).toBeGreaterThan(SHOOTOUT_INTRO_MS + 4 * kick);
  });

  it("skor ve kazanan: ilk 5 atışta yetişilemiyorsa, sonra tur tamamlanınca", () => {
    expect(shootoutScore(kicks("1101"))).toEqual({ home: 1, away: 2 });
    expect(shootoutWinner(kicks("101010"))).toBe("home");
    expect(shootoutWinner(kicks("10101"))).toBeNull();
    expect(shootoutWinner(kicks("1111111111"))).toBeNull();
    expect(shootoutWinner(kicks("11111111111"))).toBeNull();
    expect(shootoutWinner(kicks("111111111110"))).toBe("home");
    expect(shootoutWinner(kicks("111111111101"))).toBe("away");
  });
});
