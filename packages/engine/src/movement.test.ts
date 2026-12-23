import type {
  ConditionSample,
  MatchEvent,
  PositionFrame,
  Side,
  TeamInstructions,
} from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { keeperSpot, simulateMovement } from "./movement";
import type { Keyframe } from "./positions";
import { simulateMatch } from "./simulate";
import { buildTeam } from "./team";
import { makeBalancedTeams } from "./test-helpers";
import type { EnginePlayer, EngineTeam } from "./types";

const [A, B] = makeBalancedTeams("movement-test", 2) as [EngineTeam, EngineTeam];

// --- Tek oyuncunun topla koşusu (yapay top izi) ---

/** Ev sahibinin bu yuvadaki oyuncusu topu orta noktadan rakip kaleye doğru sürer. */
const CARRIER = 9;

type Attrs = EnginePlayer["attributes"];

/** Topu süren oyuncunun özelliklerini değiştirir (diğer her şey aynı). */
function withCarrier(change: (a: Attrs) => Attrs): EngineTeam {
  const id = A.tactic.lineup.find((e) => e.slot === CARRIER)!.playerId;
  return {
    ...A,
    players: A.players.map((p) => (p.id === id ? { ...p, attributes: change(p.attributes) } : p)),
  };
}

const physical = (pace: number, agility: number, dribbling: number) => (a: Attrs) => ({
  ...a,
  physical: { ...a.physical, pace, agility },
  technical: { ...a.technical, dribbling },
});

/** Topu süren oyuncunun t anına kadar aldığı yol (m) ve topa uzaklığı (m). */
function carryRun(home: EngineTeam, t: number, carrierCondition = 100) {
  const keyframes: Keyframe[] = [
    { t: 0, x: 525, y: 340, side: "home", holder: CARRIER, place: true, phase: "open" },
    { t: 60, x: 1000, y: 340, side: "home", holder: CARRIER, phase: "open" },
  ];
  const full = (v: number) => Array.from({ length: 11 }, () => v);
  const condition: ConditionSample[] = [
    {
      minute: 0,
      home: full(100).map((v, i) => (i === CARRIER ? carrierCondition : v)),
      away: full(100),
    },
  ];
  const { frames } = simulateMovement(
    {
      keyframes,
      teams: { home: buildTeam(home, "home"), away: buildTeam(B, "away") },
      insChanges: [],
      subs: [],
      condition,
      seedHash: 1,
      end: 60,
      half: 1e9,
      dt: 0.5,
    },
    [],
    true,
  );
  const at = (f: PositionFrame) => [f.home[2 * CARRIER]! / 10, f.home[2 * CARRIER + 1]! / 10];
  const [x0, y0] = at(frames[0]!);
  const f = frames[Math.round(t / 0.5)]!;
  const [x, y] = at(f);
  return {
    distance: Math.hypot(x! - x0!, y! - y0!),
    toBall: Math.hypot(f.ball[0] / 10 - x!, f.ball[1] / 10 - y!),
  };
}

describe("oyuncu hareketi özelliklere bağlı", () => {
  it("hızlı oyuncu daha hızlı koşar", () => {
    const fast = carryRun(withCarrier(physical(20, 10, 10)), 6).distance;
    const slow = carryRun(withCarrier(physical(1, 10, 10)), 6).distance;
    expect(fast).toBeGreaterThan(slow * 1.4);
  });

  it("dripling iyi olan top ayağındayken daha az yavaşlar", () => {
    const good = carryRun(withCarrier(physical(10, 10, 20)), 6).distance;
    const poor = carryRun(withCarrier(physical(10, 10, 1)), 6).distance;
    expect(good).toBeGreaterThan(poor * 1.2);
  });

  it("çevik oyuncu daha çabuk hızlanır", () => {
    const agile = carryRun(withCarrier(physical(10, 20, 10)), 1).distance;
    const stiff = carryRun(withCarrier(physical(10, 1, 10)), 1).distance;
    expect(agile).toBeGreaterThan(stiff * 1.5);
  });

  it("yorgun oyuncu daha yavaş koşar", () => {
    const team = withCarrier(physical(10, 10, 10));
    expect(carryRun(team, 6, 20).distance).toBeLessThan(carryRun(team, 6, 100).distance * 0.9);
  });

  it("top süren oyuncunun ayağında kalır", () => {
    expect(carryRun(withCarrier(physical(15, 15, 15)), 6).toBall).toBeLessThan(1.6);
  });
});

// --- Kalecinin yeri ---

describe("kalecinin yeri (açıortayda)", () => {
  const mid = 34;
  it("top tam karşıdayken kale ortasında; uzaklaştıkça öne çıkar, en çok 10 m", () => {
    const [x11, y11] = keeperSpot(11, mid, "open", true);
    expect(y11).toBeCloseTo(mid);
    expect(x11).toBeGreaterThan(1.5);
    expect(x11).toBeLessThan(2.5);
    const [x30] = keeperSpot(30, mid, "open", true);
    const [x95] = keeperSpot(95, mid, "open", false);
    expect(x30).toBeGreaterThan(x11);
    expect(x95).toBeGreaterThan(x30);
    expect(x95).toBeLessThanOrEqual(10);
  });

  it("top yandayken o yana kayar ama direk hizasını geçmez; dar açıda yakın direkte, çizgide", () => {
    const [x, y] = keeperSpot(16.5, 13.84, "open", true);
    expect(y).toBeLessThan(mid - 1.5);
    expect(y).toBeGreaterThanOrEqual(mid - 3.2);
    expect(x).toBeGreaterThan(1.2);
    // Kenardan kale çizgisine yakın top: yakın direğin hemen içinde, çizgide.
    const [nx, ny] = keeperSpot(1, 60, "open", true);
    expect(ny).toBeCloseTo(mid + 3.2);
    expect(nx).toBeLessThan(1);
    // Simetrik.
    const [sx, sy] = keeperSpot(16.5, 68 - 13.84, "open", true);
    expect(sx).toBeCloseTo(x);
    expect(sy).toBeCloseTo(68 - y);
  });

  it("açıortayda durur: topa göre iki direğin açısı eşit bölünür", () => {
    const ball = [12, 20] as const;
    const [x, y] = keeperSpot(ball[0], ball[1], "open", true);
    const angle = (px: number, py: number) => Math.atan2(py - ball[1], px - ball[0]);
    const toKeeper = angle(x, y);
    const near = angle(0, mid - 3.66);
    const far = angle(0, mid + 3.66);
    expect(Math.abs(toKeeper - near)).toBeCloseTo(Math.abs(far - toKeeper), 5);
  });

  it("penaltıda çizginin ortasında; kornerde ortada, uzak direğe bir adım yakın", () => {
    expect(keeperSpot(11, mid, "penalty", true)).toEqual([0, mid]);
    expect(keeperSpot(0, 0, "corner", true)).toEqual([1, mid + 1]);
    expect(keeperSpot(0, 68, "corner", true)).toEqual([1, mid - 1]);
    // Rakip kalesindeki kornerde kendi takımı hücumda: normal yerinde (öne çıkmış).
    expect(keeperSpot(105, 0, "corner", false)[0]).toBeGreaterThan(8);
  });
});

// --- Gerçek maçlar ---

const L = 1050;
const W = 680;
/** Devrenin ve maçın bittiği an (eklenen süre dahil; GAME_DESIGN › Uzatma dakikaları). */
const halfOf = (r: { events: MatchEvent[] }) => r.events.find((e) => e.type === "halfTime")!.t;
const endOf = (r: { events: MatchEvent[] }) => r.events.at(-1)!.t;
const other = (s: Side): Side => (s === "home" ? "away" : "home");
const players = (f: PositionFrame, side: Side) =>
  Array.from({ length: 11 }, (_, j) => [f[side][2 * j]!, f[side][2 * j + 1]!] as const);
/** Kale önündeki ceza sahası (desimetre); `right`: x = 1050'deki kale. */
const inBox = (x: number, y: number, right: boolean) =>
  (right ? x > L - 165 : x < 165) && Math.abs(y - W / 2) < 201.5;
/** Olaydan hemen önceki kare (olay anındaki ara değer vuruşun ilk anını içerebilir). */
const frameBefore = (frames: PositionFrame[], t: number) => frames[Math.floor(t / 0.5)]!;

