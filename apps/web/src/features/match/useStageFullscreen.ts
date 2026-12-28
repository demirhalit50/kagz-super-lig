import { useCallback, useEffect, useState, type RefObject } from "react";
import { enterLandscape, isTouchPhone } from "./landscape";

/** Sahne pencereyi doldururken `<html>`deki sınıf (index.css). */
const FULL_CLASS = "stage-full";

/**
 * Maç sahnesinin tam ekran düğmesi (Burak isteği, 2026-12-28). Telefonda sahneyi yatay tam ekrana
 * alır. Bilgisayarda ve tablette bütün sayfa tam ekrana geçer, sahne pencereyi doldurur: böylece
 * sayfaya açılan pencereler (hata bildir, ses) tam ekranda da görünür. Tarayıcı tam ekrana izin
 * vermezse sahne yine pencereyi kaplar. Düğme ya da Esc ile çıkılır.
 */
export function useStageFullscreen(root: RefObject<HTMLElement | null>) {
  const [full, setFull] = useState(false);

  useEffect(() => {
    const leave = () => {
      document.documentElement.classList.remove(FULL_CLASS);
      setFull(false);
    };
    const onChange = () => {
      if (document.fullscreenElement) setFull(true);
      else leave();
    };
    const onKey = (e: KeyboardEvent) => {
      // Tam ekran izni yoksa Esc'i tarayıcı değil biz karşılarız; açık pencere önce kapansın.
      if (e.key === "Escape" && !document.fullscreenElement && !e.defaultPrevented) leave();
    };
    document.addEventListener("fullscreenchange", onChange);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      window.removeEventListener("keydown", onKey);
      if (document.documentElement.classList.contains(FULL_CLASS)) {
        document.documentElement.classList.remove(FULL_CLASS);
        if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined);
      }
    };
  }, []);

  const toggle = useCallback(async () => {
    const html = document.documentElement;
    if (document.fullscreenElement || html.classList.contains(FULL_CLASS)) {
      html.classList.remove(FULL_CLASS);
      setFull(false);
      if (document.fullscreenElement) await document.exitFullscreen?.().catch(() => undefined);
      return;
    }
    if (isTouchPhone()) {
      await enterLandscape(root.current?.closest<HTMLElement>(".landscape-stage") ?? null);
      return;
    }
    html.classList.add(FULL_CLASS);
    setFull(true);
    await html.requestFullscreen?.({ navigationUI: "hide" }).catch(() => undefined);
  }, [root]);

  return { full, toggle };
}
