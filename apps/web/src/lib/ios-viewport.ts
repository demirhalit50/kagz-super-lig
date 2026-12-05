import { useEffect } from "react";

/**
 * iOS 26 Safari hatası (WebKit 297779): klavye ya da bir sistem penceresi (ör. mikrofon izni)
 * kapandıktan sonra `visualViewport.offsetTop` sıfırlanmaz; `position: fixed; bottom` ve `sticky`
 * alt çubuklar (alt menü, ses şeridi, kaydet çubuğu) ekranın ortasında takılı kalır. Kayma
 * sürerken bu çubuklar `--vv-shift` kadar aşağı itilir (`.vv-pin`). Kayma yokken, iOS dışında,
 * klavye gerçekten açıkken ve yakınlaştırılmışken değişken hiç yazılmaz: `.vv-pin` etkisizdir.
 */

export interface ViewportSample {
  innerHeight: number;
  vvHeight: number;
  vvOffsetTop: number;
  vvScale: number;
  /** Bir yazı alanı odakta (klavye açık olabilir). */
  editableFocused: boolean;
}

/** Kayma bu kadar pikselden azsa yok sayılır. */
const MIN_SHIFT = 1;
/** Görünür alanın bu oranından büyük kayma ölçüm hatasıdır, uygulanmaz. */
const MAX_SHIFT_RATIO = 0.6;
/** Kayma bu kadar sürmeden uygulanmaz (Safari değerleri geçici olarak yanlış yayınlayabilir). */
export const PIN_HOLD_MS = 200;
/** Klavye kapanınca ve görünür alan değişince yeniden ölçme gecikmeleri. */
const RECHECK_MS = [120, 400, 900];

/**
 * Alt çubukların aşağı itilmesi gereken piksel; kayma yoksa 0. Çubuklar yalnızca aşağı itilir:
 * hata hep onları yukarıda bırakır, yukarı itmek doğru çizilen çubuğu bozabilirdi.
 */
export function viewportShift(s: ViewportSample): number {
  if (s.editableFocused) return 0;
  if (Math.abs(s.vvScale - 1) > 0.01) return 0;
  const shift = s.vvOffsetTop + s.vvHeight - s.innerHeight;
  if (shift <= MIN_SHIFT) return 0;
  if (shift > s.vvHeight * MAX_SHIFT_RATIO) return 0;
  return Math.round(shift);
}

/** iPhone, iPod, iPad (masaüstü kimliğiyle gelen iPadOS dahil). Hepsi WebKit kullanır. */
export function isIosWebKit(nav: Pick<Navigator, "userAgent" | "platform" | "maxTouchPoints">) {
  return (
    /iP(hone|od|ad)/.test(nav.userAgent) || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1)
  );
}

function editableFocused(doc: Document): boolean {
  const el = doc.activeElement;
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) {
    return !["button", "checkbox", "radio", "range", "submit", "reset", "file", "color"].includes(
      el.type,
    );
  }
  return false;
}

/**
 * `--vv-shift` değişkenini kökte güncel tutar; durdurma fonksiyonu döner. Yalnızca iOS'ta ve
 * `visualViewport` varsa çalışır.
 */
export function startViewportPin(win: Window = window): () => void {
  const vv = win.visualViewport;
  if (!vv || !isIosWebKit(win.navigator)) return () => {};
  const root = win.document.documentElement;
  let applied = 0;
  let frame = 0;
  let hold: ReturnType<typeof setTimeout> | undefined;
  const timers = new Set<ReturnType<typeof setTimeout>>();

  const apply = (px: number) => {
    applied = px;
    if (px > 0) root.style.setProperty("--vv-shift", `${px}px`);
    else root.style.removeProperty("--vv-shift");
  };

  const current = () =>
    viewportShift({
      innerHeight: win.innerHeight,
      vvHeight: vv.height,
      vvOffsetTop: vv.offsetTop,
      vvScale: vv.scale,
      editableFocused: editableFocused(win.document),
    });

  const measure = () => {
    frame = 0;
    const next = current();
    if (next === 0) {
      clearTimeout(hold);
      hold = undefined;
      if (applied !== 0) apply(0);
      return;
    }
    if (next === applied) return;
    if (applied !== 0) {
      apply(next); // zaten kaymış: yeni değere hemen geç
      return;
    }
    // İlk kayma: bir süre sürüyorsa uygula (kaldırmak ise hemen).
    if (hold) return;
    hold = setTimeout(() => {
      hold = undefined;
      const again = current();
      if (again > 0) apply(again);
    }, PIN_HOLD_MS);
  };

  const schedule = () => {
    if (!frame) frame = win.requestAnimationFrame(measure);
  };
  const scheduleWithRechecks = () => {
    schedule();
    for (const ms of RECHECK_MS) {
      const t = setTimeout(() => {
        timers.delete(t);
        schedule();
      }, ms);
      timers.add(t);
    }
  };

  vv.addEventListener("resize", scheduleWithRechecks);
  vv.addEventListener("scroll", schedule);
  win.addEventListener("focusout", scheduleWithRechecks);
  win.addEventListener("pageshow", scheduleWithRechecks);
  win.addEventListener("orientationchange", scheduleWithRechecks);
  schedule();

  return () => {
    vv.removeEventListener("resize", scheduleWithRechecks);
    vv.removeEventListener("scroll", schedule);
    win.removeEventListener("focusout", scheduleWithRechecks);
    win.removeEventListener("pageshow", scheduleWithRechecks);
    win.removeEventListener("orientationchange", scheduleWithRechecks);
    if (frame) win.cancelAnimationFrame(frame);
    clearTimeout(hold);
    for (const t of timers) clearTimeout(t);
    apply(0);
  };
}

/** Uygulama iskeletinde bir kez: iOS'ta alt çubukları görünür alanın altına sabitler. */
export function useIosViewportPin() {
  useEffect(() => startViewportPin(), []);
}
