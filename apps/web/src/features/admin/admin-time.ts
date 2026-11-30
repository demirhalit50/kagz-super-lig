/**
 * Admin formlarında tarih-saat: `<input type="datetime-local">` değeri İstanbul saati kabul edilir.
 * Türkiye 2016'dan beri sabit UTC+3 (yaz saati yok).
 */
const ISTANBUL_OFFSET = "+03:00";

const parts = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Istanbul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** ISO → "YYYY-MM-DDTHH:mm" (İstanbul). */
export function toLocalInput(iso: string): string {
  const p = Object.fromEntries(parts.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** "YYYY-MM-DDTHH:mm" (İstanbul) → ISO (ofsetli). Geçersizse null. */
export function fromLocalInput(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const iso = `${value}:00${ISTANBUL_OFFSET}`;
  return Number.isNaN(Date.parse(iso)) ? null : iso;
}

/** Bugünün İstanbul tarihi, "YYYY-MM-DD". */
export function todayIstanbul(now = new Date()): string {
  return toLocalInput(now.toISOString()).slice(0, 10);
}
