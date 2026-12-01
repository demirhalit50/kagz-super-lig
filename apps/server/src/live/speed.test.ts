import { describe, expect, it } from "vitest";
import { activeRequest, applySpeedAction, currentSpeed, type SpeedState } from "./speed";

const startedAt = Date.parse("2027-03-02T18:00:00Z");
const ctx = (afterMs: number, opponentAutoAccepts = false) => ({
  now: startedAt + afterMs,
  startedAt,
  requestTtlMs: 30_000,
  opponentAutoAccepts,
});
const empty: SpeedState = { speedChanges: [], speedRequest: null };
const must = (outcome: ReturnType<typeof applySpeedAction>) => {
  if (!outcome.ok) throw new Error(outcome.message);
  return outcome;
};

describe("canlı maç hız kuralları", () => {
  it("seyirci hız seçemez", () => {
    for (const action of ["request", "accept", "decline", "reset"] as const) {
      expect(applySpeedAction(empty, "spectator", action, ctx(1000))).toMatchObject({
        ok: false,
        status: 403,
      });
    }
  });

  it("2x isteği diğer tarafa gider; yalnızca o kabul edince hız değişir", () => {
    const asked = must(applySpeedAction(empty, "home", "request", ctx(10_000)));
    expect(asked.speedChanged).toBe(false);
    expect(asked.state.speedRequest).toEqual({
      by: "home",
      speed: 2,
      expiresAt: new Date(startedAt + 40_000).toISOString(),
    });
    expect(currentSpeed(asked.state.speedChanges)).toBe(1);
    // İsteyen kendi isteğini kabul edemez, reddedemez; ikinci istek de olmaz.
    for (const action of ["accept", "decline", "request"] as const) {
      expect(applySpeedAction(asked.state, "home", action, ctx(11_000))).toMatchObject({
        ok: false,
        code: "speed_conflict",
      });
    }
    expect(applySpeedAction(asked.state, "away", "request", ctx(11_000)).ok).toBe(false);

    const accepted = must(applySpeedAction(asked.state, "away", "accept", ctx(12_000)));
    expect(accepted.speedChanged).toBe(true);
    expect(accepted.state).toEqual({
      speedChanges: [{ realMs: 12_000, speed: 2 }],
      speedRequest: null,
    });
    // 2x'teyken yeni istek olmaz.
    expect(applySpeedAction(accepted.state, "away", "request", ctx(13_000)).ok).toBe(false);
  });

  it("ret isteği düşürür; süresi dolan istek yanıtlanamaz ve yenisi istenebilir", () => {
    const asked = must(applySpeedAction(empty, "away", "request", ctx(0)));
    const declined = must(applySpeedAction(asked.state, "home", "decline", ctx(5_000)));
    expect(declined.state).toEqual(empty);

    expect(activeRequest(asked.state.speedRequest, startedAt + 29_999)).not.toBeNull();
    expect(activeRequest(asked.state.speedRequest, startedAt + 30_000)).toBeNull();
    expect(applySpeedAction(asked.state, "home", "accept", ctx(31_000))).toMatchObject({
      ok: false,
      code: "speed_conflict",
    });
    expect(
      must(applySpeedAction(asked.state, "home", "request", ctx(31_000))).state.speedRequest,
    ).toMatchObject({ by: "home" });
  });

  it("herhangi bir taraf istediği an 1x'e döndürür; bekleyen istek de düşer", () => {
    const fast: SpeedState = { speedChanges: [{ realMs: 12_000, speed: 2 }], speedRequest: null };
    for (const role of ["home", "away"] as const) {
      const reset = must(applySpeedAction(fast, role, "reset", ctx(60_000)));
      expect(reset.speedChanged).toBe(true);
      expect(reset.state.speedChanges).toEqual([
        { realMs: 12_000, speed: 2 },
        { realMs: 60_000, speed: 1 },
      ]);
    }
    // Zaten 1x: hız kaydı eklenmez, yalnızca bekleyen istek düşer.
    const asked = must(applySpeedAction(empty, "home", "request", ctx(0)));
    const reset = must(applySpeedAction(asked.state, "home", "reset", ctx(1_000)));
    expect(reset).toMatchObject({ speedChanged: false, state: empty });
  });

  it("rakip bot ise istek hemen geçerli olur", () => {
    const asked = must(applySpeedAction(empty, "home", "request", ctx(9_000, true)));
    expect(asked.speedChanged).toBe(true);
    expect(asked.state).toEqual({
      speedChanges: [{ realMs: 9_000, speed: 2 }],
      speedRequest: null,
    });
  });
});
