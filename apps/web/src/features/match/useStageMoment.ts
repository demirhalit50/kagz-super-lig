import type { MatchEvent, MatchLineups } from "@kagz/shared";
import { useEffect, useRef, useState } from "react";
import { MAX_CUE_STEP } from "@/lib/audio/cues";
import { MOMENT_MS, momentBetween, type StageMoment } from "./moments";

/**
 * Maç akarken yeni açılan olaylardan sahadaki kısa anı (kart, penaltı, sakatlık, direk, oyuncu
 * değişikliği) verir; `MOMENT_MS` sonra kendiliğinden kalkar. Olay sesleriyle aynı kural
 * (`useEventCues`): duraklatılmışken ve zaman çubuğuyla atlanınca an gösterilmez.
 */
export function useStageMoment(
  events: readonly MatchEvent[],
  count: number,
  playing: boolean,
  lineups: MatchLineups | null,
  seekKey = 0,
): StageMoment | null {
  const [moment, setMoment] = useState<StageMoment | null>(null);
  const prev = useRef<number | null>(null);
  const lastSeek = useRef(seekKey);
  const lineupsRef = useRef(lineups);
  lineupsRef.current = lineups;

  useEffect(() => {
    const sought = lastSeek.current !== seekKey;
    const from = sought ? null : prev.current;
    lastSeek.current = seekKey;
    prev.current = count;
    if (sought) {
      setMoment(null);
      return;
    }
    if (!playing || from === null || count <= from || count - from > MAX_CUE_STEP) return;
    const next = momentBetween(events, from, count, lineupsRef.current);
    if (next) setMoment(next);
  }, [events, count, playing, seekKey]);

  useEffect(() => {
    if (!moment) return;
    const id = window.setTimeout(() => setMoment(null), MOMENT_MS);
    return () => window.clearTimeout(id);
  }, [moment]);

  return moment;
}