const matches = Array.from({ length: 10 }, (_, i) =>
  simulateMatch(A, B, `movement:${i}`, { substitutions: true }),
);

describe("maçta gerçekçi hareket", () => {
  it("tempo: saha oyuncusu maçta 10–12,5 km koşar, zamanın çoğunu yürüyüp jogla geçirir, az sprint atar", () => {
    let km = 0;
    let players11 = 0;
    let steps = 0;
    let sprints = 0;
    let slow = 0;
    for (const r of matches) {
      const minutes = (r.frames.at(-1)!.t - r.frames[0]!.t) / 60;
      let meters = 0;
      for (let i = 1; i < r.frames.length; i++) {
        const a = r.frames[i - 1]!;
        const b = r.frames[i]!;
        for (const side of ["home", "away"] as const) {
          for (let j = 1; j < 11; j++) {
            const step =
              Math.hypot(
                b[side][2 * j]! - a[side][2 * j]!,
                b[side][2 * j + 1]! - a[side][2 * j + 1]!,
              ) / 10;
            // Oyuna giren yedek ve devre arası dizilişi: sıçrama sayılmaz.
            if (step > 4.6) continue;
            meters += step;
            steps++;
            const v = step / 0.5;
            if (v > 7) sprints++;
            if (v < 4) slow++;
          }
        }
      }
      km += (meters / 1000) * (90 / minutes);
      players11 += 20;
    }
    // Gerçek maçta saha oyuncusu ~10–11,5 km koşar; 7 m/s üstü zamanın ~%1'i.
    expect(km / players11).toBeGreaterThan(10);
    expect(km / players11).toBeLessThan(12.5);
    expect(sprints / steps).toBeLessThan(0.03);
    expect(slow / steps).toBeGreaterThan(0.75);
  });

  it("ışınlanma yok: oyuncu yarım saniyede en fazla azami hızı kadar yol alır", () => {
    let largest = 0;
    for (const r of matches) {
      const subs = r.events.filter((e) => e.type === "substitution");
      for (let i = 1; i < r.frames.length; i++) {
        const a = r.frames[i - 1]!;
        const b = r.frames[i]!;
        if (b.t === halfOf(r)) continue; // devre arasında santra dizilişi
        for (const side of ["home", "away"] as const) {
          // Oyuna giren yedek kenar çizgisinde belirir.
          if (subs.some((e) => e.side === side && e.t > a.t - 0.5 && e.t <= b.t)) continue;
          const pa = players(a, side);
          players(b, side).forEach(([x, y], j) => {
            largest = Math.max(largest, Math.hypot(x - pa[j]![0], y - pa[j]![1]));
          });
        }
      }
    }
    // En hızlı oyuncu ≈ 9 m/s: yarım saniyede ≈ 4,5 m (desimetre).
    expect(largest).toBeGreaterThan(30);
    expect(largest).toBeLessThanOrEqual(9.1 * 0.5 * 10);
  });

  it("kornerde ceza sahası dolar", () => {
    const att: number[] = [];
    const def: number[] = [];
    for (const r of matches) {
      r.events.forEach((e, i) => {
        if (e.type !== "corner") return;
        const cross = r.events.slice(i + 1).find((x) => x.type === "cross");
        if (!cross) return;
        const right = e.side === "home";
        const f = frameBefore(r.frames, cross.t);
        att.push(players(f, e.side!).filter(([x, y]) => inBox(x, y, right)).length);
        def.push(players(f, other(e.side!)).filter(([x, y]) => inBox(x, y, right)).length);
      });
    }
    const avg = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
    expect(att.length).toBeGreaterThan(20);
    expect(avg(att)).toBeGreaterThan(3);
    expect(avg(def)).toBeGreaterThan(5);
  });

  it("kanattan serbest vuruşta da ceza sahası dolar", () => {
    const att: number[] = [];
    const def: number[] = [];
    for (const r of matches) {
      r.events.forEach((e, i) => {
        if (e.type !== "freeKick" || e.t === halfOf(r) || e.t === endOf(r)) return;
        const [bx, by] = e.snapshot.ball;
        const right = e.side === "home";
        // Köşeye yakın: rakip yarı sahanın son üçte biri, kale ağzının dışında.
        if ((right ? bx / L : 1 - bx / L) < 0.65 || Math.abs(by / W - 0.5) < 0.2) return;
        const next = r.events[i + 1];
        if (!next) return;
        const f = frameBefore(r.frames, next.t);
        att.push(players(f, e.side!).filter(([x, y]) => inBox(x, y, right)).length);
        def.push(players(f, other(e.side!)).filter(([x, y]) => inBox(x, y, right)).length);
      });
    }
    const avg = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
    // Eskiden ceza sahasında ~1 hücumcu, ~4 savunmacı vardı.
    expect(att.length).toBeGreaterThan(10);
    expect(avg(att)).toBeGreaterThan(3);
    expect(avg(def)).toBeGreaterThan(5);
  });

  it("penaltıda ceza sahasında yalnızca atan ve kaleci var", () => {
    let penalties = 0;
    // Maç başı ~0,3 penaltı: 10 maçta hiç çıkmayabilir (motor 0.51.0'da çıkmadı); 10 maç daha.
    const more = Array.from({ length: 10 }, (_, i) =>
      simulateMatch(A, B, `movement:${10 + i}`, { substitutions: true }),
    );
    for (const r of [...matches, ...more]) {
      r.events.forEach((e, i) => {
        if (e.type !== "penalty") return;
        const shot = r.events.slice(i + 1).find((x) => x.type === "shot")!;
        // Devrenin son saniyesine sıkışan penaltıda aynı anda devre arası gelir: dizilecek süre yok.
        if (r.events.some((x) => x.type === "halfTime" && x.t === shot.t)) return;
        const f = frameBefore(r.frames, shot.t);
        const right = e.side === "home";
        const spot = right ? L - 110 : 110;
        // Atan: penaltı noktasına en yakın hücumcu.
        const att = players(f, e.side!);
        const dist = att.map(([x, y]) => Math.hypot(x - spot, y - W / 2));
        const taker = dist.indexOf(Math.min(...dist));
        const intruders = [
          ...att.filter(([x, y], j) => j !== taker && inBox(x, y, right)),
          ...players(f, other(e.side!)).filter(([x, y], j) => j !== 0 && inBox(x, y, right)),
        ];
        expect(intruders).toHaveLength(0);
        penalties++;
      });
    }
    expect(penalties).toBeGreaterThan(0);
  });

  it("kaleci kalesinin önünde: yana direk hizasından çıkmaz, şutta top ile kale arasında", () => {
    let frames = 0;
    let wide = 0;
    let out = 0;
    const offLine: number[] = [];
    for (const r of matches) {
      // Autta kaleci topu kale alanının köşesine koyar: auta giden şuttan vuruşa kadar sayılmaz.
      const goalKicks = r.events.flatMap((e, i) =>
        e.type === "goalKick" ? [[r.events[i - 1]!.t, r.events[i + 1]?.t ?? e.t + 5] as const] : [],
      );
      for (const f of r.frames) {
        if (goalKicks.some(([a, b]) => f.t >= a && f.t <= b + 1)) continue;
        for (const side of ["home", "away"] as const) {
          const [x, y] = players(f, side)[0]!;
          frames++;
          // Ev sahibi x = 0'daki kaleyi korur.
          if (Math.abs(y - W / 2) > 50) wide++;
          if (!inBox(x, y, side === "away")) out++;
        }
      }
      for (const e of r.events) {
        if (e.type !== "shot" || !e.side) continue;
        // Şut anında kaleci, topla kale ortasını birleştiren doğruya yakın (m).
        const f = frameBefore(r.frames, e.t);
        const [gx, gy] = players(f, other(e.side))[0]!;
        const goalX = e.side === "home" ? L : 0;
        const [bx, by] = f.ball;
        const dx = bx - goalX;
        const dy = by - W / 2;
        offLine.push(Math.abs((gx - goalX) * dy - (gy - W / 2) * dx) / Math.hypot(dx, dy) / 10);
      }
    }
    // Topu toplayan ya da pası alan kaleci kısa bir an dışarı çıkabilir.
    expect(wide / frames).toBeLessThan(0.005);
    expect(out / frames).toBeLessThan(0.001);
    offLine.sort((a, b) => a - b);
    expect(offLine.length).toBeGreaterThan(100);
    expect(offLine[Math.floor(offLine.length / 2)]).toBeLessThan(0.6);
    // Şutu atan topu vuracağı yere taşır (motor 0.48.1: son saniyede top ~5 m gider, önceden
    // ~2,5 m): kaleci arkasından gelir, onda dokuzunda yine 2 m içinde.
    expect(offLine[Math.floor(offLine.length * 0.9)]).toBeLessThan(2);
  });

  it("aut: auta giden şuttan sonra top çizgiden çıkar, kaleci kale alanına koyar, birkaç sn sonra vurur", () => {
    let kicks = 0;
    for (const r of matches) {
      const misses = r.events.filter((e) => e.type === "miss");
      const goalKicks = r.events.filter((e) => e.type === "goalKick");
      // Devre ya da maç sonuna denk gelen auta giden şutta aut kullanılmaz.
      expect(goalKicks.length).toBeGreaterThanOrEqual(misses.length - 4);
      expect(goalKicks.length).toBeLessThanOrEqual(misses.length);
      r.events.forEach((e, i) => {
        if (e.type !== "goalKick") return;
        kicks++;
        const miss = r.events[i - 1]!;
        // Aut bekleyişinde oyuncu değişikliği, taktik değişikliği, zaman geçirme kartı ya da eklenen
        // süre duyurusu olabilir.
        const kick = r.events
          .slice(i + 1)
          .find(
            (x) => !["substitution", "tacticChange", "yellowCard", "addedTime"].includes(x.type),
          )!;
        // Olay sırası: rakibin auta giden şutu → aut (kaleci) → aynı kalecinin pası.
        expect(miss).toMatchObject({ type: "miss", side: other(e.side!) });
        expect(["pass", "longBall"]).toContain(kick.type);
        expect(kick).toMatchObject({ side: e.side, playerId: e.playerId });
        const keeper = r.lineups[e.side!].find((l) => l.slot === 0)!.playerId;
        const subbedIn = r.events.some((x) => x.type === "substitution" && x.t < e.t);
        if (!subbedIn) expect(e.playerId).toBe(keeper);
        expect(e.t).toBeGreaterThan(miss.t);
        expect(kick.t - e.t).toBeGreaterThan(1.5);
        // Top çizgiden çıkar (kalenin arkasında).
        const right = e.side === "away";
        const between = r.frames.filter((f) => f.t > miss.t && f.t < e.t);
        expect(between.some((f) => (right ? f.ball[0] > L : f.ball[0] < 0))).toBe(true);
        // Vuruştan hemen önce top kale alanında (5,5 m × 18,32 m; kaleci topu alırken bir adım
        // önüne çektiği için çizgisini en çok 1 m geçebilir).
        const before = frameBefore(r.frames, kick.t - 0.5);
        const [bx, by] = before.ball;
        expect(right ? L - bx : bx).toBeLessThanOrEqual(65);
        expect(Math.abs(by - W / 2)).toBeLessThanOrEqual(92);
      });
    }
    expect(kicks / matches.length).toBeGreaterThan(5);
  });

  it("direk: direğe çarpan şut yalnızca kaçan şuttur, ardından aut gelir; top çizgiden çıkar", () => {
    let hits = 0;
    for (const r of matches) {
      r.events.forEach((e, i) => {
        if (e.woodwork === undefined) return;
        hits++;
        expect(e.type).toBe("miss");
        expect(["post", "bar"]).toContain(e.woodwork);
        const shot = r.events[i - 1]!;
        expect(shot).toMatchObject({ type: "shot", side: e.side, playerId: e.playerId });
        // Devre ya da maç sonuna denk gelmediyse aut kullanılır.
        const next = r.events[i + 1]!;
        if (next.type !== "halfTime" && next.type !== "fullTime") {
          expect(next).toMatchObject({ type: "goalKick", side: other(e.side!) });
        }
        const right = e.side === "home";
        const out = r.frames.filter((f) => f.t > e.t && f.t < e.t + 3);
        expect(out.some((f) => (right ? f.ball[0] > L : f.ball[0] < 0))).toBe(true);
        // Çarpma anına en yakın konum örneğinde top direktedir: yan direkte direğin dibinde (kale
        // ortasından 3,66 m), üst direkte kale ağzında ve 2,4 m yüksekte.
        const hit = r.frames
          .filter((f) => f.t >= shot.t - 0.5 && f.t <= shot.t + 3)
          .filter((f) => f.ball[0] === (right ? L : 0));
        expect(hit.length).toBeGreaterThan(0);
        const off = Math.abs(hit[0]!.ball[1] - W / 2);
        if (e.woodwork === "post") {
          expect(Math.abs(off - 36.6)).toBeLessThan(1);
          expect(hit[0]!.ballHeight ?? 0).toBeLessThanOrEqual(20);
        } else {
          expect(off).toBeLessThan(33);
          expect(hit[0]!.ballHeight).toBe(24);
        }
      });
    }
    expect(hits).toBeGreaterThan(0);
  });

  it("direk: top direğe çarptığı yükseklikte varır, oradan yere inip auta seker", () => {
    // Üst direk (2,44 m) ve yan direk (kale ortasından 3,66 m): şut 14 m'den, 28 m/s → 0,5 sn.
    const hit = (via: NonNullable<Keyframe["via"]>, from: [number, number]) => {
      const keyframes: Keyframe[] = [
        { t: 0, x: from[0], y: from[1], side: "home", holder: -1, place: true, phase: "open" },
        {
          t: 11,
          x: 1062,
          y: 408,
          side: "home",
          holder: -1,
          speed: 28,
          kickAt: 10,
          via,
          phase: "out",
        },
      ];
      const full = Array.from({ length: 11 }, () => 100);
      return simulateMovement(
        {
          keyframes,
          teams: { home: buildTeam(A, "home"), away: buildTeam(B, "away") },
          insChanges: [],
          subs: [],
          condition: [{ minute: 0, home: full, away: full }],
          seedHash: 1,
          end: 20,
          half: 1e9,
          dt: 0.5,
        },
        [],
        true,
      ).frames;
    };
    const at = (frames: PositionFrame[], t: number) => frames[Math.round(t / 0.5)]!;

    const bar = hit({ x: 1050, y: 360, z: 2.44 }, [910, 360]);
    expect(at(bar, 10).ball).toEqual([910, 360]);
    expect(at(bar, 10.5).ball).toEqual([1050, 360]);
    expect(at(bar, 10.5).ballHeight).toBe(24);
    // Sekme: top auta giderken alçalır, sonunda çizginin dışında yerde durur.
    expect(at(bar, 11).ballHeight ?? 0).toBeLessThan(24);
    expect(at(bar, 12).ball).toEqual([1062, 408]);
    expect(at(bar, 12).ballHeight).toBeUndefined();

    const post = hit({ x: 1050, y: 377, z: 0.8 }, [914, 344]);
    expect(Math.hypot(at(post, 10.5).ball[0] - 1050, at(post, 10.5).ball[1] - 377)).toBeLessThan(8);
    expect(at(post, 10.5).ballHeight).toBeGreaterThanOrEqual(6);
    expect(at(post, 12).ball).toEqual([1062, 408]);
  });

  it("serbest vuruşta rakip 9,15 m uzakta", () => {
    const gaps: number[] = [];
    for (const r of matches) {
      for (const e of r.events) {
        // Devre ya da maç sonuna denk gelen fauller beklemesiz kullanılır.
        if (e.type !== "freeKick" || e.t === halfOf(r) || e.t === endOf(r)) continue;
        const f = frameBefore(r.frames, e.t);
        const [bx, by] = f.ball;
        const opp = players(f, other(e.side!)).filter((_, j) => j !== 0);
        gaps.push(Math.min(...opp.map(([x, y]) => Math.hypot(x - bx, y - by) / 10)));
      }
    }
    gaps.sort((a, b) => a - b);
    expect(gaps.length).toBeGreaterThan(100);
    expect(gaps[Math.floor(gaps.length * 0.05)]).toBeGreaterThan(8);
  });

  it("golden sonra santrada iki takım kendi yarı sahasında", () => {
    let kickoffs = 0;
    for (const r of matches) {
      r.events.forEach((e: MatchEvent, i) => {
        if (e.type !== "kickoff" || r.events[i - 1]?.type !== "goal") return;
        const f = frameBefore(r.frames, e.t);
        const near = ([x, y]: readonly [number, number]) => Math.hypot(x - L / 2, y - W / 2) < 20;
        const home = players(f, "home").filter((p) => !near(p));
        const away = players(f, "away").filter((p) => !near(p));
        expect(home.every(([x]) => x <= L / 2 + 10)).toBe(true);
        expect(away.every(([x]) => x >= L / 2 - 10)).toBe(true);
        kickoffs++;
      });
    }
    expect(kickoffs).toBeGreaterThan(0);
  });

  it("golde top ağlara gider (en geç 1 sn içinde)", () => {
    let goals = 0;
    let late = 0;
    for (const r of matches) {
      for (const e of r.events.filter((x) => x.type === "goal")) {
        // Devrenin son anında atılan gol: süre dolduğu için ardından kare yok.
        if (e.t >= halfOf(r) - 0.5 && e.t <= halfOf(r)) continue;
        if (e.t >= endOf(r) - 0.5) continue;
        const i = Math.ceil(e.t / 0.5);
        const inNet = r.frames.slice(i, i + 3).some((f) => f.ball[0] < 15 || f.ball[0] > L - 15);
        if (!inNet) late++;
        goals++;
      }
    }
    expect(goals).toBeGreaterThan(5);
    // Ortadan kafa golünde top bazen havada vurana iner (`KICK_WAIT`): ağa ~1,5 sn'de varır.
    // 0.51.0'da 60 maçta 172 golün 1'i (main'de 169'da 0): tek tohuma bağlı kalmasın.
    expect(late).toBeLessThanOrEqual(Math.max(1, goals * 0.03));
  });

  /** Ardışık iki karede topun yer değiştirmesi (m). */
  const step = (a: PositionFrame, b: PositionFrame) =>
    [(b.ball[0] - a.ball[0]) / 10, (b.ball[1] - a.ball[1]) / 10] as const;

  it("top dokunuşsuz geri dönmez (pas alıcıya ulaşamayınca geri yuvarlanmaz)", () => {
    let reversals = 0;
    for (const r of matches) {
      const times = r.events.map((e) => e.t);
      for (let i = 2; i < r.frames.length; i++) {
        const [ux, uy] = step(r.frames[i - 2]!, r.frames[i - 1]!);
        const [vx, vy] = step(r.frames[i - 1]!, r.frames[i]!);
        const u = Math.hypot(ux, uy);
        const v = Math.hypot(vx, vy);
        // İki yarım saniyede de 2,5 m/s'den hızlı ve 120°'den fazla dönen top, yakında olay yokken.
        if (u < 1.25 || v < 1.25 || (ux * vx + uy * vy) / (u * v) > -0.5) continue;
        const t = r.frames[i - 1]!.t;
        if (!times.some((x) => Math.abs(x - t) <= 0.6)) reversals++;
      }
    }
    // Eskiden alıcıya yetişemeyen pas geri yuvarlanıyordu: maç başına ≈ 400.
    expect(reversals / matches.length).toBeLessThan(80);
  });

  it("uçan top yavaşlar (sabit hızla gidip birden durmaz)", () => {
    let slower = 0;
    let faster = 0;
    for (const r of matches) {
      for (let i = 2; i < r.frames.length; i++) {
        const [ux, uy] = step(r.frames[i - 2]!, r.frames[i - 1]!);
        const [vx, vy] = step(r.frames[i - 1]!, r.frames[i]!);
        const u = Math.hypot(ux, uy);
        const v = Math.hypot(vx, vy);
        // Aynı uçuş: iki yarım saniyede de hızlı (> 16 m/s) ve aynı yönde.
        if (u < 8 || v < 8 || (ux * vx + uy * vy) / (u * v) < 0.98) continue;
        if (v < u - 0.25) slower++;
        else if (v > u + 0.25) faster++;
      }
    }
    expect(slower).toBeGreaterThan(5 * faster);
  });

  it("uzun top ve orta havadan gider: yükseklik yükselip iner, 9 m'yi geçmez; yerdeyse alan yok", () => {
    let airborne = 0;
    let flights = 0;
    let long = 0;
    let arched = 0;
    for (const r of matches) {
      let run: number[] = [];
      for (const f of r.frames) {
        if (f.ballHeight === undefined) {
          if (run.length >= 3) {
            // Parabol: tepe ortada, iki uçtan yüksek (havada kesilen uçuş, ör. kafayla araya
            // girme, yüksekte biter).
            long++;
            const peak = Math.max(...run);
            if (peak > run[0]! && peak > run.at(-1)!) arched++;
          }
          if (run.length) flights++;
          run = [];
          continue;
        }
        expect(Number.isInteger(f.ballHeight)).toBe(true);
        expect(f.ballHeight).toBeGreaterThan(0);
        expect(f.ballHeight).toBeLessThanOrEqual(90);
        run.push(f.ballHeight);
        airborne++;
      }
    }
    // Maç başına onlarca havadan top; ama top çoğunlukla yerde.
    expect(flights / matches.length).toBeGreaterThan(30);
    const frames = matches.reduce((s, r) => s + r.frames.length, 0);
    expect(airborne / frames).toBeLessThan(0.15);
    expect(arched / long).toBeGreaterThan(0.8);
    // Orta yapılan anda top yerden kalkar ya da havadadır (kafa vuruşuna gider).
    const crosses = matches.flatMap((r) => r.events.filter((e) => e.type === "cross"));
    expect(crosses.length).toBeGreaterThan(0);
  });
});

