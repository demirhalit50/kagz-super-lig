import cronParser from "cron-parser";

/**
 * Maç günleri: `league.matchdayCron` zamanlamasının (lig saat diliminde) `startsOn` gününden
 * itibaren ilk `count` anı. Maç günü işi aynı cron ile tetiklendiği için (jobs/queue.ts) her hafta
 * tam bir maç gününe düşer.
 *
 * @param startsOn Sezonun başlangıç günü, YYYY-MM-DD (lig saat diliminde; o gün dahil).
 */
export function matchdayDates(
  startsOn: string,
  cron: string,
  timezone: string,
  count: number,
): Date[] {
  // Başlangıç gününün 00:00'ı da dahil olsun diye bir önceki günün son saniyesinden başlanır.
  const dayBefore = new Date(Date.parse(`${startsOn}T00:00:00Z`) - 86_400_000)
    .toISOString()
    .slice(0, 10);
  const iterator = cronParser.parseExpression(cron, {
    currentDate: `${dayBefore}T23:59:59`,
    tz: timezone,
  });
  const out: Date[] = [];
  for (let i = 0; i < count; i++) out.push(iterator.next().toDate());
  return out;
}
