import { it, expect } from "vitest";
import type { MatchEvent } from "@kagz/shared";
import { sequences } from "./AttackBoard";
function action(
  type: MatchEvent["type"],
  t: number,
  side: MatchEvent["side"] = "home",
): MatchEvent {
  return {
    type,
    t,
    seq: t,
    minute: 1,
    side,
    playerId: "a",
    targetPlayerId: "a",
    xg: null,
    zone: 4,
    snapshot: {
      t,
      ball: [610, 340],
      home: [10, 200, 160, 250],
      away: [710, 200, 1010, 200, 650, 250],
    },
  };
}
it("ofsayt sınırı pas anında ikinci rakip, top ve orta çizgiyle belirlenir", () => {
  const pass = action("pass", 1),
    end = action("offside", 2);
  end.snapshot.away[0] = 880;
  expect(sequences([pass, end])[0]?.line).toBe(710);
  pass.snapshot.ball[0] = 790;
  expect(sequences([pass, end])[0]?.line).toBe(790);
  expect(sequences([action("longBall", 1, "away"), action("offside", 2, "away")])[0]?.line).toBe(
    160,
  );
  expect(sequences([end])).toEqual([]);
});
it("top kaybında zincir kesilir ve golün şutu iki kez gösterilmez", () => {
  const moves = sequences([
    action("pass", 1, "away"),
    action("pass", 2),
    action("shot", 3),
    action("goal", 4),
  ]);
  expect(moves).toHaveLength(1);
  expect(moves[0]).toMatchObject({ kind: "goal", passes: 1, start: { t: 2 } });
});