// --- Yapay top izinde pas kesme, blok ve duran toptan pas ---

/** Verilen top iziyle hareket (A ev sahibi, B deplasman; herkes dinç). */
function framesOf(keyframes: Keyframe[], end: number, home: EngineTeam = A): PositionFrame[] {
  const full = Array.from({ length: 11 }, () => 100);
  return simulateMovement(
    {
      keyframes,
      teams: { home: buildTeam(home, "home"), away: buildTeam(B, "away") },
      insChanges: [],
      subs: [],
      condition: [{ minute: 0, home: full, away: full }],
      seedHash: 7,
      end,
      half: 1e9,
      dt: 0.5,
    },
    [],
    true,
  ).frames;
}
const ballAt = (frames: PositionFrame[], t: number) => frames[Math.round(t / 0.5)]!.ball;
const dist = (a: readonly number[], b: readonly number[]) =>
  Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!);

describe("pas kesme, blok ve duran top (yalnızca görsel)", () => {
  /** Ev sahibinin 6 numarası topu orta sahada tutar; 20. saniyede attığı pası rakip `point`'te keser. */
  const cutPass = (point: [number, number], cutter: number) =>
    framesOf(
      [
        { t: 0, x: 525, y: 340, side: "home", holder: 6, place: true, phase: "open" },
        {
          t: 22,
          x: point[0],
          y: point[1],
          side: "away",
          holder: cutter,
          speed: 16,
          kickAt: 20,
          phase: "open",
        },
      ],
      30,
    );
  /** Pasın vurulduğu kare (top yarım saniyede 2 m'den çok gider) ve topun yönü. */
  const kickOf = (frames: PositionFrame[]) => {
    const kick = frames.findIndex((f, i) => i > 0 && dist(f.ball, frames[i - 1]!.ball) > 20);
    expect(kick).toBeGreaterThan(0);
    const from = frames[kick - 1]!;
    const later = frames[kick + 1]!;
    return { from, dir: Math.atan2(later.ball[1] - from.ball[1], later.ball[0] - from.ball[0]) };
  };
  /** Topun gittiği yönde (15° içinde), en az 3 m ötede bir arkadaş var mı. */
  const aimedAtMate = (frames: PositionFrame[]) => {
    const { from, dir } = kickOf(frames);
    return players(from, "home").some(([x, y], slot) => {
      if (slot === 0 || slot === 6 || dist([x, y], from.ball) < 30) return false;
      const a = Math.atan2(y - from.ball[1], x - from.ball[0]) - dir;
      return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < (15 * Math.PI) / 180;
    });
  };

  it("kesilen pas bir arkadaşa doğru gider; araya giren topu motorun kestiği yerde alır", () => {
    // Pas ileriye, forvetlerin önüne: kesen, o yere en yakın rakip (pas atılmadan önceki yerine göre).
    const point: [number, number] = [680, 360];
    const before = cutPass([760, 120], 4)[36]!;
    const away = players(before, "away");
    const cutter = away.reduce(
      (b, p, i) => (i > 0 && dist(p, point) < dist(away[b]!, point) ? i : b),
      1,
    );
    const frames = cutPass(point, cutter);
    expect(aimedAtMate(frames)).toBe(true);
    // Top kesenin ayağına, motorun sıradaki kararı verdiği noktanın yanında gelir (kayma yok).
    const won = frames.find((f) => f.t >= 20 && dist(f.ball, players(f, "away")[cutter]!) < 15);
    expect(won).toBeDefined();
    expect(dist(won!.ball, point)).toBeLessThan(100);
    const last = frames.at(-1)!;
    expect(dist(last.ball, players(last, "away")[cutter]!)).toBeLessThan(25);
    expect(dist(last.ball, point)).toBeLessThan(100);
  });

  it("yolunda arkadaş olmayan pas da motorun kestiği yere gider (boşa atılmış pas)", () => {
    // Sağ kanada, kimsenin olmadığı yere: top yine kesenin durduğu noktada, başka yerde değil.
    const point: [number, number] = [760, 120];
    const frames = cutPass(point, 4);
    const { from, dir } = kickOf(frames);
    const a = Math.atan2(point[1] - from.ball[1], point[0] - from.ball[0]) - dir;
    expect(Math.abs(Math.atan2(Math.sin(a), Math.cos(a)))).toBeLessThan((10 * Math.PI) / 180);
    const last = frames.at(-1)!;
    expect(dist(last.ball, point)).toBeLessThan(50);
    expect(dist(last.ball, players(last, "away")[4]!)).toBeLessThan(25);
  });

  it("ikinci top (uzun kurulum): kafayla uzaklaştırılan top ışınlanmadan orta sahadaki arkadaşa düşer", () => {
    const long: EngineTeam = {
      ...A,
      tactic: { ...A.tactic, instructions: { ...A.tactic.instructions, buildUp: "long" } },
    };
    let seen = 0;
    let midfield = 0;
    for (let m = 0; m < 3; m++) {
      const r = simulateMatch(long, B, `ikinci:${m}`);
      r.events.forEach((e, i) => {
        const won = r.events[i + 1];
        const next = r.events[i + 2];
        // Ev sahibinin kendi üçlüsünden atıp kaybettiği uzun top; rakibin ilk aksiyonu orta üçlüde.
        if (e.type !== "longBall" || e.side !== "home" || e.targetPlayerId !== null) return;
        if (e.zone === null || e.zone % 3 !== 0 || won?.type !== "interception") return;
        if (next?.side !== "away" || next.zone === null || next.zone % 3 !== 1) return;
        // Kurtarılan şuttan ya da kesilen duran top ortasından hemen sonra atılan uzun topta pencereye
        // önceki vuruşun uçuşu girer.
        const before = r.events.slice(Math.max(0, i - 2), i);
        if (before.some((x) => (x.type === "save" || x.type === "cross") && x.t > e.t - 1.5))
          return;
        seen++;
        const span = r.frames.filter((f) => f.t >= e.t - 0.5 && f.t <= next.t + 0.25);
        // Top yarım saniyede en çok ~21 m gider (en hızlı vuruş: şut hızı × 1,5 esneme; kafayla
        // uzaklaştırma uzun toptan hızlı olabilir, motor 0.39.0'da 18,2 m görüldü): vuruş, kafa ve
        // düşüş kesintisiz, ışınlanma yok.
        for (let k = 1; k < span.length; k++) {
          expect(dist(span[k]!.ball, span[k - 1]!.ball) / 10).toBeLessThan(21);
        }
        // Sonraki aksiyon başlarken top orta üçlüde (saha 105 m; birkaç metre payla).
        const x = span.at(-1)!.ball[0] / 10;
        if (x > 105 / 3 - 8 && x < (105 * 2) / 3 + 8) midfield++;
      });
    }
    expect(seen).toBeGreaterThan(10);
    // Topu toplayan arkadaş bazen henüz geride durur (top ~82 m'de kalır): motor 0.54.0'da 40 maçta
    // 356 durumun 2'si, 0.55.0'da 12 maçta 109'un 2'si. Işınlanma her durumda yasak; düşüş çoğunlukla
    // orta üçlüde.
    expect(midfield / seen).toBeGreaterThanOrEqual(0.9);
  });

  it("bloklanan şut şutun çekildiği yerden kaleye doğru birkaç metre gidip savunmacıdan seker", () => {
    const frames = framesOf(
      [
        { t: 0, x: 850, y: 340, side: "home", holder: 9, place: true, phase: "open" },
        {
          t: 11,
          x: 0,
          y: 0,
          side: "away",
          holder: 5,
          speed: 28,
          kickAt: 10,
          phase: "open",
          block: { shooter: "home", d: 2, z: 0.5, back: { r: 5, spread: 0 } },
        },
      ],
      16,
    );
    const start = ballAt(frames, 10);
    const path = frames.filter((f) => f.t >= 10 && f.t <= 14).map((f) => f.ball);
    // Kaleye (x = 1050) en çok ~2 m yaklaşır, sonra geri seker.
    expect(Math.max(...path.map((b) => b[0]))).toBeLessThanOrEqual(start[0] + 25);
    expect(ballAt(frames, 12)[0]).toBeLessThan(start[0]);
    // Yana en çok birkaç metre: toplayan oyuncunun hızı kadroya bağlı olduğundan sınır 4 m.
    expect(Math.max(...path.map((b) => Math.abs(b[1] - start[1])))).toBeLessThan(40);
  });

  it("serbest vuruştan pas: alacak arkadaş dizilirken yerini alır, top gideceği yere iner", () => {
    const target = [950, 300] as const;
    const frames = framesOf(
      [
        { t: 0, x: 525, y: 340, side: "home", holder: 6, place: true, phase: "open" },
        { t: 20, x: 700, y: 560, side: "home", holder: 8, place: true, phase: "freeKick" },
        {
          t: 22,
          x: target[0],
          y: target[1],
          side: "home",
          holder: 9,
          speed: 20,
          kickAt: 20,
          phase: "open",
        },
      ],
      26,
    );
    expect(dist(ballAt(frames, 23), target)).toBeLessThan(40);
    expect(dist(players(frames[Math.round(23 / 0.5)]!, "home")[9]!, target)).toBeLessThan(40);
  });
});

