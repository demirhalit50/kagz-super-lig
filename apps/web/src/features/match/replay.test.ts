import {
  CONDITION_WARNING_BELOW,
  matchPeriods,
  type MatchEvent,
  type MatchLineups,
  type PositionFrame,
} from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { formatMinute } from "@/lib/format";
import { describeEvent } from "./commentary";
import {
  playbackRate,
  SPEEDS,
  ballCarrier,
  computeLiveStats,
  computePressure,
  conditionAt,
  eventCountAt,
  goalTimes,
  interpolateFrame,
} from "./replay";
import { firstGoalCrossed } from "./useReplayClock";

const frame = (t: number, x: number): PositionFrame => ({
  t,
  ball: [x, 100],
  home: Array.from({ length: 22 }, () => x),
  away: Array.from({ length: 22 }, () => x * 2),
});

const snap = frame(0, 0);
const ev = (p: Partial<MatchEvent>): MatchEvent => ({
  seq: 0,
  t: 0,
  minute: 1,
  type: "pass",
  side: "home",
  playerId: null,
  targetPlayerId: null,
  zone: 4,
  xg: null,
  snapshot: snap,
  ...p,
});

describe("oynatma hızı", () => {
  it("1x'te 90 dakikalık maç yaklaşık 33 dakikada biter, hızlar 1x ve 2x", () => {
    expect((90 * 60) / playbackRate(1) / 60).toBeCloseTo(33.33, 1);
    expect([...SPEEDS]).toEqual([1, 2]);
  });
});

describe("interpolateFrame", () => {
  const frames = [frame(0, 0), frame(0.5, 100), frame(1, 200), frame(1.5, 300)];

  it("örnek noktalarından tam olarak geçer", () => {
    expect(interpolateFrame(frames, 0.5)!.ball[0]).toBe(100);
    expect(interpolateFrame(frames, 1)!.home[0]).toBe(200);
  });

  it("düz çizgide giden noktada aradaki değer komşuların arasında ve yumuşak", () => {
    const f = interpolateFrame(frames, 0.75)!;
    expect(f.ball[0]).toBeCloseTo(150);
    expect(f.away[0]).toBeCloseTo(300);
  });

  it("top yüksekliği doğrusal; yerde alan yok", () => {
    const air = [
      frame(0, 0),
      { ...frame(0.5, 100), ballHeight: 40 },
      { ...frame(1, 200), ballHeight: 20 },
      frame(1.5, 300),
    ];
    expect(interpolateFrame(air, 0.25)!.ballHeight).toBeCloseTo(20);
    expect(interpolateFrame(air, 0.75)!.ballHeight).toBeCloseTo(30);
    expect(interpolateFrame(air, 1.25)!.ballHeight).toBeCloseTo(10);
    expect(interpolateFrame(frames, 0.75)!.ballHeight).toBeUndefined();
  });

  it("sınırların dışında son/ilk örneğe sabitlenir", () => {
    expect(interpolateFrame(frames, 99)!.ball[0]).toBe(300);
    expect(interpolateFrame(frames, -5)!.ball[0]).toBe(0);
    expect(interpolateFrame([], 1)).toBeNull();
  });
});

describe("gol yardımcıları", () => {
  const events = [
    ev({ seq: 0, t: 0, type: "kickoff" }),
    ev({ seq: 1, t: 40, type: "goal", side: "away" }),
    ev({ seq: 2, t: 90, type: "goal", side: "home" }),
  ];

  it("eventCountAt t anına kadarki olayları sayar", () => {
    expect(eventCountAt(events, -1)).toBe(0);
    expect(eventCountAt(events, 40)).toBe(2);
    expect(eventCountAt(events, 1000)).toBe(3);
  });

  it("goalTimes golleri ve takımlarını verir", () => {
    expect(goalTimes(events)).toEqual([
      { t: 40, side: "away" },
      { t: 90, side: "home" },
    ]);
  });

  it("firstGoalCrossed yalnızca ilerlerken geçilen ilk golü bulur", () => {
    expect(firstGoalCrossed([40, 90], 30, 50)).toBe(40);
    expect(firstGoalCrossed([40, 90], 40, 80)).toBeNull(); // golün tam üstünden başlıyoruz
    expect(firstGoalCrossed([40, 90], 30, 100)).toBe(40);
  });
});

