/**
 * Dil modelinin yazdığı metni saklama sınırına sığdırır. Model istenen uzunluğu aşarsa metin
 * cümlenin (ya da sözcüğün) ortasında kesilmesin diye:
 *
 * - sınırın içindeki son cümle sonunda bitirilir (metnin en az yarısı kalıyorsa);
 * - öyle bir cümle sonu yoksa son sözcük sınırında kesilir ve "…" eklenir.
 *
 * Sıra sayısındaki nokta ("45. dakikada") cümle sonu sayılmaz.
 */
export function clipText(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const min = Math.floor(max / 2);

  let end = -1;
  for (const m of head.matchAll(/(?:(?<!\d)\.|[!?…])+["”’')\]]*/g)) {
    const stop = m.index + m[0].length;
    const next = text[stop];
    if (next === undefined || /\s/.test(next)) end = stop;
  }
  if (end >= min) return head.slice(0, end).trimEnd();

  // "…" için bir karakter ayrılır.
  const room = head.slice(0, max - 1);
  const space = /\s/.test(text[max - 1] ?? "") ? room.length : room.search(/\s\S*$/);
  const cut = space >= min ? room.slice(0, space) : room;
  return `${cut.trimEnd().replace(/[\s,;:–-]+$/, "")}…`;
}
