import type { MatchEvent, MatchLineups } from "@kagz/shared";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LiveInjuryAlert, injuredOnPitch, subsUsedAt } from "./LiveInjuryAlert";

const ev = (p: Partial<MatchEvent>): MatchEvent => ({
  seq: 0,
  t: 0,
  minute: 1,
  type: "pass",
  side: "home",
  playerId: null,
  targetPlayerId: null,
  zone: 4,
  xg: null,
  snapshot: { t: 0, ball: [0, 0], home: [], away: [] },
  ...p,
});

const entry = (slot: number, side: string) => ({
  slot,
  playerId: `${side}-${slot}`,
  shirtNumber: slot + 1,
  name: `${side === "h" ? "Ev" : "Dep"} ${slot}`,
  position: "MC",
});
const lineups: MatchLineups = {
  home: Array.from({ length: 11 }, (_, i) => entry(i, "h")),
  away: Array.from({ length: 11 }, (_, i) => entry(i, "a")),
};

const events = [
  ev({ seq: 1, t: 100, type: "injury", side: "home", playerId: "h-4" }),
  ev({ seq: 2, t: 120, type: "injury", side: "away", playerId: "a-2" }),
  ev({ seq: 3, t: 300, type: "injury", side: "home", playerId: "h-7" }),
  ev({
    seq: 4,
    t: 400,
    type: "substitution",
    side: "home",
    playerId: "b-1",
    targetPlayerId: "h-4",
  }),
];

describe("sakat oyuncu uyarısı (menajer izlerken antrenör karışmaz)", () => {
  it("sakatlanıp sahada kalan oyuncular; çıkan düşer, rakibinki sayılmaz", () => {
    expect(injuredOnPitch(events, "home", 50)).toEqual([]);
    expect(injuredOnPitch(events, "home", 350)).toEqual(["h-4", "h-7"]);
    expect(injuredOnPitch(events, "home", 500)).toEqual(["h-7"]);
    expect(injuredOnPitch(events, "away", 500)).toEqual(["a-2"]);
    expect(subsUsedAt(events, "home", 500)).toBe(1);
  });

  it("kart adı ve yapılacağı söyler; sakat yoksa görünmez", () => {
    const { rerender } = render(
      <LiveInjuryAlert side="home" events={events} lineups={lineups} matchSeconds={350} />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Ev 4, Ev 7 sakat ve sahada");
    expect(screen.getByRole("alert")).toHaveTextContent("Taktik panelinden");
    rerender(<LiveInjuryAlert side="home" events={events} lineups={lineups} matchSeconds={50} />);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
