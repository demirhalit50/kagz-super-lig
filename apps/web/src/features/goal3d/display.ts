/** Three r170 WebGL 2 gerektirir. Ayrı bir sınama tuvali açıp bağlam kotasını tüketme. */
export function openMatchGL(canvas: HTMLCanvasElement, antialias: boolean) {
  for (const smooth of antialias ? [true, false] : [false]) {
    try {
      const gl = canvas.getContext("webgl2", { antialias: smooth });
      if (gl && !gl.isContextLost?.()) return true;
    } catch {
      // Bazı sürücüler desteklenmeyen MSAA isteğinde null yerine hata veriyor.
    }
  }
  return false;
}

/** Eski web görünümlerinde de ilk çizimi ve pencere boyutu değişimini koru. */
export function watchMatchSize(element: HTMLElement, resize: () => void) {
  if (typeof ResizeObserver !== "undefined") {
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => observer.disconnect();
  }
  window.addEventListener("resize", resize);
  return () => window.removeEventListener("resize", resize);
}
