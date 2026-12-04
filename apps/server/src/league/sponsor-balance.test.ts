import { Rng } from "@kagz/engine";
import { describe, expect, it } from "vitest";
import { formPoints, ticketIncome, type Result } from "../domain/tickets";
import { SETTINGS } from "../settings/defaults";
import { sponsorOffers, strengthRanks } from "./sponsor";

/**
 * Sponsorun gelir farkına etkisi (GAME_DESIGN › Stadyum ve ekonomi: lider ile sonuncunun yıllık
 * geliri yaklaşık 1,5 katı geçmez; Sponsor › TODO(design): "Hamıbıra 20 sezonluk simülasyonla
 * doğrular"). Basit bir lig modeli: 12 kulüp, çift devre, sonuç güç farkından (beraberlik ~%26),
 * gelir varsayılan ayarlardan (ortak gelir, bilet, performans primi, sponsor). Transfer satışı yok.
 *
 * En kötü durum ölçülür: her kulüp hedefli teklifi seçer (en büyük fark: tutan 1,8 M €, tutmayan
 * 400 bin €). Güçlü kulübün hedefi yüksek olduğu için prim çoğunlukla güçlüye gitmez.
 */

const CLUBS = 12;
const SEASONS = 20;
const LEAGUES = 10;

const rules = {
  share: SETTINGS["economy.leagueSharePerClub"].default,
  win: SETTINGS["economy.winBonus"].default,
  draw: SETTINGS["economy.drawBonus"].default,
  tickets: SETTINGS["economy.tickets"].default,
  sponsor: SETTINGS["economy.sponsor"].default,
};

/** Çift devreli fikstür (çember yöntemi): her tur [ev, deplasman] çiftleri. */
function schedule(n: number): [number, number][][] {
  const ids = Array.from({ length: n }, (_, i) => i);
  const rounds: [number, number][][] = [];
  for (let r = 0; r < n - 1; r++) {
    const round: [number, number][] = [];
    for (let i = 0; i < n / 2; i++) {
      const a = ids[i]!;
      const b = ids[n - 1 - i]!;
      round.push(r % 2 === 0 ? [a, b] : [b, a]);
    }
    rounds.push(round);
    ids.splice(1, 0, ids.pop()!);
  }
  return [...rounds, ...rounds.map((round) => round.map(([h, a]) => [a, h] as [number, number]))];
}

interface SeasonIncome {
  /** Sponsorlu yıllık gelir, kulüp sırasıyla. */
  withSponsor: number[];
  withoutSponsor: number[];
  /** Puan tablosu sırası (1 = lider). */
  position: number[];
}

function playSeason(rng: Rng, strength: readonly number[]): SeasonIncome {
  const ids = strength.map((_, i) => String(i));
  const ranks = strengthRanks(ids, new Map(ids.map((id, i) => [id, strength[i]!])), () => null);
  const points = new Array<number>(CLUBS).fill(0);
  const goalDiff = new Array<number>(CLUBS).fill(0);
  const results: Result[][] = strength.map(() => []);
  const income = new Array<number>(CLUBS).fill(rules.share);
  const table = () =>
    ids
      .map((_, i) => i)
      .sort((a, b) => points[b]! - points[a]! || goalDiff[b]! - goalDiff[a]! || a - b);

  for (const [round, games] of schedule(CLUBS).entries()) {
    const order = table();
    for (const [home, away] of games) {
      const rank = round === 0 ? null : order.indexOf(away) + 1;
      income[home]! += ticketIncome(formPoints(results[home]!), rank, CLUBS, rules.tickets);
      const d = strength[home]! - strength[away]! + 1.5;
      const pDraw = 0.26;
      const pHome = (1 - pDraw) / (1 + Math.exp(-d / 5));
      const roll = rng.next();
      const outcome = roll < pHome ? "H" : roll < pHome + pDraw ? "D" : "A";
      if (outcome === "D") {
        points[home]! += 1;
        points[away]! += 1;
        results[home]!.push("D");
        results[away]!.push("D");
        income[home]! += rules.draw;
        income[away]! += rules.draw;
      } else {
        const [w, l] = outcome === "H" ? [home, away] : [away, home];
        points[w]! += 3;
        goalDiff[w]! += 1;
        goalDiff[l]! -= 1;
        results[w]!.push("W");
        results[l]!.push("L");
        income[w]! += rules.win;
      }
    }
  }
  const final = table();
  const position = ids.map((_, i) => final.indexOf(i) + 1);
  const withSponsor = income.map((value, i) => {
    const offer = sponsorOffers(rules.sponsor, ["a", "b", "c"], ranks.get(String(i))!)[1]!;
    const met = position[i]! <= offer.target!.topN;
    return value + offer.upfront + (met ? offer.bonus : 0);
  });
  return { withSponsor, withoutSponsor: income, position };
}

describe("sponsor ve gelir farkı (20 sezon)", () => {
  it("en kötü durumda bile lider ile sonuncunun geliri ~1,5 katı geçmez", () => {
    const rng = new Rng("kagz-sponsor-balance");
    const ratios = { with: [] as number[], without: [] as number[] };
    let bonusToStrongest = 0;
    let bonusToWeakest = 0;
    for (let league = 0; league < LEAGUES; league++) {
      // Kulüplerin gücü: ortalama 64, kulüpler arası fark sezondan sezona biraz değişir.
      let strength = Array.from({ length: CLUBS }, () => rng.normal(64, 4));
      for (let season = 0; season < SEASONS; season++) {
        const result = playSeason(rng, strength);
        const leader = result.position.indexOf(1);
        const last = result.position.indexOf(CLUBS);
        ratios.with.push(result.withSponsor[leader]! / result.withSponsor[last]!);
        ratios.without.push(result.withoutSponsor[leader]! / result.withoutSponsor[last]!);
        const sponsor = result.withSponsor.map((v, i) => v - result.withoutSponsor[i]!);
        const byStrength = strength.map((s, i) => [s, i] as const).sort((a, b) => b[0] - a[0]);
        bonusToStrongest += sponsor[byStrength[0]![1]]!;
        bonusToWeakest += sponsor[byStrength[CLUBS - 1]![1]]!;
        strength = strength.map((s) => s + rng.normal(0, 1));
      }
    }
    const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
    // Ölçüm (varsayılan ayarlarla, 200 sezon): sponsorsuz ortalama 1,25; en kötü durumda sponsorlu
    // 1,39 (tek sezonda en çok 1,54). En güçlü ve en zayıf kulübün sponsor geliri neredeyse eşit.
    expect(mean(ratios.without)).toBeLessThan(1.35);
    expect(mean(ratios.with)).toBeLessThanOrEqual(1.5);
    // Kartopu yok: en güçlü kulüp sponsordan en zayıftan çok daha fazla almaz.
    expect(bonusToStrongest / bonusToWeakest).toBeLessThan(1.5);
  });
});