// --- Taktik ekranda seçilir (yalnızca görsel; GAME_DESIGN › Maç izleme kuralları) ---

const withIns = (team: EngineTeam, ins: Partial<TeamInstructions>): EngineTeam => ({
  ...team,
  tactic: { ...team.tactic, instructions: { ...team.tactic.instructions, ...ins } },
});
/** Topu `side` tutar: `holders` arasında 3 sn'de bir pas, top `xs` (desimetre) hizasında. */
const keepBall = (side: Side, holders: [number, number], xs: [number, number], from = 0) =>
  Array.from({ length: 20 }, (_, i): Keyframe => ({
    t: from + (i + 1) * 3,
    x: xs[i % 2]!,
    y: i % 2 ? 250 : 430,
    side,
    holder: holders[i % 2]!,
    speed: 12,
    phase: "open",
  }));
const kickoff: Keyframe = {
  t: 0,
  x: 525,
  y: 340,
  side: "away",
  holder: 9,
  place: true,
  phase: "open",
};
/** Ev sahibinin yuvalarının `from` sn'den sonraki ortalama x'i (m). */
const meanX = (frames: PositionFrame[], slots: number[], from: number) => {
  const after = frames.filter((f) => f.t >= from);
  let sum = 0;
  for (const f of after) for (const j of slots) sum += f.home[2 * j]! / 10;
  return sum / (after.length * slots.length);
};
/** Ev sahibinin yuvasının en yakın rakibe ortalama uzaklığı (m). */
const nearestOpponent = (frames: PositionFrame[], slot: number, from: number) => {
  const after = frames.filter((f) => f.t >= from);
  let sum = 0;
  for (const f of after) {
    const [x, y] = players(f, "home")[slot]!;
    sum += Math.min(
      ...players(f, "away")
        .slice(1)
        .map(([ox, oy]) => Math.hypot(ox - x, oy - y)),
    );
  }
  return sum / after.length / 10;
};
const OUTFIELD = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const BACK_FOUR = [1, 2, 3, 4];

