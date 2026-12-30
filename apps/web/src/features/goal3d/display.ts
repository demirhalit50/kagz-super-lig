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
