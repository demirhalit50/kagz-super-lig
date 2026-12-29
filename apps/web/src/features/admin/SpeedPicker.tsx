import type { LiveSpeed } from "@kagz/shared";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Yayın hızı düğmeleri (maç günü ve Salı Turnuvası). */
export function SpeedPicker({
  label,
  speeds,
  value,
  disabled,
  onPick,
}: {
  label: string;
  speeds: readonly LiveSpeed[];
  value: LiveSpeed;
  disabled: boolean;
  onPick: (speed: LiveSpeed) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="mt-2 grid grid-cols-4 gap-1.5">
      {speeds.map((speed) => {
        const active = value === speed;
        return (
          <Button
            key={speed}
            role="radio"
            aria-checked={active}
            variant={active ? "default" : "outline"}
            disabled={disabled}
            className={cn("min-h-11 px-0", active && "font-bold")}
            onClick={() => !active && onPick(speed)}
          >
            {speed}x
          </Button>
        );
      })}
    </div>
  );
}
