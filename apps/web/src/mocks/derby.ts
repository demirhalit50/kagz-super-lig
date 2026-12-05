/**
 * Mock derbiler. Gerginlik oynanan maçların olaylarından ve basın toplantısındaki sert/trol
 * cevaplardan GAME_DESIGN kuralıyla hesaplanır. "Geçen sezondan" devreden puanlar SAHTE (ekranda
 * derbi görünsün diye birkaç eşleşmeye sabit verilir); gerçek değeri sunucu tutar.
 */
import {
  rivalryKey,
  type DerbyRules,
  type Rivalries,
  type Rivalry,
  type TensionEntry,
  type TensionReason,
} from "@kagz/shared";
import { fixtures, leagueClubIds, mockUser, quickResult } from "./data";
import { nextFixture } from "./condition";
import { pressRemarks } from "./press";

export type TensionPoints = Record<Exclude<TensionReason, "carryOver">, number>;
export const LATE_GOAL_FROM_SECONDS = 80 * 60;

/** SAHTE devreden puanlar: kullanıcının sıradaki rakibiyle derbi, iki eşleşme de eşiğe yakın. */
function carryOver(): Map<string, number> {
  const m = new Map<string, number>();
  const next = mockUser.clubId ? nextFixture(mockUser.clubId) : undefined;
  if (next) m.set(rivalryKey(next.homeClubId, next.awayClubId), 10);
  const [a, b, c, d] = leagueClubIds().slice(-4);
  if (a && b) m.set(rivalryKey(a, b), 7);
  if (c && d) m.set(rivalryKey(c, d), 4);
  return m;
}

export function rivalries(rules: DerbyRules, points: TensionPoints): Rivalries {
  const entries = new Map<string, (TensionEntry & { order: number })[]>();
  const add = (a: string, b: string, e: TensionEntry, order: number) => {
    const k = rivalryKey(a, b);
    const list = entries.get(k) ?? [];
    list.push({ ...e, order });
    entries.set(k, list);
  };
  for (const [k, p] of carryOver()) {
    const [a, b] = k.split("|") as [string, string];
    add(a, b, { fixtureId: null, reason: "carryOver", points: p, count: 1 }, -1);
  }
  fixtures.forEach((f, order) => {
    if (f.status !== "played") return;
    const r = quickResult(f);
    const count = (pred: (t: string, at: number) => boolean) =>
      r.events.filter((e) => pred(e.type, e.t)).length;
    const items: [Exclude<TensionReason, "carryOver">, number][] = [
      ["redCard", count((t) => t === "redCard")],
      ["yellowCard", count((t) => t === "yellowCard")],
      ["lateGoal", count((t, at) => t === "goal" && at >= LATE_GOAL_FROM_SECONDS)],
      ["brawl", count((t) => t === "brawl")],
    ];
    const diff = Math.abs(r.score.home - r.score.away);
    if (diff <= 1) items.push(["closeResult", 1]);
    if (diff >= 4) items.push(["thrashing", 1]);
    for (const [reason, n] of items) {
      // Sunucu gibi: puanı 0 olan kalem (ör. sarı kart) yazılmaz.
      if (n > 0 && points[reason] > 0) {
        add(
          f.homeClubId,
          f.awayClubId,
          { fixtureId: f.id, reason, points: n * points[reason], count: n },
          order,
        );
      }
    }
  });
  for (const pr of pressRemarks()) {
    const order = fixtures.findIndex((f) => f.id === pr.fixtureId);
    add(
      pr.clubId,
      pr.opponentClubId,
      {
        fixtureId: pr.fixtureId,
        reason: "pressRemark",
        points: pr.count * points.pressRemark,
        count: pr.count,
      },
      order,
    );
  }
  const list: Rivalry[] = [...entries].map(([k, es]) => {
    const tension = es.reduce((s, e) => s + e.points, 0);
    return {
      clubIds: k.split("|") as [string, string],
      tension: Math.max(0, tension),
      derby: tension >= rules.threshold,
      recent: es
        .sort((x, y) => y.order - x.order)
        .slice(0, 10)
        .map(({ order: _order, ...e }) => e),
    };
  });
  return {
    rules,
    rivalries: list
      .filter((r) => r.tension > 0)
      .sort((x, y) => y.tension - x.tension || (x.clubIds.join() < y.clubIds.join() ? -1 : 1)),
  };
}
