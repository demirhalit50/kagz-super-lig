import {
  DEFAULT_INSTRUCTIONS,
  adviceReadMinute,
  type ConditionSample,
  type LiveAdviceRules,
  type MatchEvent,
  type MatchLineups,
} from "@kagz/shared";
import { describe, expect, it } from "vitest";
import {
  halfTimeAdvice,
  onPitchBySlot,
  opponentTraits,
  playerAdvices,
  readOpponent,
  readingAdvice,
} from "./live-advisor";
import { adviceFor, scoreAt, type Advisor } from "./LiveAdvice";

const good: Advisor = { role: "Analist", name: "Yılmaz", rating: 16 };
const weak: Advisor = { role: "Antrenör", name: "Kaya", rating: 5 };

describe("canlı öneri", () => {
  it("skor yalnızca o ana kadarki goller", () => {
    const ev = [
      { type: "goal", t: 100, side: "home" },
      { type: "ownGoal", t: 200, side: "away" },
      { type: "goal", t: 200, side: "home" },
      { type: "goal", t: 900, side: "away" },
    ] as unknown as MatchEvent[];
    expect(scoreAt(ev, 500)).toEqual({ home: 2, away: 0 });
  });

  it("berabere öneri yok", () => {
    expect(adviceFor(0, 50, DEFAULT_INSTRUCTIONS, good)).toBeNull();
  });

  it("önde, geç dakika: daha temkinli", () => {
    const a = adviceFor(1, 80, DEFAULT_INSTRUCTIONS, good)!;
    expect(a.kind).toBe("lead");
    expect(a.change).toEqual({ mentality: 2, defensiveLine: 2, tempo: 2 });
  });

  it("geride, geç dakika, iyi danışman: hücum ve uzun top", () => {
    const a = adviceFor(-1, 80, DEFAULT_INSTRUCTIONS, good)!;
    expect(a.change).toEqual({ mentality: 4, pressing: 4, tempo: 4, passingStyle: 4 });
  });

  it("zayıf danışman yalnızca genel söz verir", () => {
    const a = adviceFor(-1, 80, DEFAULT_INSTRUCTIONS, weak)!;
    expect(a.change).toEqual({});
    expect(a.text).toContain("Antrenör Kaya");
  });

  it("sınırdaki talimat değişmez", () => {
    const a = adviceFor(-2, 30, { ...DEFAULT_INSTRUCTIONS, mentality: 5 }, good)!;
    expect(a.change).toEqual({});
  });
});

// --- Maç içi danışman (GAME_DESIGN › Analist › Maç içi danışman) ---

const RULES: LiveAdviceRules = {
  readMinuteBest: 15,
  readMinutePerPoint: 1,
  concreteFrom: 8,
  boldFrom: 15,
  tiredBelow: 55,
  bookedFrom: 60,
};
const mid: Advisor = { role: "Antrenör", name: "Kaya", rating: 10 };

let seq = 0;
const ev = (e: Partial<MatchEvent> & Pick<MatchEvent, "type" | "t">): MatchEvent =>
  ({
    seq: seq++,
    minute: Math.floor(e.t / 60),
    side: null,
    playerId: null,
    targetPlayerId: null,
    zone: null,
    xg: null,
    snapshot: null,
    ...e,
  }) as MatchEvent;

/**
 * Ev sahibi biziz: bölge = kanat × 3 + üçte bir (0 = bizim savunma bölgemiz). Rakip (deplasman)
 * bizim savunma bölgemizde 5 kez top kazanıyor, sol kanadımızdan (bölge 0–2) ortalar açıyor.
 */
const pressing = [
  ...[1, 2, 3, 4, 5].map((i) =>
    ev({ type: "tackle", t: i * 60, side: "away", playerId: "a7", zone: 3 }),
  ),
  ...[6, 7, 8, 9].map((i) =>
    ev({ type: "cross", t: i * 60, side: "away", playerId: "a11", zone: 0 }),
  ),
  ev({ type: "shot", t: 600, side: "away", playerId: "a9", zone: 1, xg: 0.2 }),
  ev({ type: "shot", t: 610, side: "away", playerId: "a9", zone: 1, xg: 0.01 }),
  ev({ type: "pass", t: 620, side: "home", playerId: "h4", zone: 4 }),
];