describe("taktik ekranda seçilir (yalnızca görsel)", () => {
  // Rakip topu bizim yarı sahamızda (35 m hizasında) dolaştırır.
  const defending = (ins: Partial<TeamInstructions>) =>
    framesOf([kickoff, ...keepBall("away", [10, 9], [380, 330])], 60, withIns(A, ins));
  // Topu biz orta sahada dolaştırırız.
  const attacking = (ins: Partial<TeamInstructions>) =>
    framesOf(
      [{ ...kickoff, side: "home", holder: 6 }, ...keepBall("home", [7, 6], [560, 600])],
      60,
      withIns(A, ins),
    );

  it("savunma hattı: yüksek hat derin hattan belirgin ileride (savunurken ve hücumda)", () => {
    const deep = meanX(defending({ defensiveLine: 1 }), BACK_FOUR, 20);
    const high = meanX(defending({ defensiveLine: 5 }), BACK_FOUR, 20);
    expect(high - deep).toBeGreaterThan(12);
    const deepA = meanX(attacking({ defensiveLine: 1 }), BACK_FOUR, 20);
    const highA = meanX(attacking({ defensiveLine: 5 }), BACK_FOUR, 20);
    expect(highA - deepA).toBeGreaterThan(8);
    // Hat topun gerisinde kalır (top 33–38 m'de).
    expect(high).toBeLessThan(33);
  });

  it("anlayış: hücumcu takım ileride, defansif takım geride yerleşir", () => {
    const low = meanX(attacking({ mentality: 1 }), OUTFIELD, 20);
    const high = meanX(attacking({ mentality: 5 }), OUTFIELD, 20);
    expect(high - low).toBeGreaterThan(8);
    const lowD = meanX(defending({ mentality: 1 }), OUTFIELD, 20);
    const highD = meanX(defending({ mentality: 5 }), OUTFIELD, 20);
    expect(highD - lowD).toBeGreaterThan(5);
  });

  it("adam adama: stoperler adamına yapışır, alan markajında yerlerinde kalır", () => {
    const zone = defending({ marking: "zone" });
    const man = defending({ marking: "man" });
    for (const slot of [2, 3]) {
      expect(nearestOpponent(man, slot, 20)).toBeLessThan(7);
      expect(nearestOpponent(zone, slot, 20)).toBeGreaterThan(15);
    }
  });

  it("kontra: top kazanılınca 'hemen ileri' talimatında öndekiler ileri koşar, 'topu tut'ta koşmaz", () => {
    // Öndekiler: dizilimde orta sahanın ilerisindeki yuvalar.
    const forwards = buildTeam(A, "home")
      .baseShape.slots.map((s, i) => [s.x, i] as const)
      .filter(([x]) => x >= 0.45)
      .map(([, i]) => i);
    const regain = (transition: "direct" | "balanced" | "hold") =>
      framesOf(
        [
          kickoff,
          ...keepBall("away", [10, 9], [380, 330]).slice(0, 6),
          { t: 20, x: 300, y: 340, side: "home", holder: 6, phase: "open" },
          ...keepBall("home", [7, 6], [320, 330], 20).slice(0, 3),
        ],
        30,
        withIns(A, { transition }),
      );
    // Top 20. sn'de kazanılır; 27. sn'de öndekilerin ortalama x'i.
    const at = (frames: PositionFrame[]) => meanX([frames[Math.round(27 / 0.5)]!], forwards, 0);
    const direct = at(regain("direct"));
    const balanced = at(regain("balanced"));
    const hold = at(regain("hold"));
    expect(forwards.length).toBeGreaterThan(0);
    // Savunan blok sıkıştığı için (kompakt savunma) öndekiler topu ~37 m'de kazanır; fark ~8 m.
    expect(direct - hold).toBeGreaterThan(7);
    expect(direct).toBeGreaterThan(balanced);
    expect(balanced).toBeGreaterThanOrEqual(hold);
  });

  it("sonucu değiştirmez: görüntü kaydı açık ya da kapalı, maç aynı", () => {
    const home = withIns(A, {
      defensiveLine: 5,
      mentality: 5,
      marking: "man",
      transition: "direct",
    });
    for (let i = 0; i < 3; i++) {
      const strip = (r: ReturnType<typeof simulateMatch>) => ({
        score: r.score,
        stats: r.stats,
        events: r.events.map(({ snapshot: _snapshot, ...e }) => e),
        ratings: r.ratings,
      });
      const seen = simulateMatch(home, B, `look:${i}`, {});
      const blind = simulateMatch(home, B, `look:${i}`, { recordFrames: false });
      expect(seen.frames.length).toBeGreaterThan(0);
      expect(strip(seen)).toEqual(strip(blind));
    }
  });
});

