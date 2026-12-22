import { Volume2, VolumeX } from "lucide-react";
import { soundEngine } from "@/lib/audio/engine";
import { cn } from "@/lib/utils";
import { useSoundPrefs } from "./hooks";

/**
 * Maçın ve 3D tekrarın üstündeki ses düğmesi (Burak isteği, 2026-12-22): ses varsayılan kapalı
 * olduğu için çoğu menajer marşları ve gol müziğini hiç duymuyordu. Kapalıyken yazıyla görünür,
 * açıkken küçük bir simgeye iner.
 */
export function MatchSoundButton({ className }: { className?: string }) {
  useSoundPrefs();
  const on = soundEngine().matchSoundOn();
  return (
    <button
      type="button"
      onClick={() => soundEngine().setMatchSound(!on)}
      aria-label={on ? "Maç sesini kapat" : "Maç sesini aç"}
      className={cn(
        "flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-full text-xs font-bold backdrop-blur-sm",
        on ? "bg-slate-950/45 text-white/80" : "bg-slate-950/85 px-3 text-cyan-300",
        className,
      )}
    >
      {on ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}
      {!on && "Sesi aç"}
    </button>
  );
}
