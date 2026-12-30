import { trialMatch, type TrialPlan } from "@/mocks/trial";
type Data = Pick<ReturnType<typeof trialMatch>, "frames" | "events" | "lineups" | "adjustments">;
export async function trialData(
  tactical: boolean,
  plan: TrialPlan,
  signal?: AbortSignal,
): Promise<Data | undefined> {
  if (signal?.aborted) return;
  if (typeof Worker === "undefined") return trialMatch(tactical, plan);
  let worker: Worker | undefined;
  let stop: (() => void) | undefined;
  try {
    const task = new Worker(new URL("../../mocks/trial.worker.ts", import.meta.url), {
      type: "module",
    });
    worker = task;
    return await new Promise<Data | undefined>((resolve, reject) => {
      stop = () => resolve(undefined);
      signal?.addEventListener("abort", stop, { once: true });
      task.onmessage = ({ data }: MessageEvent<Data>) => resolve(data);
      task.onerror = () => reject(Error("Maç hesaplanamadı"));
      task.onmessageerror = () => reject(Error("Kayıt okunamadı"));
      task.postMessage({ tactical, plan });
    });
  } catch {
    if (!signal?.aborted) return trialMatch(tactical, plan);
  } finally {
    if (stop) signal?.removeEventListener("abort", stop);
    worker?.terminate();
  }
}
