import type { ShotReading } from "@kagz/shared";
import { Gauge } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Golden ve sert kurtarıştan sonra sahanın altında kısa süre duran şut hızı şeridi (2D ve 3D ortak).
 * Skor tabelası ve olay şeridi üstte olduğu için altta, ortadadır.
 */
export function ShotStrip({
  shot,
  player,
  over3D = false,
}: {
  shot: ShotReading;
  player: string;
  /** 3D sahada altta solda topa sahip oyuncunun adı, sağda mini harita var: şerit üstlerinde durur. */
  over3D?: boolean;
}) {
  return (
    <div
      role="status"
      data-shot-strip={shot.outcome}
      className={cn(
        "pointer-events-none absolute inset-x-0 z-10 flex justify-center",
        over3D ? "bottom-12 px-28" : "bottom-2 px-12",
      )}
    >
      <div className="moment-banner flex max-w-full items-stretch overflow-hidden rounded-lg bg-slate-950/90 text-white shadow-lg ring-1 ring-white/15">
        <span
          aria-hidden
          className={cn("w-1 shrink-0", shot.side === "home" ? "bg-home" : "bg-away")}
        />
        <span className="flex min-w-0 items-center gap-2 px-2.5 py-1">
          {shot.kmh !== null && <Gauge aria-hidden className="size-4 shrink-0 text-emerald-300" />}
          <span className="shrink-0 font-display text-base leading-none font-bold tabular-nums">
            {shot.kmh === null ? "Kafa" : `${shot.kmh} km/sa`}
            <span className="text-white/60"> · </span>
            {shot.meters} m
          </span>
          <span className="min-w-0 truncate text-xs text-white/75">{player}</span>
        </span>
      </div>
    </div>
  );
}
