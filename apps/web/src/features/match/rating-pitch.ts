import type { Side } from "@kagz/shared";

/**
 * Puan sahası (maç raporu › Oyuncular): ilk 11 mevkilerine göre çizgilere dizilir. Ev sahibi alt
 * yarıda yukarı, deplasman üst yarıda aşağı hücum eder. Koordinatlar sahanın yüzdesidir.
 */
const LINE: Record<string, number> = {
  GK: 0,
  LB: 1,
  CB: 1,
  RB: 1,
  LWB: 1,
  RWB: 1,
  DM: 2,
  LM: 3,
  CM: 3,
  RM: 3,
  AM: 4,
  LW: 4,
  RW: 4,
  ST: 5,
  CF: 5,
};
/** Çizginin kendi kalesinden uzaklığı (0 = kaleci, 88 = orta çizgiye yakın forvet). */
const DEPTH = [0, 27, 41, 54, 70, 90];
const SIDE: Record<string, number> = { LB: 0, LWB: 0, LM: 0, LW: 0, RB: 2, RWB: 2, RM: 2, RW: 2 };

export interface PitchSpot {
  x: number;
  y: number;
}

export function ratingPitchSpots(
  players: readonly { slot: number; position: string }[],
  side: Side,
): Map<number, PitchSpot> {
  const lines = new Map<number, { slot: number; position: string }[]>();
  for (const p of players) {
    const line = LINE[p.position] ?? 3;
    lines.set(line, [...(lines.get(line) ?? []), p]);
  }
  const out = new Map<number, PitchSpot>();
  for (const [line, list] of lines) {
    const sorted = [...list].sort(
      (a, b) => (SIDE[a.position] ?? 1) - (SIDE[b.position] ?? 1) || a.slot - b.slot,
    );
    const depth = DEPTH[line]!;
    sorted.forEach((p, i) => {
      const across = 10 + ((i + 1) / (sorted.length + 1)) * 80;
      // Ev sahibi aşağıdan yukarı (kendi kalesi altta), deplasman yukarıdan aşağı.
      out.set(
        p.slot,
        side === "home"
          ? { x: across, y: 94 - depth * 0.43 }
          : { x: 100 - across, y: 6 + depth * 0.43 },
      );
    });
  }
  return out;
}
