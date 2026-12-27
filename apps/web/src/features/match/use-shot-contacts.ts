import { useEffect, useState } from "react";
import type { MatchDetail, MatchReplay } from "@kagz/shared";
import type { ShotContact } from "./shot-contacts";

export function useShotContacts(
  match: MatchDetail,
  replay: MatchReplay | undefined,
  requested: boolean,
) {
  const [result, setResult] = useState<{
    match: MatchDetail;
    replay: MatchReplay;
    points: Map<number, ShotContact>;
  }>();
  const current = result?.match === match && result.replay === replay ? result.points : undefined;
  useEffect(() => {
    if (
      !requested ||
      current ||
      !replay?.frames.length ||
      !match.lineups ||
      typeof Worker === "undefined"
    )
      return;
    let worker: Worker | undefined;
    let active = true;
    const finish = (points: Map<number, ShotContact>) => {
      if (!active) return;
      active = false;
      worker?.terminate();
      setResult({ match, replay, points });
    };
    try {
      worker = new Worker(new URL("./shot-contacts.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = ({ data }) => finish(data);
      worker.onerror = () => finish(new Map());
      worker.onmessageerror = () => finish(new Map());
      worker.postMessage({
        events: match.events,
        lineups: match.lineups,
        frames: replay.frames,
        frameInterval: replay.frameInterval,
      });
    } catch {
      finish(new Map());
    }
    return () => {
      active = false;
      worker?.terminate();
    };
  }, [requested, current, match, replay]);
  return current;
}