describe("ballCarrier", () => {
  const entry = (slot: number, id: string) => ({
    slot,
    playerId: id,
    shirtNumber: slot + 1,
    name: id,
    position: "MO",
  });
  const lineups: MatchLineups = {
    home: Array.from({ length: 11 }, (_, i) => entry(i, `h${i}`)),
    away: Array.from({ length: 11 }, (_, i) => entry(i, `a${i}`)),
  };
  const events = [
    ev({ seq: 0, type: "pass", side: "home", playerId: "h4", targetPlayerId: "h9" }),
    ev({ seq: 1, type: "foul", side: "away", playerId: "a3" }),
    ev({ seq: 2, type: "dribble", side: "away", playerId: "a7" }),
  ];

  it("pasta top alıcıdadır, faul gibi olaylar atlanır", () => {
    expect(ballCarrier(events, 2, lineups)).toEqual({ side: "home", slot: 9 });
    expect(ballCarrier(events, 3, lineups)).toEqual({ side: "away", slot: 7 });
    expect(ballCarrier(events, 0, lineups)).toBeNull();
    expect(ballCarrier(events, 3, null)).toBeNull();
  });
});

describe("computeLiveStats", () => {
  const events = [
    ev({ seq: 0, t: 0, type: "kickoff", side: "home" }),
    ev({ seq: 1, t: 30, type: "interception", side: "away" }),
    ev({ seq: 2, t: 40, type: "shot", side: "away", xg: 0.3 }),
    ev({ seq: 3, t: 41, type: "goal", side: "away", xg: 0.3 }),
    ev({ seq: 4, t: 80, type: "shot", side: "home", xg: 0.1 }),
    ev({ seq: 5, t: 90, type: "offside", side: "home" }),
  ];

  it("t anına kadarki skoru ve xG'yi hesaplar", () => {
    const s = computeLiveStats(events, 50);
    expect(s.score).toEqual({ home: 0, away: 1 });
    expect(s.xg).toEqual({ home: 0, away: 0.3 });
    expect(s.shots).toEqual({ home: 0, away: 1 });
  });

  it("kornerleri yalnızca izlenen ana kadar sayar", () => {
    const kicks = [
      ev({ seq: 0, t: 30, type: "corner", side: "away" }),
      ev({ seq: 1, t: 40, type: "corner", side: "home" }),
    ];
    expect(computeLiveStats(kicks, 30).corners).toEqual({ home: 0, away: 1 });
    expect(computeLiveStats(kicks, 40).corners).toEqual({ home: 1, away: 1 });
  });
  it("ofsaytı ofsayta düşen takıma t anından sonra sayar", () => {
    expect(computeLiveStats(events, 85).offsides).toEqual({ home: 0, away: 0 });
    expect(computeLiveStats(events, 95).offsides).toEqual({ home: 1, away: 0 });
  });

  it("topa sahip olma toplamı 100", () => {
    const s = computeLiveStats(events, 60);
    expect(s.possession.home + s.possession.away).toBe(100);
    expect(s.possession.home).toBe(50); // 30 sn ev, 30 sn deplasman
  });
});

describe("describeEvent", () => {
  const name = (id: string | null) => (id === "p9" ? "Ali Kaya" : "?");
  const team = (s: MatchEvent["side"]) => (s === "home" ? "Ev" : "Dep");

  it("golü anlatır, rutin pası atlar", () => {
    expect(describeEvent(ev({ type: "goal", playerId: "p9" }), name, team)).toContain("Ali Kaya");
    expect(describeEvent(ev({ type: "pass" }), name, team)).toBeNull();
  });

  it("ilk santrayı ve devre arasından sonraki santrayı anlatır; golden sonrakini atlar", () => {
    const kick = (t: number, prev?: MatchEvent) =>
      describeEvent(ev({ type: "kickoff", t, side: "away" }), name, team, prev);
    expect(kick(0)).toContain("Maç başladı");
    expect(kick(2880, ev({ type: "halfTime", t: 2880 }))).toBe(
      "İkinci yarı başladı! Dep santrayı yaptı.",
    );
    expect(kick(1200, ev({ type: "goal", t: 1150 }))).toBeNull();
  });

  it("nadir olayları anlatır; kendi kalesine golde golü atanı değil, olayı anlatır", () => {
    const say = (type: MatchEvent["type"], prev?: MatchEvent) =>
      describeEvent(ev({ type, playerId: "p9", side: "home" }), name, team, prev);
    expect(say("yellowCard")).toBe("Ali Kaya sarı kart gördü.");
    expect(say("redCard")).toContain("Ev eksik kaldı");
    expect(say("injury")).toContain("Ali Kaya sakatlandı");
    expect(say("penalty")).toContain("topun başında Ali Kaya");
    expect(say("ownGoal")).toContain("Ali Kaya topu kendi ağlarına");
    expect(say("keeperError")).toContain("Kaleci Ali Kaya");
    const own = say("goal", ev({ type: "ownGoal", playerId: "p9", side: "away" }));
    expect(own).toContain("Kendi kalesine gol");
    expect(own).not.toContain("Ali Kaya");
  });

  it("direkten dönen şutu ayrı anlatır (yan direk / üst direk)", () => {
    const miss = (woodwork?: MatchEvent["woodwork"]) =>
      describeEvent(
        ev({ type: "miss", playerId: "p9", ...(woodwork ? { woodwork } : {}) }),
        name,
        team,
      );
    expect(miss()).toBe("Ali Kaya hedefi bulamadı, top auta gitti.");
    expect(miss("post")).toBe("DİREK! Ali Kaya vurdu, top direkten dönüp auta çıktı.");
    expect(miss("bar")).toBe("ÜST DİREK! Ali Kaya vurdu, top üst direkten dönüp auta çıktı.");
  });

  it("ofsaytı ofsayta düşen oyuncuyla anlatır", () => {
    expect(describeEvent(ev({ type: "offside", playerId: "p9", side: "home" }), name, team)).toBe(
      "Ofsayt! Bayrak kalktı, Ali Kaya ofsaytta yakalandı.",
    );
  });

  it("eklenen süreyi duyurur", () => {
    const notice = (minute: number, added: number) =>
      describeEvent(ev({ type: "addedTime", side: null, minute, added }), name, team);
    expect(notice(45, 2)).toBe("İlk yarının sonuna 2 dakika eklendi.");
    expect(notice(90, 5)).toBe("Maçın sonuna 5 dakika eklendi.");
  });
});