describe("maç içi danışman: rakibi okuma", () => {
  it("olaylardan pres, kanat ve tehlikeli oyuncu; bizim yönümüze göre", () => {
    const read = readOpponent(pressing, "home", 15 * 60);
    expect(read.press).toBe(5);
    expect(read.crosses).toBe(4);
    expect(read.dangerFlank).toBe("left");
    expect(read.shots).toBe(2);
    expect(read.longShots).toBe(1);
    expect(read.dangerPlayerId).toBe("a9");
    // Okuma o ana kadarki olaylardan.
    expect(readOpponent(pressing, "home", 3 * 60).press).toBe(3);
    // Deplasman için aynı bölgeler rakibin kendi yarı sahası: pres sayılmaz.
    expect(readOpponent(pressing, "away", 15 * 60).press).toBe(0);
  });

  it("karşılık yalnızca analistin gördüğünden ya da bizim zayıf kaldığımız durumdan", () => {
    const read = readOpponent(pressing, "home", 15 * 60);
    // Bizim yarı sahamızda çok top kaybı: yalnızca gözlem; kısa oynuyorsak daha uzun öneri.
    const [press] = opponentTraits(read, 15, DEFAULT_INSTRUCTIONS);
    expect(press!.seen).toContain("top kazanıyor");
    expect(press!.counter).toBeUndefined();
    const short = { ...DEFAULT_INSTRUCTIONS, passingStyle: 2 };
    expect(opponentTraits(read, 15, short)[0]!.counter!.delta).toEqual({ passingStyle: 1 });

    const quiet = readOpponent([], "home", 15 * 60);
    expect(opponentTraits(quiet, 15, DEFAULT_INSTRUCTIONS)).toEqual([]);
    // Analistin gördüğü talimatlar: tablodaki karşılıklar.
    const seen = (r: Partial<typeof DEFAULT_INSTRUCTIONS>) =>
      opponentTraits(quiet, 15, DEFAULT_INSTRUCTIONS, r)[0]!.counter!.delta;
    expect(seen({ pressing: 5 })).toEqual({ passingStyle: 1 });
    expect(seen({ defensiveLine: 4 })).toEqual({ passingStyle: 1 });
    expect(seen({ mentality: 5 })).toEqual({ defensiveLine: -1, mentality: -1 });
    expect(seen({ width: 1 })).toEqual({ width: 1 });
    expect(opponentTraits(quiet, 15, DEFAULT_INSTRUCTIONS, { pressing: 3, width: 3 })).toEqual([]);

    // Uzun top oynayan rakibe karşı yüksek hat geri çekilir.
    const longBalls = [
      ...Array.from({ length: 6 }, (_, i) =>
        ev({ type: "longBall", t: 60 + i, side: "away", zone: 4 }),
      ),
      ...Array.from({ length: 14 }, (_, i) =>
        ev({ type: "pass", t: 120 + i, side: "away", zone: 4 }),
      ),
    ];
    const lb = readOpponent(longBalls, "home", 15 * 60);
    expect(lb.longBallShare).toBeCloseTo(0.3, 5);
    expect(opponentTraits(lb, 15, DEFAULT_INSTRUCTIONS)[0]!.counter).toBeUndefined();
    const high = { ...DEFAULT_INSTRUCTIONS, defensiveLine: 4 };
    expect(opponentTraits(lb, 15, high)[0]!.counter!.delta).toEqual({ defensiveLine: -1 });
  });

  it("zayıf danışman yalnızca gördüğünü söyler, iyi danışman karşılık önerir, çok iyisi tehlikeyi adlandırır", () => {
    const base = {
      read: readOpponent(pressing, "home", 15 * 60),
      minutes: 15,
      current: { ...DEFAULT_INSTRUCTIONS, passingStyle: 2 },
      rules: RULES,
      playerName: (id: string) => (id === "a9" ? "Demir" : null),
    };
    const w = readingAdvice({ ...base, advisor: weak })!;
    expect(w.change).toEqual({});
    expect(w.text).toContain("top kazanıyor");
    expect(w.text).not.toContain("Demir");
    const m = readingAdvice({ ...base, advisor: mid })!;
    expect(m.change).toEqual({ passingStyle: 3 });
    expect(m.text).not.toContain("Demir");
    const g = readingAdvice({ ...base, advisor: good })!;
    expect(g.change).toEqual({ passingStyle: 3 });
    expect(g.text).toContain("sol kanadımızdan");
    expect(g.text).toContain("Demir");
    // Karşılık gerekmiyorsa somut danışman da talimat değiştirmez.
    expect(readingAdvice({ ...base, current: DEFAULT_INSTRUCTIONS, advisor: mid })!.change).toEqual(
      {},
    );
    // Görülen bir şey yoksa zayıf danışman susar.
    expect(
      readingAdvice({ ...base, read: readOpponent([], "home", 900), advisor: weak }),
    ).toBeNull();
  });

  it("okuma dakikası danışmana göre", () => {
    expect(adviceReadMinute(20, RULES)).toBe(15);
    expect(adviceReadMinute(5, RULES)).toBe(30);
  });

  it("devre arası: geride somut danışman hücum önerir, zayıf yalnızca söz", () => {
    const base = {
      diff: -1,
      shots: { us: 3, them: 6 },
      possession: 44,
      read: readOpponent([], "home", 2700),
      minutes: 45,
      current: DEFAULT_INSTRUCTIONS,
      rules: RULES,
    };
    const g = halfTimeAdvice({ ...base, advisor: good });
    expect(g.text).toContain("şut 3–6");
    expect(g.text).toContain("%44");
    expect(g.change).toEqual({ mentality: 4, tempo: 4 });
    expect(halfTimeAdvice({ ...base, advisor: weak }).change).toEqual({});
  });
});

