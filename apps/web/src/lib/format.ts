const dateFormatter = new Intl.DateTimeFormat("tr-TR", {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Istanbul",
});

export function formatKickoff(iso: string): string {
  return dateFormatter.format(new Date(iso));
}

/** Maç saati (saniye) → "37'" */
export function formatMinute(seconds: number): string {
  return `${Math.min(90, Math.floor(seconds / 60) + 1)}'`;
}

export function formatClock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
