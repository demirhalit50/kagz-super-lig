import { trialMatch, type TrialPlan, type TrialVersion } from "@/mocks/trial";
type Data = Pick<ReturnType<typeof trialMatch>, "frames" | "events" | "lineups" | "adjustments">;
export async function trialData(
  version: TrialVersion,
  plan: TrialPlan,
  signal?: AbortSignal,
): Promise<Data | undefined> {
  if (signal?.aborted) return;
  if (typeof Worker === "undefined")
    return trialMatch(version !== "classic", plan, version === "v54");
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
      task.postMessage({ version, plan });
    });
  } catch {
    if (!signal?.aborted) return trialMatch(version !== "classic", plan, version === "v54");
  } finally {
    if (stop) signal?.removeEventListener("abort", stop);
    worker?.terminate();
  }
}
