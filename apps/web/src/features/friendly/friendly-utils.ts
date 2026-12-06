import {
  ApiRequestError,
  FRIENDLY_ERROR_CODES,
  FRIENDLY_ERROR_MESSAGES,
  type FriendlyErrorCode,
} from "@kagz/shared";

const isFriendlyError = (code: string): code is FriendlyErrorCode =>
  (FRIENDLY_ERROR_CODES as readonly string[]).includes(code);

/** Sunucu hata kodunun Türkçe metni (shared `FRIENDLY_ERROR_MESSAGES`). */
export function friendlyErrorText(err: unknown): string {
  if (err instanceof ApiRequestError) {
    if (isFriendlyError(err.code)) return FRIENDLY_ERROR_MESSAGES[err.code];
    if (err.status === 403) return "Bu işlemi yapamazsın.";
    if (err.status === 404) return "Teklif bulunamadı.";
  }
  return "Yapılamadı. Tekrar dene.";
}

const pad = (n: number) => String(n).padStart(2, "0");

/** `<input type="datetime-local">` değeri (yerel saat, dakika hassasiyeti). */
export function toLocalInput(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Varsayılan başlama saati: bir saat sonrası, sonraki tam çeyreğe yuvarlanmış. */
export function defaultKickoff(now: number): number {
  const quarter = 15 * 60_000;
  return Math.ceil((now + 60 * 60_000) / quarter) * quarter;
}
