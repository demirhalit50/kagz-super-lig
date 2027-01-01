import { replayContext } from "../goal3d/display";

export type PitchRenderer = "webgl" | "recovery" | "cpu";

/** Her denemede yeni tuval. Gecikmiş olaylar sonraki denemeyi düşüremez. */
export function startPitchRenderer(
  canvas: HTMLCanvasElement,
  backend: PitchRenderer,
  open: () => Promise<void>,
  fallback: (next: PitchRenderer | null) => void,
) {
  let stopped = false;
  function fail() {
    if (stopped) return;
    stop();
    fallback(backend === "webgl" ? "recovery" : backend === "recovery" ? "cpu" : null);
  }
  function stop() {
    stopped = true;
    window.clearTimeout(start);
    window.clearTimeout(deadline);
    canvas.removeEventListener("webglcontextlost", fail);
  }
  async function run() {
    if (stopped) return;
    if (backend === "cpu") {
      if (!canvas.getContext("2d")) return fail();
    } else {
      // Yeni bağlam, yumuşatma kapalı ve mümkünse diğer GPU.
      const issue = replayContext(canvas, true, backend === "recovery");
      if (issue === "disabled") {
        stop();
        fallback("cpu");
        return;
      }
      if (issue) return fail();
    }
    await open();
  }
  const deadline = window.setTimeout(fail, 20000);
  // Eski bağlamın ve sürücü kaynaklarının bırakılması için bir süre tanı.
  const start = window.setTimeout(() => void run().catch(fail), backend === "recovery" ? 350 : 0);
  canvas.addEventListener("webglcontextlost", fail);
  return { stop, fail, active: () => !stopped, ready: () => window.clearTimeout(deadline) };
}