describe("pas, şut ve gol yeri (yalnızca görsel)", () => {
  /** Topun `t`'den sonra hızlandığı (vuruş) ilk karedeki yeri (m). */
  const launchFrom = (frames: PositionFrame[], t: number, minSpeed: number) => {
    for (let i = Math.round(t / 0.5); i + 1 < frames.length; i++) {
      const a = frames[i]!.ball;
      const b = frames[i + 1]!.ball;
      if (dist(a, b) / 10 / 0.5 > minSpeed) return [a[0]! / 10, a[1]! / 10];
    }
    return [NaN, NaN];
  };

  it("boşa koşu: sonraki pasın alıcısı önceden koşar, top motorun seçtiği yere iner", () => {
    // 6 → 7 → 9: 9'un pası ~40 m ötede; 9, 7 topu almadan koşmaya başlamazsa yetişemez.
    const frames = framesOf(
      [
        { t: 0, x: 525, y: 340, side: "home", holder: 6, place: true, phase: "open" },
        { t: 3.5, x: 600, y: 200, side: "home", holder: 7, speed: 16, kickAt: 2, phase: "open" },
        { t: 8, x: 880, y: 560, side: "home", holder: 9, speed: 16, kickAt: 6, phase: "open" },
        { t: 10, x: 900, y: 560, side: "home", holder: 9, phase: "open" },
      ],
      12,
    );
    // Pas 8. saniyede iner: top, motorun seçtiği yere (eskiden ~6 m kayıyordu).
    expect(dist(frames[16]!.ball, [880, 560]) / 10).toBeLessThan(3);
  });

  it("şut motorun şut noktasından çıkar (pası alıp aynı anda yer değiştiren şutçu)", () => {
    const frames = framesOf(
      [
        { t: 0, x: 525, y: 340, side: "home", holder: 6, place: true, phase: "open" },
        { t: 7.5, x: 850, y: 300, side: "home", holder: 9, speed: 16, kickAt: 6, phase: "open" },
        { t: 7.5, x: 900, y: 360, side: "home", holder: 9, phase: "open" },
        { t: 8.3, x: 1040, y: 350, side: "away", holder: 0, speed: 28, kickAt: 7.5, phase: "open" },
      ],
      12,
    );
    // Pas doğrudan şut noktasına gider (eskiden şut ~7 m öteden, pas noktasından çıkıyordu).
    const [sx, sy] = launchFrom(frames, 7, 26);
    expect(Math.hypot(sx! - 90, sy! - 36)).toBeLessThan(2);
  });

  it("havadaki pas, top alıcıya ulaşmadan yeniden vurulmaz (top havada yön değiştirmez)", () => {
    // 6 → 5 yavaş uzun pas (varış ~2,9 sn) ama motor 5'in pasını 1,8 sn'de yazmış.
    const frames = framesOf(
      [
        { t: 0, x: 525, y: 340, side: "home", holder: 6, place: true, phase: "open" },
        { t: 1.8, x: 420, y: 80, side: "home", holder: 5, speed: 10, kickAt: 1, phase: "open" },
        { t: 4, x: 480, y: 270, side: "home", holder: 9, speed: 16, kickAt: 1.8, phase: "open" },
        { t: 6, x: 500, y: 270, side: "home", holder: 9, phase: "open" },
      ],
      8,
    );
    // Top önce 5'e varır, sonra 9'a gider (eskiden ~18 m önce havada 9'a dönüyordu).
    const nearest = Math.min(...frames.slice(0, 8).map((f) => dist(f.ball, [420, 80]) / 10));
    expect(nearest).toBeLessThan(1);
    expect(dist(frames[10]!.ball, [480, 270]) / 10).toBeLessThan(3);
  });

  it("golde top ağlara girer", () => {
    let goals = 0;
    for (let i = 0; i < 4; i++) {
      const r = simulateMatch(A, B, `net:${i}`, { substitutions: false });
      for (const e of r.events.filter((x) => x.type === "goal")) {
        const f = r.frames[Math.round((e.t + 3) / 0.5)]!;
        // Top çizgiyi geçip ağda durur (eskiden çizginin ~0,5 m önünde kalıyordu).
        expect((e.side === "home" ? f.ball[0] - L : -f.ball[0]) / 10).toBeGreaterThan(1);
        goals++;
      }
    }
    expect(goals).toBeGreaterThan(0);
  });
});

