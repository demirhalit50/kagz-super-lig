import type { ReactNode } from "react";
import { ChevronDown, Info } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Uzun açıklamayı sayfanın üstünden alıp tek dokunuşla açılan bir satıra koyar: sayfada tek
 * cümlelik özet kalır, ayrıntıyı isteyen açar. Kapalıyken de ekran okuyucu başlığı okur;
 * `details` olduğu için tuş takımıyla (Enter/boşluk) açılır.
 */
export function HowItWorks({
  title = "Nasıl çalışır?",
  children,
  className,
}: {
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <details className={cn("group rounded-lg border border-border/70 bg-surface/50", className)}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-sm text-muted [&::-webkit-details-marker]:hidden">
        <Info className="size-4 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">{title}</span>
        <ChevronDown
          className="size-4 shrink-0 transition-transform group-open:rotate-180"
          aria-hidden
        />
      </summary>
      <div className="flex flex-col gap-2 px-3 pb-3 text-sm text-muted">{children}</div>
    </details>
  );
}
