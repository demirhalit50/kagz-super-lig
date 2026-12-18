import { liveRatings } from "@kagz/engine";
import type { MatchEvent, MatchLineups, Position } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { liveRatingAt } from "./tactic";

const POSITIONS: Position[] = ["GK", "LB", "CB", "CB", "RB", "CM", "CM", "LW", "RW", "ST", "ST"];
const eleven = (prefix: string) =>
  POSITIONS.map((position, slot) => ({
    playerId: `${prefix}${slot}`,
    name: `${prefix}${slot}`,
    shirtNumber: slot + 1,
    position,
    slot,
  }));
const lineups = { home: eleven("h"), away: eleven("a") } as unknown as MatchLineups;

let seq = 0;
const event = (minute: number, type: MatchEvent["type"], side: "home" | "away", playerId: string) =>
  ({
    seq: seq++,
    t: minute * 60,
    minute,
    type,
    side,
    playerId,
    targetPlayerId: null,
    zone: 7,
    xg: type === "goal" ? 0.3 : null,
  }) as MatchEvent;

// 12. dakikada ev sahibinin golü, 30. dakikada deplasmanın golü.
const events = [event(12, "goal", "home", "h9"), event(30, "goal", "away", "a9")];

describe("canlı taktik durumu: maç puanı (liveRatingAt)", () => {
  it("ilk 10 dakikada kimsenin puanı yok", () => {
    expect(liveRatingAt(events, lineups, "home", 0)).toEqual({});
    expect(liveRatingAt(events, lineups, "home", 9 * 60)).toEqual({});
  });

  it("yalnızca kendi takımının oyuncuları; Puanlar panelindeki canlı puanla aynı", () => {
    const now = 20 * 60;
    const home = liveRatingAt(events, lineups, "home", now);
    expect(Object.keys(home).sort()).toEqual(lineups.home.map((p) => p.playerId).sort());
    const panel = liveRatings(events.slice(0, 1), lineups);
    for (const r of panel.home) expect(home[r.playerId]).toBe(r.rating);
    // Golü atan öne çıkar.
    expect(home.h9).toBeGreaterThan(home.h5!);
    const away = liveRatingAt(events, lineups, "away", now);
    expect(Object.keys(away).every((id) => id.startsWith("a"))).toBe(true);
  });

  it("yayında henüz gösterilmemiş olay puana girmez", () => {
    // 30. dakikadaki gol yenmeden önce: listede gelecekteki gol olsa da puan değişmez.
    const before = liveRatingAt(events, lineups, "home", 29 * 60 + 59);
    expect(before).toEqual(liveRatingAt(events.slice(0, 1), lineups, "home", 29 * 60 + 59));
    // Gol gösterildikten sonra ev sahibinin savunması düşer, deplasmanın golcüsü yükselir.
    const after = liveRatingAt(events, lineups, "home", 30 * 60);
    expect(after.h2).toBeLessThan(before.h2!);
    expect(liveRatingAt(events, lineups, "away", 30 * 60).a9).toBeGreaterThan(
      liveRatingAt(events, lineups, "away", 29 * 60 + 59).a9!,
    );
  });
});