describe("kompakt savunma (yalnızca görsel)", () => {
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  /** Kale ortasının y'si (m; `W` desimetre). */
  const MID_Y = W / 20;
  const after = (frames: PositionFrame[], from: number) => frames.filter((f) => f.t >= from);
  /** Ev sahibi saha oyuncusunun (m) konumu. */
  const at = (f: PositionFrame, j: number) => [f.home[2 * j]! / 10, f.home[2 * j + 1]! / 10];
  /** Ev sahibi saha oyuncularının boyu ve eni (m), ortalama. */
  const spread = (frames: PositionFrame[], from: number) => {
    const rows = after(frames, from).map((f) => OUTFIELD.map((j) => at(f, j)));
    const range = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
    return {
      length: mean(rows.map((r) => range(r.map(([x]) => x!)))),
      width: mean(rows.map((r) => range(r.map(([, y]) => y!)))),
    };
  };
  /** Topa en yakın ev sahibi saha oyuncusunun uzaklığı (m), ortalama. */
  const presser = (frames: PositionFrame[], from: number) =>
    mean(
      after(frames, from).map((f) =>
        Math.min(
          ...OUTFIELD.map((j) =>
            Math.hypot(at(f, j)[0]! - f.ball[0]! / 10, at(f, j)[1]! - f.ball[1]! / 10),
          ),
        ),
      ),
    );
  /**
   * Topla kendi kalemizin ortası arasında, toptan 7 m gerideki noktaya, topa en yakın oyuncu
   * dışındaki en yakın ev sahibi saha oyuncusunun uzaklığı (m), ortalama.
   */
  const coverGap = (frames: PositionFrame[], from: number) =>
    mean(
      after(frames, from).map((f) => {
        const [bx, by] = [f.ball[0]! / 10, f.ball[1]! / 10];
        const d = Math.hypot(bx, MID_Y - by);
        const [cx, cy] = [bx - (bx / d) * 7, by + ((MID_Y - by) / d) * 7];
        const rows = OUTFIELD.map((j) => {
          const [x, y] = at(f, j);
          return { ball: Math.hypot(x! - bx, y! - by), cover: Math.hypot(x! - cx, y! - cy) };
        }).sort((a, b) => a.ball - b.ball);
        return Math.min(...rows.slice(1).map((r) => r.cover));
      }),
    );
  // Rakip topu bizim yarı sahamızda (35 m hizasında) dolaştırır.
  const midBlock = (ins: Partial<TeamInstructions> = {}) =>
    framesOf([kickoff, ...keepBall("away", [10, 9], [380, 330])], 60, withIns(A, ins));
  // Rakip stoperleri topu kendi ceza sahası önünde dolaştırır.
  const buildUp = (ins: Partial<TeamInstructions>) =>
    framesOf([kickoff, ...keepBall("away", [3, 2], [900, 880])], 60, withIns(A, ins));

  it("savunan blok kısa ve dar (gerçek maçta ~30–38 m boy, ~35–42 m en)", () => {
    // Sıkışmadan önce bu sahnede ~41 m boy, ~43 m en.
    const { length, width } = spread(midBlock(), 20);
    expect(length).toBeLessThan(34);
    expect(width).toBeLessThan(39);
  });

  it("rakip topu kendi yarısında dolaştırırken pres düşükse kimse basmaz, yüksekse basar", () => {
    expect(presser(buildUp({ pressing: 1 }), 20)).toBeGreaterThan(15);
    expect(presser(buildUp({ pressing: 5 }), 20)).toBeLessThan(12);
  });

  it("ikinci adam topa basmaz, topla kale arasında pas yolunu kapatır", () => {
    // Kapatan yokken bu noktaya en yakın oyuncu ~14 m uzakta.
    expect(coverGap(midBlock({ pressing: 3 }), 20)).toBeLessThan(8);
  });
});

describe("topsuz koşu (yalnızca görsel)", () => {
  /** Ev sahibinin bu yuvadaki oyuncusunun (m) konumu. */
  const at = (f: PositionFrame, j: number) => [f.home[2 * j]! / 10, f.home[2 * j + 1]! / 10];

  it("ver-kaç: pası veren orta saha pas verdiği yerin ilerisine koşar", () => {
    // 6, 60 m'den 9'a pas verir; 9 topu 70 m'de tutar.
    const frames = framesOf(
      [
        { t: 0, x: 600, y: 340, side: "home", holder: 6, place: true, phase: "open" },
        { t: 2.5, x: 700, y: 270, side: "home", holder: 9, speed: 16, kickAt: 1, phase: "open" },
        { t: 9, x: 700, y: 270, side: "home", holder: 9, phase: "open" },
      ],
      10,
    );
    // Eskiden pastan sonra ~59 m'de, pas verdiği yerin gerisinde kalıyordu.
    const ahead = Math.max(...frames.slice(0, 12).map((f) => at(f, 6)[0]!));
    expect(ahead).toBeGreaterThan(62);
  });

  it("bindirme: kanatta top arkadaştayken bek talimata göre koşar (dıştan, içten ya da kalır)", () => {
    // Sol kanat (5) topu 65 m'de, taç çizgisine yakın tutar; sol bek 1.
    const run = (fullBackRuns: TeamInstructions["fullBackRuns"]) => {
      const frames = framesOf(
        [
          { t: 0, x: 650, y: 60, side: "home", holder: 5, place: true, phase: "open" },
          { t: 12, x: 660, y: 60, side: "home", holder: 5, phase: "open" },
        ],
        13,
        withIns(A, { fullBackRuns }),
      );
      return at(frames[20]!, 1);
    };
    // Eskiden bek 10. saniyede ~48 m'deydi; topun gerisinde kalıyordu.
    const [ox, oy] = run("overlap");
    expect(ox).toBeGreaterThan(70);
    expect(oy).toBeLessThan(10);
    const [ux, uy] = run("underlap");
    expect(ux).toBeGreaterThan(70);
    expect(uy).toBeGreaterThan(15);
    expect(run("stay")[0]).toBeLessThan(40);
  });

  it("derinlemesine koşu: forvet ofsayt çizgisi boyunca çapraz koşar", () => {
    const frames = framesOf(
      [{ ...kickoff, side: "home", holder: 6 }, ...keepBall("home", [7, 6], [560, 600])],
      60,
    );
    // Eskiden forvet yuvasında ~2 m yana kayıyordu.
    for (const j of [9, 10]) {
      const ys = frames.filter((f) => f.t >= 20).map((f) => at(f, j)[1]!);
      expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(8);
    }
  });
});

