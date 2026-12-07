import { formatMatchMinute, matchClock, type MatchPeriods } from "@kagz/shared";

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

/**
 * Maç saati (geçen süre, saniye) → "37'"; eklenen sürede "45+2'" (GAME_DESIGN › Uzatma dakikaları).
 * `periods`: devre sınırları (shared `matchPeriods(events)`); verilmezse eklenen süre yok sayılır.
 */
export function formatMinute(seconds: number, periods?: MatchPeriods): string {
  if (!periods) return `${Math.min(90, Math.floor(seconds / 60) + 1)}'`;
  return formatMatchMinute(matchClock(seconds, periods));
}

export function formatClock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

const moneyNumber = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });

/** Para (Halit kararı: €). 1.250.000 → "€1,25 mn", 850.000 → "€850 bin", 900 → "€900". */
export function formatMoney(amount: number): string {
  const sign = amount < 0 ? "−" : "";
  const v = Math.abs(amount);
  if (v >= 1_000_000) return `${sign}€${moneyNumber.format(Math.round(v / 10_000) / 100)} mn`;
  if (v >= 1_000) return `${sign}€${moneyNumber.format(Math.round(v / 1_000))} bin`;
  return `${sign}€${moneyNumber.format(v)}`;
}

/** Kalan süre: 1 saatten fazlaysa "41 sa 12 dk", azsa "9:05", bittiyse "Bitti". */
export function formatRemaining(ms: number): string {
  if (ms <= 0) return "Bitti";
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h >= 24) return `${Math.floor(h / 24)} g ${h % 24} sa`;
  if (h >= 1) return `${h} sa ${m} dk`;
  return `${m}:${String(s).padStart(2, "0")}`;
}
