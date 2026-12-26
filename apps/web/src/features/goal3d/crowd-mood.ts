import type { Side } from "@kagz/shared";
import { goalDanger, smooth } from "../match/crowd-tension";

/**
 * Tribünün havası (Burak, 2026-12-23): golde atan takımın taraftarı coşar, yiyeninki susup ellerini
 * başına götürür; ceza sahasına giren atakta oturanlar ayağa kalkar, herkes öne eğilir; başlar topu
 * izler. Yalnızca o anki durumdan hesaplanır. İkililer [ev sahibi, deplasman] taraftarıdır.
 */
export interface CrowdMood {
  /** Gerçek saniye: hareketler maçın hızlı akan saatine bağlı değildir. */
  time: number;
  cheer: [number, number];
  sad: [number, number];
  tense: [number, number];
  /** Topun sahadaki yeri (dünya x, z). */
  ball: [number, number];
}

/** Ev sahibi golü: uzun coşku; deplasman golü: küçük köşenin kısa sevinci (Burak, 2026-12-25). */
const JOY = { home: 14, away: 8 } as const;
/** Gol yiyen ev sahibi tribünü bu kadar süre oturup susar (sn). */
const GRIEF = { home: 22, away: 12 } as const;

/** Golden sonra coşku (0–1): hemen başlar, yavaşça söner. */
export function cheerAmount(age: number, side: Side = "home"): number {
  const end = JOY[side];
  return age < 0 || age > end ? 0 : Math.min(1, age / 0.3) * (1 - smooth(end / 3, end, age));
}

export function crowdMood(
  t: number,
  pace: number,
  cheerT: number | null,
  scorer: Side | null,
  ball: [number, number],
  live: boolean,
): CrowdMood {
  const age = cheerT === null ? -1 : (t - cheerT) / pace;
  const home = scorer !== "away";
  // Son beş dakikada ilk sevinç sönerken tribün yeniden ayağa kalkar.
  const side = home ? "home" : "away";
  const second =
    cheerT !== null && cheerT >= 85 * 60
      ? smooth(4, 6, age) * cheerAmount(age - 4, side) * 0.86
      : 0;
  const joy = Math.max(second, cheerAmount(age, side));
  const hurt = GRIEF[home ? "away" : "home"];
  const grief = age < 0.2 ? 0 : smooth(0.2, 1, age) * (1 - smooth(hurt - 5, hurt, age));
  // Kale önündeki top iki tarafı da ayağa kaldırır; golden sonraki duraklamada sakinleşirler.
  const danger = live && !(age >= 0 && age < 12) ? goalDanger(ball[0], ball[1]) : 0;
  return {
    time: t / pace,
    cheer: home ? [joy, 0] : [0, joy],
    sad: home ? [0, grief] : [grief, 0],
    tense: [danger, danger],
    ball,
  };
}
