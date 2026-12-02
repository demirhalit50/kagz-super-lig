import { ApiRequestError } from "@kagz/shared";

/**
 * Sorgu yeniden deneme kuralı: istemci hataları (4xx: uç yok, yetki yok, geçersiz istek) tekrar
 * denenince düzelmez; yalnızca ağ ve sunucu (5xx) hataları bir kez daha denenir.
 */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= 1) return false;
  return !(error instanceof ApiRequestError && error.status >= 400 && error.status < 500);
}
