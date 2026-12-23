import type { Side } from "@kagz/shared";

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

const JOY = 9;
const GRIEF = 12;
const smooth = (a: number, b: number, v: number) => {
  const u = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** Golden sonra coşku (0–1): hemen başlar, yavaşça söner. */
export function cheerAmount(age: number): number {
  return age < 0 || age > JOY ? 0 : Math.min(1, age / 0.3) * (1 - smooth(3, JOY, age));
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
  const joy = cheerAmount(age);
  const grief = age < 0.2 ? 0 : smooth(0.2, 1, age) * (1 - smooth(GRIEF - 4, GRIEF, age));
  const home = scorer !== "away";
  // Kale önündeki top iki tarafı da ayağa kaldırır; golden sonraki duraklamada sakinleşirler.
  const danger =
    live && !(age >= 0 && age < GRIEF)
      ? smooth(33, 42, Math.abs(ball[0])) * (1 - smooth(13, 21, Math.abs(ball[1])))
      : 0;
  return {
    time: t / pace,
    cheer: home ? [joy, 0] : [0, joy],
    sad: home ? [0, grief] : [grief, 0],
    tense: [danger, danger],
    ball,
  };
}
