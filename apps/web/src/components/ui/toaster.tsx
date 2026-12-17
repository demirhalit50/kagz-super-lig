import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import { dismissToast, useToasts, type ToastTone } from "@/lib/toast";
import { cn } from "@/lib/utils";

const ICON: Record<ToastTone, typeof Info> = {
  success: CircleCheck,
  error: CircleAlert,
  info: Info,
};
const TONE: Record<ToastTone, string> = {
  success: "border-success/50 [&>svg:first-child]:text-success",
  error: "border-danger/60 [&>svg:first-child]:text-danger",
  info: "border-border [&>svg:first-child]:text-primary",
};

/**
 * Bildirim şeridi: telefonda üst başlığın hemen altında, geniş ekranda sağ üstte. Alt menüyü,
 * kaydet çubuğunu ve klavyeyi örtmez. Satıra dokununca kapanır; kendi kendine de söner.
 * Ekran okuyucu satırı okur (`role="status"`, hata için `alert`).
 */
export function Toaster() {
  const toasts = useToasts();
  return (
    <div
      aria-label="Bildirimler"
      className="pointer-events-none fixed inset-x-0 top-[calc(3.5rem+env(safe-area-inset-top)+0.5rem)] z-[70] flex flex-col items-center gap-2 px-3 md:inset-x-auto md:top-4 md:right-4 md:items-end md:px-0"
    >
      {toasts.map((t) => {
        const Icon = ICON[t.tone];
        return (
          <div
            key={t.id}
            role={t.tone === "error" ? "alert" : "status"}
            className={cn(
              "toast-in pointer-events-auto flex min-h-11 w-full max-w-md items-center gap-2.5 rounded-lg border bg-surface-2 py-1.5 pr-1 pl-3 text-sm font-medium shadow-lg shadow-black/40 md:w-80",
              TONE[t.tone],
            )}
          >
            <Icon className="size-5 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{t.message}</span>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              aria-label="Bildirimi kapat"
              className="flex size-11 shrink-0 items-center justify-center rounded-md text-muted hover:text-foreground"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        );
      })}
    </div>
  );
}
