/**
 * Hatalı giriş sınırı (kaba kuvvet denemelerine karşı). Kayan pencere: son `windowMs` içindeki
 * hatalı denemeler sayılır; e-posta başına `perEmail`, IP başına `perIp` aşılınca giriş
 * `retryAfterMs` boyunca reddedilir. Bellekte tutulur (tek sunucu süreci); yeniden başlatmada sıfırlanır.
 */
export interface LoginLimits {
  perEmail: number;
  perIp: number;
  windowMs: number;
}

export const LOGIN_LIMITS: LoginLimits = { perEmail: 5, perIp: 20, windowMs: 15 * 60_000 };

/** Bellek sınırı: bu kadar anahtardan sonra en eskiler atılır. */
const MAX_KEYS = 10_000;

export class LoginLimiter {
  private readonly failures = new Map<string, number[]>();

  constructor(
    private readonly limits: LoginLimits = LOGIN_LIMITS,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Giriş denenebilir mi? Değilse en erken ne zaman (ms). `limits` verilirse (ör. `settings`'ten
   * okunan sınırlar) kurucudakinin yerine o kullanılır.
   */
  check(
    email: string,
    ip: string,
    limits: LoginLimits = this.limits,
  ): { allowed: true } | { allowed: false; retryAfterMs: number } {
    const t = this.now();
    let wait = 0;
    for (const [key, limit] of this.keys(email, ip, limits)) {
      const recent = this.recent(key, t, limits.windowMs);
      if (recent.length >= limit) {
        wait = Math.max(wait, recent[recent.length - limit]! + limits.windowMs - t);
      }
    }
    return wait > 0 ? { allowed: false, retryAfterMs: wait } : { allowed: true };
  }

  /** Hatalı denemeyi kaydeder. */
  fail(email: string, ip: string, limits: LoginLimits = this.limits): void {
    const t = this.now();
    for (const [key] of this.keys(email, ip, limits)) {
      const list = this.recent(key, t, limits.windowMs);
      list.push(t);
      this.failures.delete(key);
      this.failures.set(key, list);
    }
    while (this.failures.size > MAX_KEYS) {
      const oldest = this.failures.keys().next().value;
      if (oldest === undefined) break;
      this.failures.delete(oldest);
    }
  }

  /** Başarılı girişte e-postanın sayacı sıfırlanır (IP sayacı kalır). */
  succeed(email: string): void {
    this.failures.delete(`e:${email}`);
  }

  private keys(email: string, ip: string, limits: LoginLimits): [string, number][] {
    return [
      [`e:${email}`, limits.perEmail],
      [`i:${ip}`, limits.perIp],
    ];
  }

  private recent(key: string, t: number, windowMs: number): number[] {
    const list = (this.failures.get(key) ?? []).filter((at) => at > t - windowMs);
    if (list.length) this.failures.set(key, list);
    else this.failures.delete(key);
    return list;
  }
}
