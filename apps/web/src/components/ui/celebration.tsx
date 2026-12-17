import { PartyPopper, Sparkles } from "lucide-react";
import type { CSSProperties } from "react";
import { dismissCelebration, useCelebration } from "@/lib/celebrate";
import { cn } from "@/lib/utils";

/** Konfeti renkleri: kulüp rengi, altın ve tema renkleri. */
const COLORS = [
  "var(--club-color, var(--color-primary))",
  "var(--color-warning)",
  "var(--color-success)",
  "var(--color-home)",
  "var(--color-away)",
  "#ffffff",
];

/** Parçalar her seferinde aynı dağılır (rastgelelik yok: sıra numarasından türetilir). */
function pieces(count: number) {
  return Array.from({ length: count }, (_, i) => {
    const a = (i * 137.5) % 100; // altın açıyla yayılım
    return {
      left: `${a}%`,
      delay: `${(i % 9) * 70}ms`,
      duration: `${1500 + ((i * 53) % 900)}ms`,
      color: COLORS[i % COLORS.length]!,
      drift: `${((i * 29) % 80) - 40}px`,
      spin: `${360 + ((i * 97) % 540)}deg`,
      wide: i % 3 === 0,
    };
  });
}

/**
 * Kutlama katmanı (`lib/celebrate.ts`): konfeti yukarıdan dökülür, ortada kısa bir kart belirir.
 * Dokunmaları engellemez; karta dokununca kapanır. "Hareketi azalt" açıkken konfeti çizilmez
 * (`index.css` › `.confetti`), yalnızca kart görünür.
 */
export function CelebrationLayer() {
  const c = useCelebration();
  if (!c) return null;
  const big = c.size === "big";
  const Icon = big ? PartyPopper : Sparkles;
  return (
    <div
      key={c.id}
      className="pointer-events-none fixed inset-0 z-[80] flex items-start justify-center overflow-hidden"
    >
      <div aria-hidden="true" className="absolute inset-0">
        {pieces(big ? 42 : 18).map((p, i) => (
          <span
            key={i}
            className={cn("confetti absolute -top-4 block", p.wide ? "h-2 w-3" : "size-2")}
            style={
              {
                left: p.left,
                backgroundColor: p.color,
                animationDelay: p.delay,
                animationDuration: p.duration,
                "--confetti-drift": p.drift,
                "--confetti-spin": p.spin,
              } as CSSProperties
            }
          />
        ))}
      </div>
      <button
        type="button"
        onClick={dismissCelebration}
        className={cn(
          "celebration-card pointer-events-auto relative flex max-w-[min(22rem,calc(100%-2rem))] items-center gap-3 rounded-xl border border-warning/60 bg-surface-2 px-4 py-3 text-left shadow-xl shadow-black/50",
          big ? "mt-[22dvh]" : "mt-[calc(4.5rem+env(safe-area-inset-top))]",
        )}
      >
        <Icon className={cn("shrink-0 text-warning", big ? "size-8" : "size-6")} aria-hidden />
        <span role="status" className="min-w-0">
          <span className={cn("block font-display font-bold", big ? "text-xl" : "text-base")}>
            {c.title}
          </span>
          {c.subtitle && (
            <span className="mt-0.5 block text-sm text-muted [overflow-wrap:anywhere]">
              {c.subtitle}
            </span>
          )}
        </span>
      </button>
    </div>
  );
}
