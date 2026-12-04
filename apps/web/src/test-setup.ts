import "@testing-library/jest-dom/vitest";
import { configure } from "@testing-library/react";
import { beforeEach, vi } from "vitest";

/**
 * Bellek içi localStorage. Node 25 kendi (dosyasız, işlevsiz) localStorage'ını jsdom'unkinin
 * üstüne koyuyor; CI'daki Node 22'de ise jsdom'unki çalışıyor. İki ortam aynı davransın diye
 * her test temiz bir depoyla başlar.
 *
 * "Nasıl oynanır" turu varsayılan olarak görülmüş sayılır: tur, kendi testi dışında
 * (`features/how-to-play`) diğer ekran testlerinin önüne pencere açmasın.
 */
function testStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? (k.startsWith("kagz.howToPlay.seen.") ? "1" : null),
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

beforeEach(() => {
  vi.stubGlobal("localStorage", testStorage());
});

/** jsdom kaydırmayı desteklemiyor (sayfa geçişi yeni sayfada başa kaydırır); sessizce geçilir. */
window.scrollTo = () => {};

/**
 * CI'da `pnpm -r test` web testlerini sunucunun veritabanı testleriyle aynı anda koşturuyor ve
 * makine yavaş: `findBy*` / `waitFor` varsayılan 1 sn beklemesi orada ara sıra yetmiyordu.
 */
configure({ asyncUtilTimeout: 5000 });
