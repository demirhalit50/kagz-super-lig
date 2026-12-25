import { createContext } from "react";
import type { Club, Mascot, Side } from "@kagz/shared";
import { isFeatureReady } from "@/lib/features";

export type Mascots = Partial<Record<Side, Mascot>>;

/** Maç ve tekrar sayfası verir; 3D saha iki kulübün maskotunu saha kenarına koyar (mascot.ts). */
export const MatchMascotsContext = createContext<Mascots>({});

type WithMascot = Pick<Club, "mascot"> | undefined;
export function mascotsOf(home: WithMascot, away: WithMascot): Mascots {
  if (!isFeatureReady("mascot")) return {};
  return {
    ...(home?.mascot ? { home: home.mascot } : {}),
    ...(away?.mascot ? { away: away.mascot } : {}),
  };
}
