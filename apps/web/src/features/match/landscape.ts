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

/**
 * Dokunmatik telefonda tam ekran + yatay kilidi dener. Başarısız olursa sessizce vazgeçer.
 *
 * Tam ekran açılıp kilit tutmazsa (tarayıcı kilidi desteklemiyor) ve telefon dik duruyorsa tam
 * ekrandan çıkılır: tarayıcı tam ekrandaki öğenin `transform`'unu kaldırdığı için CSS döndürmesi
 * orada çalışmaz, sahne dik ve bozuk kalırdı.
 */
export async function enterLandscape(el: HTMLElement | null): Promise<void> {
  if (!el || !isTouchPhone()) return;
  try {
    if (!document.fullscreenElement && el.requestFullscreen) {
      await el.requestFullscreen({ navigationUI: "hide" });
    }
  } catch {
    // Tam ekran yok (ör. iPhone): CSS döndürmesi devreye girer.
    return;
  }
  let locked = false;
  try {
    const orientation = screen.orientation as LockableOrientation | undefined;
    if (orientation?.lock) {
      await orientation.lock("landscape");
      locked = true;
    }
  } catch {
    // Kilit desteklenmiyor ya da reddedildi.
  }
  if (!locked && document.fullscreenElement && isPortrait()) {
    await document.exitFullscreen?.().catch(() => undefined);
  }
}

function isPortrait(): boolean {
  return window.matchMedia("(orientation: portrait)").matches;
}
