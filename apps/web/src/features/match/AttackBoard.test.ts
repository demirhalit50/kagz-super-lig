import { it, expect } from "vitest";
import type { MatchEvent } from "@kagz/shared";
import { thirdPasses, shotChain } from "./third-passes";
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
it.each(["home", "away"] as const)("girişi bölge içi seriden ayırır · %s", (side) => {
  const zone = side === "home" ? 5 : 3;
  const a = (t: number, type: MatchEvent["type"] = "pass") => ({ ...action(type, t, side), zone });
  expect(thirdPasses([action("pass", 1, side), a(2), a(3), a(4, "shot")])).toEqual({
    entries: 1,
    inside: 2,
  });
  expect(thirdPasses([a(1), a(2, "dribble"), a(3), a(4, "cross"), a(5, "shot")])).toEqual({
    entries: 0,
    inside: 2,
  });
  expect(thirdPasses([a(1), { ...a(2), playerId: "b" }, a(3, "offside")]).inside).toBe(0);
});
it("sürüş araya girdiğinde sadece kesintisiz seri sıfırlanır", () => {
  const events = (["pass", "pass", "dribble", "pass", "shot"] as const).map((type, i) => ({
    ...action(type, i),
    zone: 5 as const,
  }));
  expect(shotChain(events, 4)).toEqual({ total: 3, unbroken: 1 });
  expect(
    shotChain(
      events.filter((e) => e.type !== "dribble"),
      3,
    ),
  ).toEqual({ total: 3, unbroken: 3 });
});
it("tamamlanan iki pasın alıcısı dönüş pasını üçüncü oyuncudan ayırır", () => {
  const feed = [
    { ...action("pass", 1), playerId: "a", targetPlayerId: "b" },
    { ...action("pass", 4), playerId: "b", targetPlayerId: "a" },
  ];
  expect(sequences([...feed, action("shot", 6)])[0]?.combinations).toEqual([
    "A → B → A · Dönüş pası",
  ]);
  feed[1]!.targetPlayerId = "c";
  expect(sequences([...feed, { ...action("shot", 6), playerId: "c" }])[0]?.combinations).toEqual([
    "A → B → C · Üç oyunculu bağlantı",
  ]);
  expect(sequences([...feed, { ...action("offside", 6), playerId: "c" }])[0]?.combinations).toEqual(
    [],
  );
});
