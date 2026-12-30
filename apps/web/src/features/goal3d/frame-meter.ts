// İsteğe bağlı ekran ölçümü. Aynı animasyon karesindeki React çizimlerini
// tek kez say. Video kare sayısı ve maç saati hesaba katılmaz.
export function frameMeter(canvas: HTMLCanvasElement) {
  if (new URLSearchParams(window.location.search).get("fps") !== "1" || !canvas.parentElement)
    return;
  const panel = document.createElement("span");
  panel.style.cssText =
    "position:absolute;right:8px;top:42px;z-index:20;pointer-events:none;background:#061630dd;color:#91ffe3;padding:4px 8px;border-radius:5px;font:12px monospace";
  canvas.parentElement.appendChild(panel);
  let first = -1,
    last = -1,
    raf = 0;
  const gaps: number[] = [];
  const reset = () => {
    first = last = -1;
    gaps.length = 0;
    panel.textContent = "FPS …";
  };
  reset();
  document.addEventListener("visibilitychange", reset);
  return {
    frame() {
      if (raf || document.hidden) return;
      raf = requestAnimationFrame((now) => {
        raf = 0;
        if (document.hidden) return;
        if (last < 0 || now - last > 2500) {
          reset();
          first = last = now;
          return;
        }
        gaps.push(now - last);
        last = now;
        if (now - first < 2000) return;
        gaps.sort((a, b) => a - b);
        const p95 = gaps[Math.ceil(gaps.length * 0.95) - 1]!;
        panel.textContent =
          ((1000 * gaps.length) / (now - first)).toFixed(1) +
          " FPS · P95 " +
          p95.toFixed(1) +
          " ms";
        first = now;
        gaps.length = 0;
      });
    },
    dispose() {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", reset);
      panel.remove();
    },
  };
}
