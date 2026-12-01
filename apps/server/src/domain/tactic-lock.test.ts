import { describe, expect, it } from "vitest";
import { tacticLock, type LockFixture } from "./tactic-lock";

const now = new Date("2026-12-01T18:00:00Z");
const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const f = (id: string, minutes: number, status: LockFixture["status"] = "scheduled") => ({
  id,
  scheduledAt: at(minutes),
  status,
});

describe("taktik kilidi", () => {
  it("maç yoksa kilit yok", () => {
    expect(tacticLock([], now, 60)).toBeNull();
    expect(tacticLock([f("a", -100, "played"), f("b", 30, "postponed")], now, 60)).toBeNull();
  });

  it("sıradaki maça 60 dakikadan az kala kilitli, daha erken açık", () => {
    expect(tacticLock([f("a", 61)], now, 60)).toMatchObject({ fixtureId: "a", locked: false });
    expect(tacticLock([f("a", 60)], now, 60)?.locked).toBe(true);
    expect(tacticLock([f("a", 59)], now, 60)?.locked).toBe(true);
    expect(tacticLock([f("a", 61)], now, 60)?.locksAt).toEqual(at(1));
  });

  it("sıradaki maç en erken oynanmamış maçtır; saati geçmiş ama oynanmamışsa kilitli", () => {
    expect(tacticLock([f("b", 600), f("a", -5)], now, 60)).toMatchObject({
      fixtureId: "a",
      locked: true,
    });
  });

  it("başlamış ya da kilitlenmiş maç süre beklenmeden kilitli; ertelenen sayılmaz", () => {
    expect(tacticLock([f("a", 600, "locked")], now, 60)?.locked).toBe(true);
    expect(tacticLock([f("a", 600, "live")], now, 60)?.locked).toBe(true);
    expect(tacticLock([f("p", 10, "postponed"), f("a", 600)], now, 60)).toMatchObject({
      fixtureId: "a",
      locked: false,
    });
  });

  it("kilit süresi 0 ise maç saatine kadar açık", () => {
    expect(tacticLock([f("a", 1)], now, 0)?.locked).toBe(false);
    expect(tacticLock([f("a", 0)], now, 0)?.locked).toBe(true);
  });
});
