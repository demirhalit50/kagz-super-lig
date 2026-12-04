import type { ReactNode } from "react";
import { useChangeCount } from "@/hooks/useChangeCount";
import { cn } from "@/lib/utils";

/**
 * `value` değişince içeriği kısa bir an vurgulanır: `pop` büyür (skor), `flash` arkası parlar
 * (teklif). İlk görünüşte vurgu yok; "hareketi azalt" açıksa hiç yok (`index.css`).
 */
export function ChangeHighlight({
  value,
  effect = "pop",
  className,
  children,
}: {
  value: unknown;
  effect?: "pop" | "flash";
  className?: string;
  children: ReactNode;
}) {
  const changes = useChangeCount(value);
  return (
    <span
      key={changes}
      className={cn(
        effect === "pop" ? "inline-block" : "rounded",
        changes > 0 && (effect === "pop" ? "value-pop" : "value-flash"),
        className,
      )}
    >
      {children}
    </span>
  );
}
