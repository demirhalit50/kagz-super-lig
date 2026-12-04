import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { Emblem } from "./Logo";

/** Açılış yazısı (Halit, 2026-12-04). */
export const INTRO_TEXT = "Hemu Bira Presents";

/** Açılış ekranının tam görünür kaldığı süre (ms). */
export const INTRO_DURATION_MS = 2000;

/** Kaybolma geçişi (ms); bu sürede ekran dokunmaları engellemez. */
const FADE_OUT_MS = 300;

const SEEN_KEY = "kagz.introSeen";

/** Bu sekmede açılış gösterildi mi? Depolama kapalıysa (gizli pencere vb.) gösterilir. */
function alreadySeen(): boolean {
  try {
    return sessionStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

function markSeen() {
  try {
    sessionStorage.setItem(SEEN_KEY, "1");
  } catch {
    // Depolama yoksa bir sonraki yenilemede yine gösterilir; zararı yok.
  }
}

type Phase = "shown" | "leaving" | "gone";

/**
 * Site her açıldığında (sekme başına bir kez) yaklaşık 2 saniye "Hemu Bira Presents" gösterir.
 * Dokununca ya da bir tuşa basınca geçilir; sayfalar arasında gezerken tekrar çıkmaz.
 */
export function IntroSplash() {
  const [phase, setPhase] = useState<Phase>(() => (alreadySeen() ? "gone" : "shown"));

  useEffect(() => {
    if (phase !== "shown") return;
    markSeen();
    const timer = window.setTimeout(() => setPhase("leaving"), INTRO_DURATION_MS);
    const skip = () => setPhase("leaving");
    window.addEventListener("keydown", skip);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", skip);
    };
  }, [phase]);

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
      <Emblem className="size-16 motion-safe:animate-[intro-rise_0.8s_ease-out_both]" />
      <p className="text-center font-display text-3xl font-bold tracking-tight motion-safe:animate-[intro-rise_0.8s_0.15s_ease-out_both] md:text-5xl">
        <span className="text-home">Hemu Bira</span> <span className="text-away">Presents</span>
      </p>
      <span className="text-xs text-muted">Geçmek için dokun</span>
    </div>
  );
}
