import { describe, expect, it } from "vitest";
import { FORMATION_LAYOUTS } from "./formation";
import {
  HALF_TIME_MINUTE,
  LiveTacticChangeSchema,
  LiveTacticStatusSchema,
  liveConditionAt,
  liveFirstHalfEnd,
  liveOrderMinute,
  liveOrderTime,
  liveTacticLeadSeconds,
  liveTacticProblem,
  liveTacticStatus,
  liveTeamAt,
  type LiveTacticOrder,
} from "./live-tactic";
import type { ConditionSample, MatchEvent } from "./match";
import { DEFAULT_INSTRUCTIONS, type Tactic } from "./tactic";

const tactic: Tactic = {
  formation: "4-4-2",
  lineup: FORMATION_LAYOUTS["4-4-2"].map((s, slot) => ({
    slot,
    playerId: `p${slot}`,
    role: s.role,
  })),
  bench: ["b0", "b1", "b2"],
  instructions: DEFAULT_INSTRUCTIONS,
};

const event = (
  t: number,
  type: MatchEvent["type"],
  playerId: string,
  target: string | null = null,
) =>
  ({
    seq: 0,
    t,
    minute: Math.floor(t / 60) + 1,
    type,
    side: "home",
    playerId,
    targetPlayerId: target,
    zone: null,
    xg: null,
    snapshot: { t, ball: [0, 0], home: [], away: [] },
  }) as unknown as MatchEvent;

const base = {
  fixtureId: "00000000-0000-4000-8000-000000000001",
  side: "home" as const,
  tactic,
  live: true,
  endMatchSeconds: 5400,
  windows: 3,
  leadSeconds: 90,
};

