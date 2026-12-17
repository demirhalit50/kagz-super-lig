import { lazy, type ComponentType, type LazyExoticComponent } from "react";

const RELOAD_KEY = "kagz.chunkReloadAt";
/** Bu süre içinde ikinci kez yenilenmez: bozuk bir yayında sonsuz yenileme döngüsü olmasın. */
const RELOAD_GUARD_MS = 30_000;

/**
 * Parça (chunk) yüklenemediyse sayfayı bir kez yeniler. Yeni sürüm yayınlanınca eski sekmenin
 * istediği dosya artık sunucuda yoktur; yenileme yeni sürümü getirir. Yakın zamanda zaten
 * yenilendiyse `false` döner (hata sınırı "yeniden dene" gösterir).
 */
export function reloadForNewVersion(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
    if (Date.now() - last < RELOAD_GUARD_MS) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

/**
 * Adlandırılmış dışa aktarımı olan sayfayı ayrı parça olarak yükler (arayüz incelemesi, madde 21:
 * bütün sayfalar tek pakette). `load` ayrıca saklanır: `preload()` sayfayı önden indirir.
 *
 *   const ClubPage = lazyPage(() => import("@/pages/ClubPage"), "ClubPage");
 */
export function lazyPage<K extends string>(
  load: () => Promise<Record<K, ComponentType>>,
  name: K,
): LazyExoticComponent<ComponentType> & { preload: () => void } {
  const Page = lazy(async () => {
    try {
      return { default: (await load())[name] };
    } catch (err) {
      // Yenileme başladıysa bitene kadar bekle (hata ekranı bir an görünmesin).
      if (reloadForNewVersion()) return new Promise<never>(() => {});
      throw err;
    }
  });
  return Object.assign(Page, { preload: () => void load().catch(() => {}) });
}

/** Tarayıcı boştayken çalıştırır (desteklenmiyorsa kısa bir gecikmeyle). */
export function whenIdle(run: () => void): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(run, { timeout: 4000 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(run, 1500);
  return () => window.clearTimeout(id);
}
