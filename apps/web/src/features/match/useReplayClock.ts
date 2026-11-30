import { useCallback, useEffect, useRef, useState } from "react";
import { BASE_PLAYBACK_RATE, type Speed } from "./replay";

/** Maç tekrarı saati: requestAnimationFrame ile maç zamanını ilerletir. */
export function useReplayClock(duration: number) {
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);
  const last = useRef<number | null>(null);

  useEffect(() => {
    if (!playing) {
      last.current = null;
      return;
    }
    let raf = 0;
    const tick = (now: number) => {
      const prev = last.current ?? now;
      last.current = now;
      const dt = (now - prev) / 1000;
      setT((cur) => {
        const next = Math.min(duration, cur + dt * BASE_PLAYBACK_RATE * speed);
        if (next >= duration) setPlaying(false);
        return next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, duration]);

  const toggle = useCallback(() => {
    setT((cur) => (cur >= duration ? 0 : cur));
    setPlaying((p) => !p);
  }, [duration]);

  const jumpToEnd = useCallback(() => {
    setPlaying(false);
    setT(duration);
  }, [duration]);

  return { t, setT, playing, toggle, speed, setSpeed, jumpToEnd };
}