describe("canlı taktik", () => {
  it("devreye girme dakikası: en az `lead` saniye sonraki dakika başı", () => {
    expect(liveOrderMinute(600, 90)).toBe(12);
    expect(liveOrderMinute(630, 90)).toBe(12);
    expect(liveOrderMinute(631, 90)).toBe(13);
  });

  it("uzatma dakikaları: ilk yarının eklenen süresine düşen emir devre arasındadır; ikinci yarıda dakika ekrandaki saattir", () => {
    // İlk yarıya 3 dakika eklendi: ilk yarı 48:00'de (2880 sn) biter.
    const half = 2700 + 3 * 60;
    expect(liveOrderMinute(2500, 90, half)).toBe(44);
    // 44:01–45:00 ve eklenen sürenin tamamı: devre arası.
    expect(liveOrderMinute(2551, 90, half)).toBe(HALF_TIME_MINUTE);
    expect(liveOrderMinute(2700, 90, half)).toBe(HALF_TIME_MINUTE);
    expect(liveOrderMinute(half - 90, 90, half)).toBe(HALF_TIME_MINUTE);
    // İkinci yarı: geçen süreden ilk yarının eklenen süresi düşülür (46 = 46:00).
    expect(liveOrderMinute(half - 89, 90, half)).toBe(46);
    expect(liveOrderMinute(half + 600, 90, half)).toBe(57);
    // Devreye girdiği an (geçen süre): ilk yarıda dakika × 60, devre arası emri ilk yarı bitince,
    // ikinci yarıda eklenen süre kadar ileride; her zaman en az `lead` sonra.
    expect(liveOrderTime({ minute: 44 }, half)).toBe(2640);
    expect(liveOrderTime({ minute: 45 }, half)).toBe(half);
    expect(liveOrderTime({ minute: 46 }, half)).toBe(half + 60);
    expect(liveOrderTime({ minute: 91 }, half)).toBe(half + 2700 + 60);
    for (const now of [100, 2500, 2600, 2750, 2800, 2880, 3000, 5000]) {
      const minute = liveOrderMinute(now, 90, half);
      expect(liveOrderTime({ minute }, half)).toBeGreaterThanOrEqual(now + 90);
    }
    // Eklenen süre yoksa (eski maç) eskisiyle aynı.
    expect(liveOrderMinute(2700, 90)).toBe(47);
    expect(liveOrderTime({ minute: 47 })).toBe(47 * 60);
  });

  it("boş değişiklik geçersiz", () => {
    expect(LiveTacticChangeSchema.safeParse({}).success).toBe(false);
    expect(LiveTacticChangeSchema.safeParse({ instructions: DEFAULT_INSTRUCTIONS }).success).toBe(
      true,
    );
  });

  it("sahadakiler olaylardan ve emirlerden; atılan çıkar, giren yedekten düşer", () => {
    const order: LiveTacticOrder = {
      side: "home",
      minute: 30,
      change: { instructions: { ...DEFAULT_INSTRUCTIONS, mentality: 5 } },
    };
    const events = [event(600, "substitution", "b0", "p9"), event(1200, "redCard", "p3")];
    const team = liveTeamAt(tactic, "home", [order], events, 2000);
    expect(team.lineup.map((s) => s.playerId)).not.toContain("p9");
    expect(team.lineup.find((s) => s.slot === 9)!.playerId).toBe("b0");
    expect(team.lineup).toHaveLength(10);
    expect(team.sentOff).toEqual(["p3"]);
    expect(team.bench).toEqual(["b1", "b2"]);
    expect(team.subsUsed).toBe(1);
    expect(team.instructions.mentality).toBe(5);
    expect(liveTeamAt(tactic, "home", [order], events, 1799).instructions.mentality).toBe(3);
  });

  it("değişiklik denetimi", () => {
    const team = liveTeamAt(tactic, "home", [], [], 0);
    const sub = { outPlayerId: "p9", inPlayerId: "b0" };
    expect(liveTacticProblem(team, { substitutions: [sub] })).toBeNull();
    expect(liveTacticProblem(team, { substitutions: [{ ...sub, outPlayerId: "b1" }] })).toMatch(
      /sahada değil/,
    );
    expect(liveTacticProblem(team, { substitutions: [{ ...sub, inPlayerId: "p1" }] })).toMatch(
      /yedeklerde/,
    );
    // Diziliş değişiklikten sonraki 11'i içermeli; kaleci kalede kalır.
    const lineup = tactic.lineup.map((s) => (s.playerId === "p9" ? { ...s, playerId: "b0" } : s));
    expect(
      liveTacticProblem(team, { substitutions: [sub], shape: { formation: "4-4-2", lineup } }),
    ).toBeNull();
    expect(liveTacticProblem(team, { shape: { formation: "4-4-2", lineup } })).toMatch(/hepsi/);
    const swapped = tactic.lineup.map((s) =>
      s.slot === 0 ? { ...s, playerId: "p1" } : s.slot === 1 ? { ...s, playerId: "p0" } : s,
    );
    expect(liveTacticProblem(team, { shape: { formation: "4-4-2", lineup: swapped } })).toMatch(
      /Kaleci|Rol/,
    );
    expect(
      liveTacticProblem(team, {
        playerInstructions: [
          { playerId: "p5", freeRole: true },
          { playerId: "p6", freeRole: true },
        ],
      }),
    ).toMatch(/Serbest/);
    expect(
      liveTacticProblem(team, { playerInstructions: [{ playerId: "p0", focus: "passMore" }] }),
    ).toMatch(/kaleci/);
  });

  it("durum: bekleyen emir, pencereler, devre arası ve geç kalma", () => {
    const order = (minute: number): LiveTacticOrder => ({
      side: "home",
      minute,
      change: { instructions: DEFAULT_INSTRUCTIONS },
    });
    const open = liveTacticStatus({ ...base, orders: [], events: [], now: 600 });
    expect(open).toMatchObject({ open: true, nextMinute: 12, windows: { used: 0, total: 3 } });
    expect(liveTacticStatus({ ...base, orders: [order(12)], events: [], now: 650 })).toMatchObject({
      open: false,
      closedReason: "pending",
    });
    const used = [order(10), order(20), order(30)];
    expect(liveTacticStatus({ ...base, orders: used, events: [], now: 2000 })).toMatchObject({
      closedReason: "noWindows",
      windows: { used: 3 },
    });
    // Devre arası pencere saymaz: haklar bitse de devre arasına düşen değişiklik yapılabilir.
    const half = liveTacticStatus({ ...base, orders: used, events: [], now: 2600 });
    expect(half).toMatchObject({ open: true, nextMinute: 45 });
    expect(
      liveTacticStatus({ ...base, orders: [...used, order(45)], events: [], now: 2800 }),
    ).toMatchObject({ halfTimeUsed: true, closedReason: "noWindows" });
    expect(liveTacticStatus({ ...base, orders: [], events: [], now: 5340 }).closedReason).toBe(
      "tooLate",
    );
    expect(
      liveTacticStatus({ ...base, live: false, orders: [], events: [], now: 0 }).closedReason,
    ).toBe("notLive");
  });

  it("durum: pencere 0 ise sınırsız, yalnızca bekleyen değişiklik yenisini engeller", () => {
    const order = (minute: number): LiveTacticOrder => ({
      side: "home",
      minute,
      change: { instructions: DEFAULT_INSTRUCTIONS },
    });
    const unlimited = { ...base, windows: 0 };
    const many = [5, 10, 20, 30, 40, 45, 50, 60].map(order);
    expect(liveTacticStatus({ ...unlimited, orders: [], events: [], now: 600 })).toMatchObject({
      open: true,
      closedReason: null,
      windows: { used: 0, total: null },
    });
    expect(liveTacticStatus({ ...unlimited, orders: many, events: [], now: 3700 })).toMatchObject({
      open: true,
      closedReason: null,
      windows: { used: 7, total: null },
    });
    expect(
      liveTacticStatus({ ...unlimited, orders: [...many, order(63)], events: [], now: 3700 }),
    ).toMatchObject({ open: false, closedReason: "pending" });
    // Devre arası değişikliği beklerken (ikinci yarı başlayana kadar) yenisi yapılamaz.
    expect(
      liveTacticStatus({ ...unlimited, orders: [order(45)], events: [], now: 2650 }),
    ).toMatchObject({ open: false, closedReason: "pending", halfTimeUsed: true });
    expect(liveTacticStatus({ ...unlimited, orders: [], events: [], now: 5340 })).toMatchObject({
      closedReason: "tooLate",
    });
  });

  it("durum, ilk yarının bittiği anı olaylardan bulur (uzatma dakikaları)", () => {
    const order = (minute: number): LiveTacticOrder => ({
      side: "home",
      minute,
      change: { instructions: { ...DEFAULT_INSTRUCTIONS, mentality: 5 } },
    });
    // İlk yarıya 2 dakika eklendi; maç 90+4'te (5760. saniye) bitiyor.
    const events = [
      { ...event(2701, "addedTime", "p1"), side: null, playerId: null, added: 2 },
      { ...event(2820, "halfTime", "p1"), side: null, playerId: null, added: 2 },
    ] as MatchEvent[];
    expect(liveFirstHalfEnd(events)).toBe(2820);
    const at = (now: number, orders: LiveTacticOrder[] = []) =>
      liveTacticStatus({ ...base, endMatchSeconds: 5760, orders, events, now });
    // Eklenen sürede gönderilen değişiklik devre arasına kalır ve o ana kadar bekler.
    expect(at(2720)).toMatchObject({ open: true, nextMinute: 45 });
    expect(at(2800, [order(45)])).toMatchObject({ closedReason: "pending", halfTimeUsed: true });
    expect(at(2800, [order(45)]).instructions.mentality).toBe(3);
    expect(at(2820, [order(45)])).toMatchObject({ pending: null });
    expect(at(2820, [order(45)]).instructions.mentality).toBe(5);
    // İkinci yarının başı (geçen süre 2820) saatte 45:00'tir: 90 sn sonrası 47. dakika.
    expect(at(2820).nextMinute).toBe(47);
    // 60. dakikanın emri geçen sürede 62:00'de devreye girer.
    expect(at(3719, [order(60)]).pending).not.toBeNull();
    expect(at(3720, [order(60)]).pending).toBeNull();
    // İkinci yarının eklenen süresinde de değişiklik yapılabilir; maç bitimine yetişmeyen kapanır.
    expect(at(5500)).toMatchObject({ open: true, nextMinute: 92 });
    expect(at(5620).closedReason).toBe("tooLate");
  });
});

