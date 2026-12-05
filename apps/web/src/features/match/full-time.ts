import type { FixtureStatus } from "@kagz/shared";
import { useEffect, useRef, useState } from "react";

/**
 * Sayfa açıkken canlı izlenen maç bitti mi: maç bu sayfada `live` görüldükten sonra `played`
 * olunca true döner (canlı ekranda maç sonu puanları). Sonradan açılan oynanmış maçta false.
 */
export function useFullTime(
  fixtureId: string | undefined,
  status: FixtureStatus | undefined,
): boolean {
  const liveId = useRef<string | null>(null);
  const [finishedId, setFinishedId] = useState<string | null>(null);
  useEffect(() => {
    if (!fixtureId) return;
    if (status === "live") liveId.current = fixtureId;
    else if (status === "played" && liveId.current === fixtureId) setFinishedId(fixtureId);
  }, [fixtureId, status]);
  return !!fixtureId && finishedId === fixtureId;
}
