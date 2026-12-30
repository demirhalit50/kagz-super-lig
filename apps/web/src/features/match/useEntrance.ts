import { useEffect, useRef, useState } from "react";
import type { OpeningData } from "./MatchOpening";

/** Yükleme veya WebGL sorunu açılışı bekletmez. O anda gösterilen kadroyu kullan. */
export function useEntrance(data: OpeningData, active: boolean, paused: boolean, warming = false) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [draw, setDraw] = useState<((seconds: number, warming?: boolean) => void) | null>(null);
  const snapshot = useRef(data);
  const elapsed = useRef(0);
  useEffect(() => {
    const el = canvas.current;
    if (
      !el ||
      typeof WebGL2RenderingContext === "undefined" ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const controller = new AbortController();
    const { signal } = controller;
    const failed = () => {
      controller.abort();
      setDraw(null);
    };
    el.addEventListener("webglcontextlost", failed);
    // İlk arma geçişi ve ses tamponu yüklenirken GPU derlemesiyle yarışma.
    const timer = window.setTimeout(() => {
      void import("../goal3d/entrance")
        .then(async ({ prepareEntrance }) => {
          if (signal.aborted) return;
          const render = await prepareEntrance(el, snapshot.current, signal);
          if (signal.aborted || !render) return;
          render(0);
          setDraw(() => render);
        })
        .catch(() => {
          if (!signal.aborted) failed();
        });
    }, 850);
    return () => {
      window.clearTimeout(timer);
      el.removeEventListener("webglcontextlost", failed);
      controller.abort();
    };
  }, []);
  useEffect(() => {
    if (!active) {
      elapsed.current = 0;
      return;
    }
    if (!draw) return;
    const start = performance.now() - elapsed.current;
    let frame = 0;
    const tick = (now: number) => {
      if (!paused) elapsed.current = Math.max(0, now - start);
      try {
        draw(elapsed.current / 1000, warming);
      } catch {
        setDraw(null);
        return;
      }
      if (!paused) frame = requestAnimationFrame(tick);
    };
    tick(performance.now());
    return () => cancelAnimationFrame(frame);
  }, [draw, active, paused, warming]);
  return { canvas, ready: !!draw };
}
