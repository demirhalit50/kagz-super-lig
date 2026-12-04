import { useLayoutEffect, useRef, type ReactNode } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

/** Kendi tam ekran sahnesi olan sayfalar (maç ekranı, 3D tekrar): geçiş oynamaz. */
const NO_TRANSITION = /^\/matches\//;

const reducedMotion = () =>
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Sayfa geçişi: yeni sayfa kısa bir an (200 ms) saydamdan belirir; yeni bir sayfaya gidilince
 * (geri tuşu dışında) sayfa başına kaydırılır. Yalnızca saydamlık: kayma ya da ölçek, sayfadaki
 * sabit (fixed) öğelerin yerini geçiş boyunca bozardı. "Hareketi azalt" açıksa oynamaz.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const navigationType = useNavigationType();
  const ref = useRef<HTMLDivElement>(null);
  const previous = useRef(pathname);

  useLayoutEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    if (navigationType !== "POP") window.scrollTo({ top: 0 });
    const el = ref.current;
    if (!el || typeof el.animate !== "function" || reducedMotion()) return;
    if (NO_TRANSITION.test(pathname)) return;
    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: "ease-out" });
  }, [pathname, navigationType]);

  return <div ref={ref}>{children}</div>;
}