describe("maç saati (eklenen süre)", () => {
  // İlk yarıya 2, ikinci yarıya 4 dakika eklenmiş maç: olayların `t`'si geçen süredir.
  const periods = matchPeriods([
    { type: "addedTime", t: 2702, added: 2 },
    { type: "halfTime", t: 2820, added: 2 },
    { type: "addedTime", t: 5525, added: 4 },
  ]);

  it("normal sürede dakika, eklenen sürede 45+x / 90+x; ikinci yarı 46'dan başlar", () => {
    expect(formatMinute(0, periods)).toBe("1'");
    expect(formatMinute(36 * 60 + 5, periods)).toBe("37'");
    expect(formatMinute(2700 + 30, periods)).toBe("45+1'");
    expect(formatMinute(2820, periods)).toBe("45+2'");
    expect(formatMinute(2820 + 10, periods)).toBe("46'");
    expect(formatMinute(2820 + 2700 + 150, periods)).toBe("90+3'");
  });

  it("devre sınırı bilinmiyorsa (olay yok) düz dakika yazar", () => {
    expect(formatMinute(36 * 60 + 5)).toBe("37'");
    expect(formatMinute(2700 + 30, matchPeriods([]))).toBe("45+1'");
  });
});

describe("computePressure", () => {
  const at = (x: number) => ({ ...snap, ball: [x, 300] as [number, number] });
  const events = [
    ev({ seq: 0, t: 10, type: "pass", side: "home", snapshot: at(800) }), // rakip yarı: 1
    ev({ seq: 1, t: 20, type: "pass", side: "home", snapshot: at(200) }), // kendi yarısı: 0
    ev({ seq: 2, t: 30, type: "shot", side: "home", snapshot: at(950) }), // şut: 3
    ev({ seq: 3, t: 31, type: "goal", side: "home", snapshot: at(1040) }),
    ev({ seq: 4, t: 320, type: "dribble", side: "away", snapshot: at(300) }), // rakip yarı: 1
    ev({ seq: 5, t: 330, type: "foul", side: "away", snapshot: at(300) }), // sayılmaz
  ];

  it("5 dakikalık dilimlerde rakip yarı sahadaki hücum hareketlerini sayar (şut 3)", () => {
    const s = computePressure(events);
    expect(s).toHaveLength(2);
    expect(s[0]).toMatchObject({ startMinute: 0, home: 4, away: 0, goals: { home: 1, away: 0 } });
    expect(s[1]).toMatchObject({ startMinute: 5, home: 0, away: 1 });
  });

  it("yalnızca t anına kadarki olayları sayar, oynanan dilimi boş da olsa gösterir", () => {
    expect(computePressure(events, 25)).toHaveLength(1);
    expect(computePressure(events, 25)[0]!.home).toBe(1);
    expect(computePressure(events, 700)).toHaveLength(3);
  });
});

describe("conditionAt", () => {
  const sample = (minute: number, v: number) => ({
    minute,
    home: Array.from({ length: 11 }, () => v),
    away: Array.from({ length: 11 }, () => v),
  });
  const samples = [sample(0, 100), sample(1, 99), sample(60, 59)];

  it("t anının dakikasındaki ya da ondan önceki son örneği verir", () => {
    expect(conditionAt(samples, 30)!.minute).toBe(0);
    expect(conditionAt(samples, 61)!.minute).toBe(1);
    expect(conditionAt(samples, 3700)!.home[0]).toBe(59);
    expect(conditionAt(undefined, 10)).toBeNull();
  });

  it("%85 altı uyarı eşiği (kadro, taktik ve maç ekranı aynı)", () => {
    expect(CONDITION_WARNING_BELOW).toBe(85);
    expect(conditionAt(samples, 3700)!.home[0]! < CONDITION_WARNING_BELOW).toBe(true);
  });
});