describe("ikili mücadele (yalnızca görsel)", () => {
  /**
   * Top kapmada savunmacının topa uzaklığı (m): kapma anında ve topu kazanınca yaptığı ilk
   * hareketin anında. Halit isteği (2026-12-17): "oyuncu topu alınca doğru yere kayıyormuş gibi".
   */
  function tackleDistances() {
    const atTackle: number[] = [];
    const atNext: number[] = [];
    for (const seed of ["duel-1", "duel-2", "duel-3"]) {
      const r = simulateMatch(A, B, seed);
      const dist = (side: Side, id: string, t: number) => {
        const slot = r.lineups[side].findIndex((p) => p.playerId === id);
        const f = r.frames[Math.min(r.frames.length - 1, Math.round(t / 0.5))]!;
        return Math.hypot(f[side][2 * slot]! - f.ball[0], f[side][2 * slot + 1]! - f.ball[1]) / 10;
      };
      r.events.forEach((e, k) => {
        if (e.type !== "tackle" || !e.side || !e.playerId) return;
        atTackle.push(dist(e.side, e.playerId, e.t));
        const n = r.events[k + 1];
        if (n?.side === e.side && n.playerId === e.playerId) {
          atNext.push(
            Math.min(dist(e.side, e.playerId, n.t - 0.25), dist(e.side, e.playerId, n.t + 0.25)),
          );
        }
      });
    }
    const q = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.floor(p * a.length)]!;
    return { atTackle, atNext, q };
  }

  it("top kapan savunmacı topun yanında; topu kazanınca topa kaymadan oynar", () => {
    const { atTackle, atNext, q } = tackleDistances();
    expect(atTackle.length).toBeGreaterThan(100);
    // Önceden (motor 0.41.0) kapma anında medyan ~6 m, sonraki harekette en uzak %10 ~25 m idi:
    // savunmacı topun o anki yerine (pası atacak rakibe) koşuyor, pas gidince yanlış yönde kalıyordu.
    expect(q(atTackle, 0.5)).toBeLessThan(3.5);
    expect(q(atNext, 0.5)).toBeLessThan(1);
    expect(q(atNext, 0.9)).toBeLessThan(6);
  });
});

describe("gol sevinci ve santraya dönüş (yalnızca görsel)", () => {
  /**
   * Halit isteği (2026-12-17): golden santraya kadar (~80–90 maç sn) oyuncular donuk duruyordu.
   * Artık golü atan köşeye koşar, takım arkadaşları yanında toplanır; sonra herkes santra yerine
   * yürür, top ortaya gider ve santradan önce yerlerindedirler.
   */
  it("golden sonra oyuncular donmaz, golü atan sevinir, santrada herkes yerinde", () => {
    let goals = 0;
    // Sevinç kuralını tutmayan gol oranı 30 maçta ~%8 (0.48.0'da önce ve sonra aynı): her golde
    // değil, gollerin en az %80'inde beklenir; 3 maçta tek gol testi kırıyordu. 0.55.0'da 5 maçta
    // yalnızca 4 gol düştü (3/4): 10 maç (0.55.0'da 15/17).
    let celebrated = 0;
    let scored = 0;
    for (const seed of Array.from({ length: 10 }, (_, i) => `celebrate-${i + 1}`)) {
      const r = simulateMatch(A, B, seed);
      const F = r.frames as PositionFrame[];
      const at = (t: number) => F[Math.min(F.length - 1, Math.round(t / 0.5))]!;
      for (const g of r.events.filter((e) => e.type === "goal")) {
        const ko = r.events.find((e) => e.type === "kickoff" && e.t > g.t);
        if (!ko || ko.t - g.t < 60) continue;
        goals++;
        // Sevinç: golü atanın yanında (5 m) en az iki takım arkadaşı, köşe bayrağına 12 m'den yakın.
        const side = g.side as Side;
        const slot = r.lineups[side].findIndex((p) => p.playerId === g.playerId);
        const f = at(g.t + 18);
        if (slot >= 0) {
          const sx = f[side][2 * slot]! / 10;
          const sy = f[side][2 * slot + 1]! / 10;
          let near = 0;
          for (let s = 0; s < 11; s++) {
            if (s === slot) continue;
            if (Math.hypot(f[side][2 * s]! / 10 - sx, f[side][2 * s + 1]! / 10 - sy) < 5) near++;
          }
          scored++;
          if (near >= 2 && Math.min(sx, 105 - sx) < 12) celebrated++;
        }
        // Sevinçten santraya kadar her 10 sn'de sahada hareket var (eskiden 40–50 sn hiç yoktu).
        for (let t = g.t + 25; t + 10 < ko.t - 8; t += 10) {
          const a = at(t);
          const b = at(t + 10);
          let moved = 0;
          for (const s of ["home", "away"] as const) {
            for (let p = 0; p < 22; p += 2) {
              moved += Math.hypot(b[s][p]! - a[s][p]!, b[s][p + 1]! - a[s][p + 1]!) / 10;
            }
          }
          expect(moved).toBeGreaterThan(10);
        }
        // Top santradan önce orta noktada.
        const k = at(ko.t - 2);
        expect(Math.hypot(k.ball[0] - 525, k.ball[1] - 340)).toBeLessThan(20);
      }
    }
    expect(goals).toBeGreaterThan(2);
    expect(celebrated / scored).toBeGreaterThanOrEqual(0.8);
  });
});

describe("ölü topta bekleyenler (yalnızca görsel)", () => {
  /**
   * Halit isteği (2026-12-17, "2D'de başka ne kaldı"): golden, fauldan, karttan ve sakatlıktan sonra
   * yerine varan saha oyuncusu 30–60 sn hiç kıpırdamıyordu (oyuncu zamanının ~%1,8'i). Artık
   * yerinde hafifçe kıpırdanır.
   */
  it("saha oyuncuları 30 sn'den uzun donuk durmaz", () => {
    let frozen = 0;
    let all = 0;
    // 3 maçta oran şansa göre ~%0,3–0,9 oynuyordu (30 maçta %0,35); 6 maçın ortalaması.
    for (const seed of ["wander-1", "wander-2", "wander-3", "wander-4", "wander-5", "wander-6"]) {
      const r = simulateMatch(A, B, seed);
      const F = r.frames as PositionFrame[];
      for (const s of ["home", "away"] as const) {
        for (let p = 2; p < 22; p += 2) {
          let still = 0;
          for (let k = 1; k < F.length; k++) {
            // Kırmızı kart gören oyuncu orta çizgi hizasında kenarda bekler (sahada değil): sayılmaz.
            // Sayılırken tek kırmızı kart maçın oranını %2–4'e çıkarıyor, test maçların değiştiği
            // her motor sürümünde şansa takılıyordu (40 maçta oran önce ve sonra aynı: ~%0,4).
            if (F[k]![s][p + 1]! <= 5 && Math.abs(F[k]![s][p]! - 525) <= 80) {
              still = 0;
              continue;
            }
            all++;
            const d = Math.hypot(
              F[k]![s][p]! - F[k - 1]![s][p]!,
              F[k]![s][p + 1]! - F[k - 1]![s][p + 1]!,
            );
            still = d < 1 ? still + 1 : 0;
            if (still >= 60) frozen++;
          }
        }
      }
    }
    expect(frozen / all).toBeLessThan(0.006);
  });
});

describe("ortaya kafa (yalnızca görsel)", () => {
  /**
   * Halit isteği (2026-12-17): ortadan ya da uzun taçtan sonraki şutta top kafacıya uğramıyordu.
   * Duran toptan ortada şut, top havadayken çıkıyordu (şutun sonu aut / gol olunca gelen top
   * beklenmiyordu); açık oyunda erken inen top kafacının yanından yuvarlanıp geçiyordu.
   */
  it("ortadan sonraki şutta top vurana uğrar", () => {
    let n = 0;
    let met = 0;
    // 120 maçta oran %80 (0.56.0; 0.55.0'da %83). 6 maçta 33 orta var, sonuç şansa takılıyordu.
    for (let seed = 1; seed <= 24; seed++) {
      const r = simulateMatch(A, B, `header-${seed}`);
      const F = r.frames as PositionFrame[];
      r.events.forEach((e, k) => {
        const p = r.events[k - 1];
        if (e.type !== "shot" || !p || !e.playerId) return;
        if (p.type !== "cross" && p.type !== "longThrow") return;
        const s = e.side as Side;
        const slot = r.lineups[s].findIndex((x) => x.playerId === e.playerId);
        n++;
        let d = Infinity;
        const k0 = Math.floor(e.t / 0.5);
        for (let q = k0; q <= k0 + 8 && F[q]; q++) {
          const f = F[q]!;
          d = Math.min(
            d,
            Math.hypot(f[s][2 * slot]! - f.ball[0], f[s][2 * slot + 1]! - f.ball[1]) / 10,
          );
        }
        if (d < 3) met++;
      });
    }
    expect(n).toBeGreaterThan(20);
    expect(met / n).toBeGreaterThan(0.75);
  });
});
