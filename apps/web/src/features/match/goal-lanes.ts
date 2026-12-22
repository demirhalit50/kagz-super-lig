/** Dakika çizgisindeki gol etiketlerinin yerleşimi: çakışan ad bir üst sıraya çıkar. */
export interface GoalLabel {
  /** Çizgideki yeri (0–1). */
  at: number;
  text: string;
}

export interface PlacedLabel {
  /** Etiketin ortası (px); çizginin iki ucundan taşmaz. */
  x: number;
  /** 0: çizgiye en yakın sıra. */
  lane: number;
}

const GAP = 8;

/** 11 px yarı kalın yazının yaklaşık genişliği; ölçmeden, her cihazda aynı sonuç. */
export const labelWidth = (text: string) => text.length * 6.6 + 4;

export function placeGoalLabels(labels: GoalLabel[], width: number): PlacedLabel[] {
  const laneEnds: number[] = [];
  const placed: PlacedLabel[] = [];
  const order = labels.map((_, i) => i).sort((a, b) => labels[a]!.at - labels[b]!.at);
  for (const i of order) {
    const { at, text } = labels[i]!;
    const half = Math.min(width, labelWidth(text)) / 2;
    const x = Math.max(half, Math.min(width - half, at * width));
    let lane = laneEnds.findIndex((end) => x - half >= end + GAP);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = x + half;
    placed[i] = { x, lane };
  }
  return placed;
}
