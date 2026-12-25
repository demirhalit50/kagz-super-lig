import { HARD_SHOT_KMH, type ShotReading } from "@kagz/shared";
import { useEffect, useRef, useState } from "react";
import { MAX_CUE_STEP } from "@/lib/audio/cues";

/** Şut hızı şeridinin sahada kalma süresi (gerçek zaman, ms). */
export const SHOT_STRIP_MS = 3000;

/** Şeritte gösterilen şutlar: her gol ve sert kurtarış. */
export const showsStrip = (r: ShotReading) =>
  r.outcome === "goal" || (r.kmh !== null && r.kmh >= HARD_SHOT_KMH);

/**
 * Yeni açılan golün ya da sert kurtarışın şut hızı (GAME_DESIGN › Şut hızı). Sonuç olayı açılmadan
 * hiçbir şey vermez (golü önceden belli etmez). Golde süre, gol kartı kalkınca başlar. Olay
 * anlarıyla aynı kural (`useStageMoment`): duraklatılmışken ve zaman çubuğuyla atlanınca çıkmaz,
 * atlama açık şeridi kapatır.
 */
export function useShotStrip(
  readings: ReadonlyMap<number, ShotReading>,
  seqAt: (index: number) => number | undefined,
  count: number,
  playing: boolean,
  goalHold: boolean,
  seekKey = 0,
): ShotReading | null {
  const [strip, setStrip] = useState<ShotReading | null>(null);
  const prev = useRef<number | null>(null);
  const lastSeek = useRef(seekKey);
  const latest = useRef({ readings, seqAt });
  latest.current = { readings, seqAt };

  useEffect(() => {
    const sought = lastSeek.current !== seekKey;
    const from = sought ? null : prev.current;
    lastSeek.current = seekKey;
    prev.current = count;
    if (sought || (from !== null && count < from)) {
      setStrip(null);
      return;
    }
    if (!playing || from === null || count === from || count - from > MAX_CUE_STEP) return;
    for (let i = count - 1; i >= from; i--) {
      const seq = latest.current.seqAt(i);
      const r = seq === undefined ? undefined : latest.current.readings.get(seq);
      if (r && showsStrip(r)) {
        setStrip(r);
        return;
      }
    }
  }, [count, playing, seekKey]);

  useEffect(() => {
    if (!strip || goalHold) return;
    const id = window.setTimeout(() => setStrip(null), SHOT_STRIP_MS);
    return () => window.clearTimeout(id);
  }, [strip, goalHold]);

  return goalHold ? null : strip;
}
