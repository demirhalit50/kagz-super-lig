import { DEFAULT_TACTIC_OPTIONS, type TeamInstructions } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { FORMATION_SLOTS } from "./formations";
import { MODEL } from "./model";
import {
  NO_OPTIONS,
  aggressionCard,
  aggressionFoul,
  aggressionIntimidate,
  aggressionWin,
  buildUpLongBall,
  buildUpLongOdds,
  buildUpLongTarget,
  buildUpOdds,
  buildUpSecondBall,
  carefulBooked,
  crossOdds,
  finalThirdForward,
  finalThirdIntoBox,
  finalThirdWeights,
  focusLane,
  manBeatenChance,
  manMarkingOdds,
  onLossCounter,
  onLossCover,
  onLossOdds,
  openness,
  optionsDrain,
  optionsOf,
  pressBrokenChance,
  sideOdds,
  sideWeight,
  throughChance,
  throughOdds,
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
  workChance,
  workOdds,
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
      expect(buildUpSecondBall("mixed", 0, 4, s)).toBe(0);
      expect(tightGap(0, s)).toBe(1);
      expect(buildUpOdds("mixed", 0, 5, s)).toBe(1);
      expect(aggressionWin("normal", s)).toBe(1);
      expect(aggressionFoul("normal", s)).toBe(1);
      expect(aggressionCard("normal", s)).toBe(1);
      expect(optionsDrain(NO_OPTIONS, s)).toBe(1);
      // Paket 1.
      expect(onLossCounter("balanced", s)).toBe(1);
      expect(onLossCover("balanced", s)).toBe(1);
      expect(onLossOdds("balanced", { skill: 3, forward: true }, s)).toBe(1);
      expect(pressBrokenChance("balanced", s)).toBe(0);
      expect(crossOdds("mixed", 5, s)).toBe(1);
      expect(throughOdds("mixed", 5, s)).toBe(1);
      expect(throughChance("mixed", 5, s)).toBe(0);
      expect(workOdds("mixed", 1, s)).toBe(1);
      expect(workChance("mixed", s)).toBe(0);
    }
    expect(sideWeight("mixed", 0)).toBe(1);
    expect(buildUpLongBall("mixed", 0)).toBe(1);
    expect(focusLane("mixed")).toBeNull();
    expect(finalThirdWeights("mixed", 4, false)).toEqual({ cross: 1, shot: 1 });
    expect(finalThirdForward("mixed", 3)).toBe(0);
    expect(finalThirdIntoBox("mixed")).toBe(0);
  });

  it("taktik gücü 0 iken güce bağlı etkiler kapanır", () => {
    expect(transitionCounter("direct", 0)).toBe(1);
    expect(transitionPassOdds("hold", 1, 5, 0)).toBe(1);
    expect(manMarkingOdds("man", 5, 0)).toBe(1);
    expect(manBeatenChance("man", 0)).toBe(0);
    expect(trapQuality(18, 5, 0)).toBe(1);
    expect(sideOdds("center", 3, 1, 4, 0)).toBe(1);
    expect(buildUpLongOdds("long", 0, 5, 4, 0)).toBe(1);
    expect(buildUpSecondBall("long", 0, 4, 0)).toBe(0);
    expect(tightGap(0.5, 0)).toBe(1);
    expect(aggressionFoul("hard", 0)).toBe(1);
    expect(optionsDrain({ ...NO_OPTIONS, marking: "man", transition: "hold" }, 0)).toBe(1);
    expect([tightReceive(0), tightSuccess(0), tightDrain(0), tightVacate(0)]).toEqual([1, 1, 1, 1]);
    // Paket 1.
    expect(onLossCounter("regroup", 0)).toBe(1);
    expect(onLossCover("regroup", 0)).toBe(1);
    expect(onLossOdds("press", { skill: 4, forward: true }, 0)).toBe(1);
    expect(onLossOdds("regroup", { skill: 4, forward: false }, 0)).toBe(1);
    expect(pressBrokenChance("press", 0)).toBe(0);
    expect(optionsDrain({ ...NO_OPTIONS, onLoss: "press" }, 0)).toBe(1);
    expect(crossOdds("cross", 5, 0)).toBe(1);
    expect(throughOdds("throughBall", 5, 0)).toBe(1);
    expect(throughChance("throughBall", 5, 0)).toBe(0);
    expect(workOdds("workIntoBox", 1, 0)).toBe(1);
    expect(workChance("workIntoBox", 0)).toBe(0);
  });

  it("top kaybedince: hemen bas tekniği zayıf oyuncuyu ezer, iyi olan presten çıkar; yorar", () => {
    const press = (skill: number) => onLossOdds("press", { skill, forward: true }, 1);
    expect(press(6)).toBeLessThan(press(10));
    expect(press(10)).toBeLessThan(1);
    expect(press(16)).toBeGreaterThan(1);
    // Baskı altındaki oyuncu için pasın yönü fark etmez.
    expect(onLossOdds("press", { skill: 8, forward: false }, 1)).toBe(press(8));
    expect(pressBrokenChance("press", 1)).toBeGreaterThan(0);
    expect(pressBrokenChance("regroup", 1)).toBe(0);
    expect(optionsDrain({ ...NO_OPTIONS, onLoss: "press" }, 1)).toBeGreaterThan(1);
    expect(optionsDrain({ ...NO_OPTIONS, onLoss: "regroup" }, 1)).toBe(1);
  });

  it("top kaybedince: yerine dönen takıma kontra zorlaşır, ileri oynamak zorlaşır; rakip topa rahat sahip olur", () => {
    expect(onLossCounter("regroup", 1)).toBeLessThan(1);
    expect(onLossCounter("press", 1)).toBe(1);
    expect(onLossCover("regroup", 1)).toBeLessThan(1);
    expect(onLossCover("press", 1)).toBe(1);
    expect(onLossOdds("regroup", { skill: 10, forward: true }, 1)).toBeLessThan(1);
    expect(onLossOdds("regroup", { skill: 10, forward: false }, 1)).toBeGreaterThan(1);
    // Yerine dönen takım baskı yapmaz: rakibin tekniği fark etmez.
    expect(onLossOdds("regroup", { skill: 3, forward: false }, 1)).toBe(
      onLossOdds("regroup", { skill: 18, forward: false }, 1),
    );
  });

  it("son bölge: orta aç hava gücüne dayanır; yalnızca son üçte birde ortayı çoğaltır", () => {
    expect(finalThirdWeights("cross", 2, false)).toEqual({ cross: 1, shot: 1 });
    expect(finalThirdWeights("cross", 3, false).cross).toBeGreaterThan(1);
    expect(finalThirdWeights("cross", 4, false).cross).toBeGreaterThan(1);
    expect(crossOdds("cross", 3, 1)).toBeGreaterThan(1);
    expect(crossOdds("cross", 0, 1)).toBeLessThan(1);
    expect(crossOdds("cross", -3, 1)).toBeLessThan(crossOdds("cross", 0, 1));
  });

  it("son bölge: araya pas yüksek hatta tutar ve forveti boşa çıkarır, derin blokta kaybolur", () => {
    expect(finalThirdForward("throughBall", 3)).toBeGreaterThan(0);
    expect(finalThirdForward("throughBall", 2)).toBe(0);
    expect(throughOdds("throughBall", 5, 1)).toBeGreaterThan(1);
    expect(throughOdds("throughBall", 3, 1)).toBeLessThan(1);
    expect(throughOdds("throughBall", 1, 1)).toBeLessThan(throughOdds("throughBall", 3, 1));
    expect(throughChance("throughBall", 5, 1)).toBeGreaterThan(throughChance("throughBall", 3, 1));
    expect(throughChance("throughBall", 1, 1)).toBeLessThan(throughChance("throughBall", 3, 1));
    expect(throughChance("throughBall", 1, 1)).toBeGreaterThanOrEqual(0);
  });

  it("son bölge: ceza sahasına giren takım uzaktan şut ve ortayı azaltır; geniş savunmada işler, darda tıkanır", () => {
    const outside = finalThirdWeights("workIntoBox", 3, false);
    expect(outside.shot).toBeLessThan(1);
    expect(outside.cross).toBeLessThan(1);
    // Ceza sahasının içinde şut kısılmaz.
    expect(finalThirdWeights("workIntoBox", 4, true).shot).toBe(1);
    expect(finalThirdIntoBox("workIntoBox")).toBeGreaterThan(0);
    expect(finalThirdForward("workIntoBox", 3)).toBeGreaterThan(0);
    expect(workOdds("workIntoBox", 5, 1)).toBeGreaterThan(1);
    expect(workOdds("workIntoBox", 3, 1)).toBeLessThan(1);
    expect(workOdds("workIntoBox", 1, 1)).toBeLessThan(workOdds("workIntoBox", 3, 1));
    expect(workChance("workIntoBox", 1)).toBeGreaterThan(0);
  });

  it("top kazanınca: hemen ileri kontrayı artırır ama aceleyle oynar; topu tut tersini yapar", () => {
    expect(transitionCounter("direct", 1)).toBeGreaterThan(1);
    expect(transitionCounter("hold", 1)).toBeLessThan(1);
    expect(transitionForward("direct", 1)).toBeGreaterThan(0);
    expect(transitionForward("hold", 1)).toBeLessThan(0);
    expect(transitionPassOdds("direct", 2, 3, 1)).toBeLessThan(1);
    // Hemen ileri: açık (hücumcu, yüksek hatlı) rakibe karşı acele daha az, kapalıya karşı daha
    // çok top kaybettirir; dengeli rakipte açıklık 0.
    expect(openness(3, 3)).toBe(0);
    expect(openness(5, 5)).toBe(1);
    expect(openness(1, 1)).toBe(-1);
    expect(transitionPassOdds("direct", 2, 3, 1, 0)).toBe(transitionPassOdds("direct", 2, 3, 1));
    expect(transitionPassOdds("direct", 2, 3, 1, 1)).toBeGreaterThan(
      transitionPassOdds("direct", 2, 3, 1, 0),
    );
    expect(transitionPassOdds("direct", 2, 3, 1, -1)).toBeLessThan(
      transitionPassOdds("direct", 2, 3, 1, 0),
    );
    expect(transitionPassOdds("direct", 2, 3, 1, 1)).toBeLessThanOrEqual(1);
    // Açıklık yalnızca hemen ileriyi etkiler.
    expect(transitionPassOdds("balanced", 2, 3, 1, 1)).toBe(1);
    expect(transitionPassOdds("hold", 2, 3, 1, 1)).toBe(transitionPassOdds("hold", 2, 3, 1, -1));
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
    // Ölçü okumanın o banttaki referans düzeyidir (hücumun 3. bandı savunanın 1. bandı, 4. bandı
    // kendi ceza sahası): ortalama savunmaya karşı yalnız bırakma etkisizdir, kanatta yalnızca
    // sayısal üstünlük kalır; biraz zayıfı kazandırır, biraz güçlüsü kaybettirir.
    const level = MODEL.defence.level;
    const neutral = sideOdds("left", 3, 0, level[1], 1);
    expect(neutral).toBeGreaterThan(1);
    expect(sideOdds("left", 4, 0, level[0], 1)).toBeCloseTo(neutral, 12);
    expect(sideOdds("left", 2, 0, level[2], 1)).toBeCloseTo(neutral, 12);
    expect(sideOdds("left", 3, 0, level[1] - 1, 1)).toBeGreaterThan(neutral);
    expect(sideOdds("left", 3, 0, level[1] + 1, 1)).toBeLessThan(neutral);
  });

  it("oyun kurulumu: kısa kurulum prese göre, uzun kurulum yalnızca kendi ceza sahasında", () => {
    expect(buildUpLongBall("short", 0)).toBeLessThan(1);
    expect(buildUpLongBall("long", 0)).toBeGreaterThan(1);
    expect(buildUpLongBall("long", 2)).toBe(1);
    expect(buildUpOdds("short", 0, 1, 1)).toBeGreaterThan(1);
    expect(buildUpOdds("short", 0, 1, 1)).toBeGreaterThan(buildUpOdds("short", 0, 3, 1));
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

  it("uzun kurulumun bedeli: ikinci top havada güçlü stoperlere karşı daha sık rakibe düşer", () => {
    // Hava gücü eşitken taban olasılık; yalnızca kendi savunma üçlüsünden atılan topta.
    expect(buildUpSecondBall("long", 0, 0, 1)).toBeCloseTo(MODEL.options.buildSecondBall, 12);
    expect(buildUpSecondBall("long", 1, 0, 1)).toBeCloseTo(MODEL.options.buildSecondBall, 12);
    expect(buildUpSecondBall("long", 2, 0, 1)).toBe(0);
    expect(buildUpSecondBall("short", 0, 4, 1)).toBe(0);
    // Savunmacıların hava üstünlüğü artırır, kafası iyi forvetler azaltır; olasılık 0–1 arasında kalır.
    const even = buildUpSecondBall("long", 0, 0, 1);
    expect(buildUpSecondBall("long", 0, 4, 1)).toBeGreaterThan(even + 0.15);
    expect(buildUpSecondBall("long", 0, -4, 1)).toBeLessThan(even - 0.15);
    for (const edge of [-12, 12]) {
      for (const strength of [1, 3]) {
        const chance = buildUpSecondBall("long", 0, edge, strength);
        expect(chance).toBeGreaterThanOrEqual(0);
        expect(chance).toBeLessThanOrEqual(1);
      }
    }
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

describe("sertlik: GAME_DESIGN tablosundaki iki kural", () => {
  const pivot = MODEL.pivot.outfield;

  it("sert: teknik rakip yıldırılır (ortalama üstü teknikte ek etki, altında yok)", () => {
    expect(aggressionIntimidate("hard", pivot, 1)).toBe(1);
    expect(aggressionIntimidate("hard", pivot - 4, 1)).toBe(1);
    expect(aggressionIntimidate("hard", pivot + 2, 1)).toBeGreaterThan(1);
    expect(aggressionIntimidate("hard", pivot + 6, 1)).toBeGreaterThan(
      aggressionIntimidate("hard", pivot + 2, 1),
    );
    // Yalnızca sert oynayan takımda; taktik gücü 0 iken kapalı.
    expect(aggressionIntimidate("normal", pivot + 6, 1)).toBe(1);
    expect(aggressionIntimidate("careful", pivot + 6, 1)).toBe(1);
    expect(aggressionIntimidate("hard", pivot + 6, 0)).toBe(1);
  });

  it("dikkatli: kartı olan oyuncunun kart olasılığı sıfırlanır", () => {
    expect(carefulBooked("careful", 1)).toBe(0);
    expect(carefulBooked("careful", 0)).toBe(1);
    expect(carefulBooked("normal", 1)).toBe(1);
    expect(carefulBooked("hard", 1)).toBe(1);
  });

  it("dikkatli takımda kimse ikinci sarıyı görmez; normal takımda görülür", () => {
    // Kartlar çoğaltılır (derbi çarpanı gibi) ki ikinci sarı sık görülsün.
    const n = 60;
    const cfg = { ...OFF, cardMultiplier: 4 };
    const secondYellows = (home: EngineTeam) => {
      let total = 0;
      for (let i = 0; i < n; i++) {
        const r = simulateMatch(home, B, `opt:ikinci-sari:${i}`, cfg);
        const seen = new Map<string, number>();
        for (const e of r.events) {
          if (e.side !== "home" || e.type !== "yellowCard" || !e.playerId) continue;
          seen.set(e.playerId, (seen.get(e.playerId) ?? 0) + 1);
        }
        total += [...seen.values()].filter((v) => v > 1).length;
      }
      return total;
    };
    expect(secondYellows(A)).toBeGreaterThan(0);
    expect(secondYellows(withIns(A, { aggression: "careful" }))).toBe(0);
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

  it("uzun kurulumun bedeli: kaybedilen uzun topta rakip, stoperleri havada güçlüyse atağa daha çok orta sahadan başlar", () => {
    const n = 30;
    const slots = FORMATION_SLOTS[B.tactic.formation];
    /** Deplasmanın savunma hattının kafa vuruşu ve gücü `delta` kadar kayar. */
    const aerialDefence = (delta: number): EngineTeam => {
      const ids = new Set(
        B.tactic.lineup
          .filter((s) => slots[s.slot]!.position !== "GK" && slots[s.slot]!.x < 0.3)
          .map((s) => s.playerId),
      );
      const move = (v: number) => Math.max(1, Math.min(20, v + delta));
      return {
        ...B,
        players: B.players.map((p) =>
          ids.has(p.id)
            ? {
                ...p,
                attributes: {
                  ...p.attributes,
                  technical: {
                    ...p.attributes.technical,
                    heading: move(p.attributes.technical.heading),
                  },
                  physical: {
                    ...p.attributes.physical,
                    strength: move(p.attributes.physical.strength),
                  },
                },
              }
            : p,
        ),
      };
    };
    /**
     * Ev sahibinin kendi üçlüsünden atıp kaybettiği uzun toplardan (hedefsiz `longBall`, ardından
     * rakibin `interception`'ı) sonra deplasmanın ilk aksiyonu orta üçlüde mi? (Çıktı bölgesinin
     * üçlüsü: `zone % 3`; ev sahibinin kendi üçlüsü 0, orta 1.)
     */
    const fromMidfield = (rs: MatchResult[]) => {
      let lost = 0;
      let midfield = 0;
      for (const r of rs) {
        r.events.forEach((e, i) => {
          const won = r.events[i + 1];
          const next = r.events[i + 2];
          if (e.type !== "longBall" || e.side !== "home" || e.targetPlayerId !== null) return;
          if (e.zone === null || e.zone % 3 !== 0) return;
          if (won?.type !== "interception" || next?.side !== "away" || next.zone === null) return;
          lost++;
          if (next.zone % 3 === 1) midfield++;
        });
      }
      return midfield / lost;
    };
    const long = withIns(A, { buildUp: "long" });
    const strong = fromMidfield(play(long, aerialDefence(4), "ikinci", n));
    const weak = fromMidfield(play(long, aerialDefence(-4), "ikinci", n));
    expect(strong).toBeGreaterThan(weak + 0.15);
    // Uzun kurulum seçmeyen takımın maçında kural yoktur: maç birebir aynı kalır (rastgele akış değişmez).
    const mixed = play(A, aerialDefence(4), "ikinci", 3).map(outcome);
    const again = play(A, aerialDefence(4), "ikinci", 3).map(outcome);
    expect(again).toEqual(mixed);
  });

  it("ofsayt tuzağı: tuzak kuran takım rakibi normalden çok daha sık ofsayta düşürür", () => {
    const n = 25;
    /** Ev sahibinin ofsayta düşme sayısı (tuzağı deplasman kurar). */
    const offsides = (rs: MatchResult[]) =>
      count(rs, (e) => e.type === "offside" && e.side === "home");
    // Tuzak yokken de ofsayt olur (GAME_DESIGN › Ofsayt), ama seyrek.
    const plain = offsides(play(A, B, "tuzak", n));
    expect(plain).toBeLessThan(n * 4);
    const trapped = offsides(
      play(A, withIns(B, { offsideTrap: true, defensiveLine: 5 }), "tuzak", n),
    );
    expect(trapped).toBeGreaterThan(plain * 2);
    expect(trapped).toBeGreaterThan(n * 3);
  });

  it("adam adama yorar, topu tutmak dinlendirir (maç sonu kondisyonu)", () => {
    // Saha oyuncularının ortancası, 6 maçın ortalaması: sakatlanan oyuncunun kondisyonu ayrıca
    // düşer, maçın süresi de eklenen süreyle 1–2 dakika oynar.
    const end = (team: EngineTeam) => {
      let sum = 0;
      for (let i = 0; i < 6; i++) {
        const r = simulateMatch(team, B, `opt:kondisyon:${i}`, OFF);
        const values = r.lineups.home
          .slice(1)
          .map((p) => r.finalCondition.home[p.playerId]!)
          .sort((a, b) => a - b);
        sum += (values[4]! + values[5]!) / 2;
      }
      return sum / 6;
    };
    const base = end(A);
    expect(end(withIns(A, { marking: "man" }))).toBeLessThan(base);
    expect(end(withIns(A, { transition: "hold" }))).toBeGreaterThan(base);
    expect(end(withIns(A, { onLoss: "press" }))).toBeLessThan(base);
  });

  it("son bölge: orta açan takım daha çok, ceza sahasına giren daha az orta yapar ve uzaktan şut çeker", () => {
    // 160 maçta oranlar ±0,03 oynar (800 maçta: orta ×1,26 / ×0,87, uzaktan şut ×0,86);
    // 0.67.0'da uzaktan şut eşiğin hemen üstünde kalabildi (×0,957): örneklem 480 maç.
    const n = 480;
    const crosses = (rs: MatchResult[]) =>
      count(rs, (e) => e.side === "home" && e.type === "cross") / n;
    // Ev sahibinin kanat bölgelerinden (ceza sahası dışı) şutları; çıktı bölgesi 5 merkezdir.
    const longShots = (rs: MatchResult[]) =>
      count(rs, (e) => e.side === "home" && e.type === "shot" && e.zone !== 5) / n;
    const mixed = play(A, B, "son-bolge", n);
    const cross = play(withIns(A, { finalThird: "cross" }), B, "son-bolge", n);
    const work = play(withIns(A, { finalThird: "workIntoBox" }), B, "son-bolge", n);
    expect(crosses(cross)).toBeGreaterThan(crosses(mixed) * 1.12);
    expect(crosses(work)).toBeLessThan(crosses(mixed) * 0.92);
    expect(longShots(work)).toBeLessThan(longShots(mixed) * 0.95);
  });

  it("top kaybedince: hemen basan takım tekniği zayıf rakipten daha çok top kapar", () => {
    // Etki ~%3,5 (0.55.0'da 200 maçta 1,036); 50 maçta gürültü payı eşiğe değiyordu (1,0197).
    const n = 100;
    // Rakibin (deplasman) topla yaptığı her şeyi zorlaştırmak için tekniği düşürülür.
    const weak: EngineTeam = {
      ...B,
      players: B.players.map((p) => ({
        ...p,
        attributes: {
          ...p.attributes,
          technical: {
            ...p.attributes.technical,
            passing: Math.max(1, p.attributes.technical.passing - 4),
            firstTouch: Math.max(1, p.attributes.technical.firstTouch - 4),
            dribbling: Math.max(1, p.attributes.technical.dribbling - 4),
          },
        },
      })),
    };
    const regains = (rs: MatchResult[]) =>
      count(rs, (e) => e.side === "home" && (e.type === "tackle" || e.type === "interception")) / n;
    const base = regains(play(A, weak, "bas", n));
    const press = regains(play(withIns(A, { onLoss: "press" }), weak, "bas", n));
    expect(press).toBeGreaterThan(base * 1.02);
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
    const tuned = withIns(A, {
      transition: "direct",
      marking: "man",
      aggression: "hard",
      onLoss: "press",
    });
    const marked: EngineTeam = {
      ...tuned,
      tactic: { ...tuned.tactic, tightMarking: B.tactic.lineup[9]!.playerId },
    };
    for (let i = 0; i < 4; i++) {
      const seed = `opt:sifir:${i}`;
      const rival = withIns(B, { offsideTrap: true, onLoss: "regroup" });
      expect(outcome(simulateMatch(marked, rival, seed, zero))).toEqual(
        outcome(simulateMatch(A, B, seed, zero)),
      );
    }
  });
});
