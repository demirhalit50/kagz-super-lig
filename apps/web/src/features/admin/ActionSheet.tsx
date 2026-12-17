import { ShieldCheck, X } from "lucide-react";
import { useEffect, useId, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { SheetPill, useSheetDrag } from "@/components/ui/sheet";

/**
 * Admin işlemi onay penceresi: telefonda alttan açılan sayfa, geniş ekranda ortada pencere.
 * Her işlemin herkese açık işlem kaydına düşeceğini hatırlatır.
 */
export function ActionSheet({
  title,
  children,
  submitLabel,
  submitting,
  canSubmit = true,
  error,
  publicLog = true,
  onSubmit,
  onClose,
}: {
  title: string;
  children: ReactNode;
  submitLabel: string;
  submitting?: boolean;
  canSubmit?: boolean;
  error?: string | null;
  /** Herkese açık işlem kaydı uyarısı (admin işlemleri için; menajer işlemlerinde kapatılır). */
  publicLog?: boolean;
  onSubmit: () => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const drag = useSheetDrag<HTMLFormElement>(onClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (canSubmit && !submitting) onSubmit();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-6">
      <div
        className="sheet-backdrop absolute inset-0 bg-black/60"
        aria-hidden="true"
        onClick={onClose}
      />
      <form
        ref={drag.panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={submit}
        className="sheet-panel relative flex max-h-[90dvh] w-full max-w-md flex-col gap-3 overflow-y-auto rounded-t-xl border border-border bg-surface p-4 md:rounded-xl"
      >
        <SheetPill />
        <div {...drag.handleProps} className="flex items-center justify-between gap-2">
          <h2 id={titleId} className="font-display text-lg font-bold">
            {title}
          </h2>
          <Button type="button" variant="ghost" size="icon" aria-label="Kapat" onClick={onClose}>
            <X />
          </Button>
        </div>
        {children}
        {publicLog && (
          <p className="flex gap-2 text-xs text-muted">
            <ShieldCheck className="size-4 shrink-0 text-success" aria-hidden />
            Bu işlem herkese açık işlem kaydına düşer ve silinemez.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="submit" disabled={!canSubmit || submitting}>
            {submitting ? "Gönderiliyor…" : submitLabel}
          </Button>
        </div>
      </form>
    </div>
  );
}

export const fieldClass =
  "flex min-h-11 w-full rounded-md border border-border bg-background px-3 py-2 text-base text-foreground";
