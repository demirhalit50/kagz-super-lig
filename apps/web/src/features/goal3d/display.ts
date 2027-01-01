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

/** Ayrı bir test tuvali açmadan tarayıcının gerçek hata sınıfını al.
 * Sürücü/cihaz kimliklerini saklama. Kullanıcı kapatmışsa tekrar döngüsüne girme. */
export type ReplayFailure = "disabled" | "unavailable" | "lost" | "scene";
export function replayContext(canvas: HTMLCanvasElement, antialias: boolean, recovery: boolean) {
  let disabled = false;
  const status = (event: Event) => {
    const reason = (event as WebGLContextEvent).statusMessage;
    if (
      /GL_(?:VENDOR|RENDERER)\s*=\s*Disabled|WebGL(?: 2)? (?:is )?(?:disabled|blocked)/i.test(
        reason,
      )
    )
      disabled = true;
  };
  canvas.addEventListener("webglcontextcreationerror", status);
  try {
    if (!recovery) {
      if (openMatchGL(canvas, antialias)) return null;
    } else {
      // Tümleşik GPU ve daha küçük çizim tamponu. WebGL 2 ve gerçek modeller korunur.
      const gl = canvas.getContext("webgl2", {
        antialias: false,
        alpha: false,
        powerPreference: "low-power",
      });
      if (gl && !gl.isContextLost?.()) return null;
    }
  } catch {
    // Web görünümleri null yerine hata fırlatabilir.
  } finally {
    canvas.removeEventListener("webglcontextcreationerror", status);
  }
  return disabled ? "disabled" : "unavailable";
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

/** Hafif gölgelendirici seçimi yalnızca kurtarılan WebGL sahnesini etkiler. */
export const compatibilityRenderers = new WeakSet<object>();
