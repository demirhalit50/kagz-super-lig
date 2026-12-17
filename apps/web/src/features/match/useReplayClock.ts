import { useCallback, useEffect, useRef, useState } from "react";
import { BASE_PLAYBACK_RATE, GOAL_PAUSE_MS, type Speed } from "./replay";

/**
 * t anından `next`e ilerlerken aradan geçilen ilk gol saati (cur < g <= next). Yoksa null.
 * Gol duraklaması bunu kullanır: oynatma golde durur, sonra devam eder.
 */
export function firstGoalCrossed(goals: number[], cur: number, next: number): number | null {
  for (const g of goals) if (g > cur && g <= next) return g;
  return null;
}

/**
 * Maç tekrarı saati: requestAnimationFrame ile maç zamanını ilerletir.
 * Oynatma sırasında bir gol anına gelince GOAL_PAUSE_MS kadar durur (`goalHold` true olur).
 * Kullanıcı zaman çubuğuyla atladığında duraklama olmaz.
 */
export function useReplayClock(duration: number, goals: number[] = [], startAt = 0) {
  const [t, setTState] = useState(() => Math.min(Math.max(0, startAt), duration));
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);
  const [goalHold, setGoalHold] = useState(false);
  /** Kullanıcı saati her değiştirdiğinde artar: aradaki olaylar seslendirilmez. */
  const [seekKey, setSeekKey] = useState(0);
  const tRef = useRef(Math.min(Math.max(0, startAt), duration));
  const holdUntil = useRef(0);
  const goalsRef = useRef(goals);
  goalsRef.current = goals;

  // Tekrar verisi gelmeden süre 90:00 sayılır: daha ileri bir başlangıç (ör. 90+ golü) kırpılmasın,
  // süre uzayınca uygulansın. Kullanıcı bu arada saati değiştirirse vazgeçilir.
  const pendingStart = useRef<number | null>(startAt > duration ? startAt : null);

  const seek = useCallback((v: number) => {
    tRef.current = v;
    holdUntil.current = 0;
    setGoalHold(false);
    setTState(v);
  }, []);

  const setT = useCallback(
    (v: number) => {
      pendingStart.current = null;
      setSeekKey((k) => k + 1);
      seek(v);
    },
    [seek],
  );

  useEffect(() => {
    const start = pendingStart.current;
    if (start === null || duration <= tRef.current) return;
    if (start <= duration) pendingStart.current = null;
    seek(Math.min(start, duration));
  }, [duration, seek]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last: number | null = null;
    const tick = (now: number) => {
      const dt = last === null ? 0 : (now - last) / 1000;
      last = now;
      if (holdUntil.current > 0) {
        if (now < holdUntil.current) {
          raf = requestAnimationFrame(tick);
          return;
        }
        holdUntil.current = 0;
        setGoalHold(false);
      }
      const cur = tRef.current;
      let next = Math.min(duration, cur + dt * BASE_PLAYBACK_RATE * speed);
      const goal = firstGoalCrossed(goalsRef.current, cur, next);
      if (goal !== null) {
        next = goal;
        holdUntil.current = now + GOAL_PAUSE_MS;
        setGoalHold(true);
      }
      tRef.current = next;
      setTState(next);
      if (next >= duration && goal === null) {
        setPlaying(false);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, duration]);

  const toggle = useCallback(() => {
    if (tRef.current >= duration) setT(0);
    setPlaying((p) => !p);
  }, [duration, setT]);

  const jumpToEnd = useCallback(() => {
    setPlaying(false);
    setT(duration);
  }, [duration, setT]);

  return { t, setT, playing, toggle, speed, setSpeed, jumpToEnd, goalHold, seekKey };
}
