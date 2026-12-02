import cronParser from "cron-parser";

/** Devre arası: `afterRound`. haftadan sonraki maç günü, o haftadan en az `days` gün sonradır. */
export interface MidSeasonBreak {
  afterRound: number;
  days: number;
}

const DAY_MS = 86_400_000;
/** Yaz saati geçişinde bir gün 23 saat sürebilir; gün sayarken bu kadar pay bırakılır. */
const DST_SLACK_MS = 2 * 3_600_000;

/**
 * Maç günleri: `league.matchdayCron` zamanlamasının (lig saat diliminde) `startsOn` gününden
 * itibaren ilk `count` anı. Maç günü işi aynı cron ile tetiklendiği için (jobs/queue.ts) her hafta
 * tam bir maç gününe düşer.
 *
 * Devre arası verilirse (`midSeasonBreak`) ilk yarının son haftasından sonra, en az o kadar gün
 * geçmeden maç günü kullanılmaz: aradaki maç günleri atlanır (kış transfer dönemi bu boşluktadır).
 *
 * @param startsOn Sezonun başlangıç günü, YYYY-MM-DD (lig saat diliminde; o gün dahil).
 */
export function matchdayDates(
  startsOn: string,
  cron: string,
  timezone: string,
  count: number,
  midSeasonBreak?: MidSeasonBreak,
): Date[] {
  // Başlangıç gününün 00:00'ı da dahil olsun diye bir önceki günün son saniyesinden başlanır.
  const dayBefore = new Date(Date.parse(`${startsOn}T00:00:00Z`) - DAY_MS)
    .toISOString()
    .slice(0, 10);
  const iterator = cronParser.parseExpression(cron, {
    currentDate: `${dayBefore}T23:59:59`,
    tz: timezone,
  });
  const out: Date[] = [];
  while (out.length < count) {
    const next = iterator.next().toDate();
    if (midSeasonBreak && out.length === midSeasonBreak.afterRound && out.length > 0) {
      const gap = next.getTime() - out[out.length - 1]!.getTime();
      if (gap < midSeasonBreak.days * DAY_MS - DST_SLACK_MS) continue;
    }
    out.push(next);
  }
  return out;
}
