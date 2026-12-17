import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { Emblem } from "./Logo";

/** Açılış yazısı (Halit, 2026-12-04). */
export const INTRO_TEXT = "Hemu Bira Presents";

/** Açılış ekranının bu cihazdaki ilk açılışta tam görünür kaldığı süre (ms). */
export const INTRO_DURATION_MS = 2000;

/**
 * Bu cihazda daha önce görüldüyse kalma süresi (ms): yazı yine çıkar ama oyuna girişi 2 saniye
 * bekletmez (arayüz incelemesi, madde 15).
 */
export const INTRO_RETURN_MS = 900;

/** Kaybolma geçişi (ms); bu sürede ekran dokunmaları engellemez. */
const FADE_OUT_MS = 300;

const SEEN_KEY = "kagz.introSeen";
/** Cihazda (tarayıcıda) en az bir kez görüldü mü: kalıcı depolamada tutulur. */
const DEVICE_KEY = "kagz.introSeenOnce";

/** Bu sekmede açılış gösterildi mi? Depolama kapalıysa (gizli pencere vb.) gösterilir. */
function alreadySeen(): boolean {
  try {
    return sessionStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

/** Bu cihazda daha önce gösterildi mi? Depolama kapalıysa ilk açılış sayılır (tam süre). */
function seenOnDevice(): boolean {
  try {
    return localStorage.getItem(DEVICE_KEY) === "1";
  } catch {
    return false;
  }
}

function markSeen() {
  try {
    sessionStorage.setItem(SEEN_KEY, "1");
    localStorage.setItem(DEVICE_KEY, "1");
  } catch {
    // Depolama yoksa bir sonraki yenilemede yine gösterilir; zararı yok.
  }
}

type Phase = "shown" | "leaving" | "gone";

/**
 * Site her açıldığında (sekme başına bir kez) "Hemu Bira Presents" gösterir: cihazdaki ilk
 * açılışta yaklaşık 2 saniye, sonrakilerde 1 saniyeden kısa. Dokununca ya da bir tuşa basınca
 * geçilir; sayfalar arasında gezerken tekrar çıkmaz.
 */
export function IntroSplash() {
  const [phase, setPhase] = useState<Phase>(() => (alreadySeen() ? "gone" : "shown"));
  const [duration] = useState(() => (seenOnDevice() ? INTRO_RETURN_MS : INTRO_DURATION_MS));
  const quick = duration < INTRO_DURATION_MS;

  useEffect(() => {
    if (phase !== "shown") return;
    markSeen();
    const timer = window.setTimeout(() => setPhase("leaving"), duration);
    const skip = () => setPhase("leaving");
    window.addEventListener("keydown", skip);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", skip);
    };
  }, [phase, duration]);

  useEffect(() => {
    if (phase !== "leaving") return;
    const timer = window.setTimeout(() => setPhase("gone"), FADE_OUT_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  if (phase === "gone") return null;
  const leaving = phase === "leaving";

  return (
    <div
      role="dialog"
      aria-modal={!leaving}
      aria-label={INTRO_TEXT}
      onClick={() => setPhase("leaving")}
      className={cn(
        "fixed inset-0 z-[100] flex cursor-pointer flex-col items-center justify-center gap-5 bg-background px-4 transition-opacity duration-300",
        leaving && "pointer-events-none opacity-0",
      )}
    >
      <Emblem
        className={cn(
          "size-16",
          quick
            ? "motion-safe:animate-[intro-rise_0.4s_ease-out_both]"
            : "motion-safe:animate-[intro-rise_0.8s_ease-out_both]",
        )}
      />
      <p
        className={cn(
          "text-center font-display text-3xl font-bold tracking-tight md:text-5xl",
          quick
            ? "motion-safe:animate-[intro-rise_0.4s_0.08s_ease-out_both]"
            : "motion-safe:animate-[intro-rise_0.8s_0.15s_ease-out_both]",
        )}
      >
        <span className="text-home">Hemu Bira</span> <span className="text-away">Presents</span>
      </p>
      <span className="text-xs text-muted">Geçmek için dokun</span>
    </div>
  );
}
