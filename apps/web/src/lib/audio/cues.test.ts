import type { MatchEvent, MatchEventType } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { MAX_CUE_STEP, cueForEvent, cuesBetween, cuesInWindow } from "./cues";

function ev(type: MatchEventType, t: number, extra: Partial<MatchEvent> = {}): MatchEvent {
  return {
    seq: 0,
    t,
    minute: Math.floor(t / 60),
    type,
    side: "home",
    playerId: null,
    targetPlayerId: null,
    zone: null,
    xg: null,
    ...extra,
  } as MatchEvent;
}

describe("maç sesleri", () => {
  it("olay türüne göre düdük ve tribün", () => {
    const events = [
      ev("kickoff", 0),
      ev("foul", 10),
      ev("offside", 20),
      ev("penalty", 30),
      ev("goal", 40),
      ev("redCard", 50),
      ev("brawl", 55),
      ev("halfTime", 60),
      ev("fullTime", 70),
      ev("pass", 80),
      ev("yellowCard", 90),
    ];
    expect(events.map((_, i) => cueForEvent(events, i))).toEqual([
      "whistleStart",
      "whistleShort",
      "whistleShort",
      "whistlePenalty",
      "goal",
      "uproar",
      "uproar",
      "whistleHalfTime",
      "whistleFullTime",
      null,
      null,
    ]);
  });

  it("kaçan ya da kurtarılan fırsatta tepki şutun xG'sine göre", () => {
    const events = [
      ev("shot", 1, { xg: 0.05 }),
      ev("save", 2),
      ev("shot", 3, { xg: 0.25 }),
      ev("miss", 4),
      ev("shot", 5, { xg: 0.5 }),
      ev("save", 6),
      ev("shot", 7, { xg: 0.02 }),
      ev("miss", 8, { woodwork: "post" }),
    ];
    expect(cueForEvent(events, 1)).toBe("clap");
    expect(cueForEvent(events, 3)).toBe("chance");
    expect(cueForEvent(events, 5)).toBe("bigSave");
    expect(cueForEvent(events, 7)).toBe("bigChance");
    expect(cueForEvent([ev("shot", 1, { xg: 0.05 }), ev("miss", 2)], 1)).toBe("sigh");
  });

  it("2D: yalnızca yeni açılan olaylar; geri gidişte ve büyük atlamada sessiz", () => {
    const events = [ev("kickoff", 0), ev("pass", 5), ev("foul", 9), ev("goal", 20)];
    expect(cuesBetween(events, 0, 1)).toEqual(["whistleStart"]);
    expect(cuesBetween(events, 1, 4)).toEqual(["whistleShort", "goal"]);
    expect(cuesBetween(events, 4, 2)).toEqual([]);
    expect(cuesBetween(events, 2, 2)).toEqual([]);
    const many = Array.from({ length: MAX_CUE_STEP + 2 }, (_, i) => ev("foul", i));
    expect(cuesBetween(many, 0, many.length)).toEqual([]);
  });

  it("3D: maç saati olayın anından geçerken", () => {
    const events = [ev("pass", 10), ev("goal", 12.5), ev("kickoff", 40)];
    expect(cuesInWindow(events, 12, 12.4)).toEqual([]);
    expect(cuesInWindow(events, 12.4, 12.5)).toEqual(["goal"]);
    expect(cuesInWindow(events, 12.5, 12.6)).toEqual([]);
    // Yeniden başlatma (geri) ve uzun sıçrama sessiz.
    expect(cuesInWindow(events, 13, 0)).toEqual([]);
    expect(cuesInWindow(events, 0, 13)).toEqual([]);
  });
});