describe("maç içi danışman: yorgunluk ve kart", () => {
  const entry = (side: "h" | "a", slot: number, position: string) => ({
    slot,
    playerId: `${side}${slot}`,
    shirtNumber: slot + 1,
    name: `${side.toUpperCase()}${slot}`,
    position,
  });
  const positions = ["GK", "RB", "CB", "CB", "LB", "CM", "CM", "RW", "AM", "LW", "ST"];
  const lineups: MatchLineups = {
    home: positions.map((p, i) => entry("h", i, p)),
    away: positions.map((p, i) => entry("a", i, p)),
    bench: {
      home: [
        { playerId: "hb1", shirtNumber: 12, name: "Yedek Kaleci", position: "GK" },
        { playerId: "hb2", shirtNumber: 13, name: "Yedek Stoper", position: "CB" },
        { playerId: "hb3", shirtNumber: 14, name: "Yedek Forvet", position: "ST" },
      ],
      away: [],
    },
  };
  const sample = (home: number[]): ConditionSample => ({
    minute: 70,
    home,
    away: Array(11).fill(90),
  });
  const fresh = Array(11).fill(90) as number[];
  const base = {
    lineups,
    side: "home" as const,
    t: 70 * 60,
    bench: ["hb1", "hb2", "hb3"],
    subsLeft: 3,
    rules: RULES,
  };

  it("yorulan oyuncu için aynı mevkiden yedek önerilir; zayıf danışman yalnızca uyarır", () => {
    const tired = [...fresh];
    tired[10] = 48;
    const [a] = playerAdvices({ ...base, events: [], sample: sample(tired), advisor: mid });
    expect(a!.key).toBe("tired:h10");
    expect(a!.text).toContain("%48");
    expect(a!.substitution).toEqual({ outPlayerId: "h10", inPlayerId: "hb3" });
    const [w] = playerAdvices({ ...base, events: [], sample: sample(tired), advisor: weak });
    expect(w!.substitution).toBeUndefined();
    // Değişiklik hakkı yoksa öneri yok.
    expect(
      playerAdvices({ ...base, events: [], sample: sample(tired), advisor: mid, subsLeft: 0 }),
    ).toEqual([]);
  });

  it("en yakın mevki: forvet yedekte yoksa en az cezalı", () => {
    const tired = [...fresh];
    tired[2] = 40;
    const [a] = playerAdvices({
      ...base,
      bench: ["hb1", "hb3"],
      events: [],
      sample: sample(tired),
      advisor: mid,
    });
    // Stoperin yerine kaleci değil forvet (kaleci ↔ saha cezası çok yüksek).
    expect(a!.substitution).toEqual({ outPlayerId: "h2", inPlayerId: "hb3" });
  });

  it("sarı kart: belirlenen dakikadan sonra; oyuna giren yedek yuvasının kondisyonuyla", () => {
    const events = [
      ev({ type: "yellowCard", t: 20 * 60, side: "home", playerId: "h5" }),
      ev({
        type: "substitution",
        t: 50 * 60,
        side: "home",
        playerId: "hb3",
        targetPlayerId: "h10",
      }),
    ];
    const early = playerAdvices({
      ...base,
      t: 55 * 60,
      events,
      sample: sample(fresh),
      advisor: mid,
    });
    expect(early).toEqual([]);
    const tired = [...fresh];
    tired[10] = 50; // giren yedek 10. yuvada
    const late = playerAdvices({
      ...base,
      bench: ["hb1", "hb2"],
      events,
      sample: sample(tired),
      advisor: mid,
    });
    expect(late.map((a) => a.key)).toEqual(["booked:h5", "tired:hb3"]);
    expect(onPitchBySlot(lineups, events, "home", 70 * 60)[10]).toBe("hb3");
  });
});
