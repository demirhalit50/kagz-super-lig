/**
 * Telefonda maç ekranını yataya almak (GAME_DESIGN > Maç izleme kuralları).
 *
 * Tarayıcılar ekranı yalnızca tam ekrandayken ve bir kullanıcı dokunuşundan sonra döndürebilir
 * (Android Chrome destekler, iPhone Safari desteklemez). Desteklenmeyen yerlerde
 * `.landscape-stage` CSS'i dik tutulan telefonda içeriği 90° döndürür (index.css).
 */
type LockableOrientation = ScreenOrientation & { lock?: (o: "landscape") => Promise<void> };

export function isTouchPhone(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(pointer: coarse) and (max-width: 1024px)").matches
  );
}

/** Dokunmatik telefonda tam ekran + yatay kilidi dener. Başarısız olursa sessizce vazgeçer. */
export async function enterLandscape(el: HTMLElement | null): Promise<void> {
  if (!el || !isTouchPhone()) return;
  try {
    if (!document.fullscreenElement && el.requestFullscreen) {
      await el.requestFullscreen({ navigationUI: "hide" });
    }
    const orientation = screen.orientation as LockableOrientation | undefined;
    await orientation?.lock?.("landscape");
  } catch {
    // Desteklenmiyor (ör. iPhone): CSS döndürmesi devreye girer.
  }
}