describe("hızlı yayında devreye girme süresi", () => {
  it("1x–5x'te ayar aynen; hızlandıkça önden gönderilen kısım + işlem payı kadar uzar", () => {
    for (const speed of [1, 2, 3, 5] as const)
      expect(liveTacticLeadSeconds(90, 30, speed)).toBe(90);
    expect(liveTacticLeadSeconds(60, 30, 1)).toBe(60);
    expect(liveTacticLeadSeconds(90, 90, 15)).toBe(210);
    expect(liveTacticLeadSeconds(90, 180, 30)).toBe(390);
    expect(liveTacticLeadSeconds(90, 360, 60)).toBe(750);
    // 60x'ten 1x'e dönüldü: önceden gönderilen 300 saniyelik kısım bitene kadar süre uzun kalır.
    expect(liveTacticLeadSeconds(90, 300, 1)).toBe(360);
    // Maç sonuna yakın önden gönderilecek kısım kısalır; süre ayarın altına düşmez.
    expect(liveTacticLeadSeconds(90, 10, 1)).toBe(90);
  });
});

describe("canlı kondisyon (değişiklik paneli)", () => {
  const starters = tactic.lineup.map((s) => ({ playerId: s.playerId, slot: s.slot }));
  const players = [
    ...starters.map((s) => ({ id: s.playerId, condition: 90 })),
    { id: "b0", condition: 72.4 },
    { id: "b1" },
    { id: "b2", condition: 64 },
  ];
  const sample = (minute: number, home: number): ConditionSample => ({
    minute,
    home: Array.from({ length: 11 }, (_, i) => home - i),
    away: Array.from({ length: 11 }, () => 50),
  });
  const samples = [sample(0, 90), sample(30, 80), sample(60, 70), sample(80, 60)];
  const at = (now: number, events: MatchEvent[] = []) =>
    liveConditionAt({ side: "home", starters, players, events, samples, now });

  it("sahadakiler gösterilen dakikanın örneğinden, yedekler giriş kondisyonuyla", () => {
    const c = at(45 * 60 + 20);
    expect(c.p0).toBe(80);
    expect(c.p10).toBe(70);
    expect(c.b0).toBe(72);
    expect(c.b1).toBe(100);
    expect(c.b2).toBe(64);
    // Gelecek dakikanın örneği kullanılmaz.
    expect(at(59 * 60 + 59).p0).toBe(80);
    expect(at(60 * 60).p0).toBe(70);
  });

  it("oyuna giren yedek çıkanın sırasına geçer; çıkan listeden düşer", () => {
    const events = [event(50 * 60 + 10, "substitution", "b0", "p3")];
    // Örnek (60. dakika) girişten sonra: o sıranın değeri artık yedeğin.
    const c = at(61 * 60, events);
    expect(c.b0).toBe(67);
    expect(c.p3).toBeUndefined();
    // Son örnekten sonra girdiyse giriş kondisyonu görünür.
    const early = at(55 * 60, events);
    expect(early.b0).toBe(72);
    // Değişiklik henüz yayında gösterilmediyse sahadaki hâlâ çıkacak oyuncudur.
    expect(at(49 * 60, events).p3).toBe(77);
    // Rakibin değişikliği bu takımı etkilemez.
    const away = { ...event(50 * 60, "substitution", "b1", "p4"), side: "away" } as MatchEvent;
    expect(at(61 * 60, [away]).p4).toBe(66);
  });

  it("örnek yoksa herkes giriş kondisyonuyla; değerler şemaya uyar", () => {
    const c = liveConditionAt({ side: "home", starters, players, events: [], samples: [], now: 0 });
    expect(c.p0).toBe(90);
    expect(
      LiveTacticStatusSchema.parse({
        ...liveTacticStatus({ ...base, orders: [], events: [], now: 600 }),
        condition: at(600),
      }).condition?.b0,
    ).toBe(72);
  });

  it("durum şeması maç puanını kabul eder (1–10); isteğe bağlıdır", () => {
    const status = liveTacticStatus({ ...base, orders: [], events: [], now: 600 });
    expect(LiveTacticStatusSchema.parse(status).rating).toBeUndefined();
    expect(LiveTacticStatusSchema.parse({ ...status, rating: { p0: 6.8, p3: 10 } }).rating).toEqual(
      { p0: 6.8, p3: 10 },
    );
    expect(LiveTacticStatusSchema.safeParse({ ...status, rating: { p0: 0.5 } }).success).toBe(
      false,
    );
    expect(LiveTacticStatusSchema.safeParse({ ...status, rating: { p0: 10.1 } }).success).toBe(
      false,
    );
  });
});
