import { X } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { cn } from "@/lib/utils";
import { Button } from "./button";

/** Bu kadar aşağı çekilince pencere kapanır (px). */
export const SHEET_CLOSE_DISTANCE = 96;
/** Hızlı fiske: en az bu kadar çekilmiş (px) ve bu hızın (px/ms) üstündeyse kapanır. */
const FLICK_DISTANCE = 24;
const FLICK_SPEED = 0.5;

const INTERACTIVE = "button, a, input, select, textarea, [role='switch'], [role='slider']";

export interface SheetDrag<T extends HTMLElement> {
  /** Kayacak panel. */
  panelRef: RefObject<T>;
  /** Sürüklenen bölgeye (tutamaç, başlık) yayılır. */
  handleProps: {
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void;
    onPointerUp: (e: ReactPointerEvent<HTMLElement>) => void;
    onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => void;
    style: CSSProperties;
  };
}

/**
 * Alttan açılan pencereyi aşağı sürükleyerek kapatma (arayüz incelemesi, madde 13). Yalnızca
 * tutamaç ya da başlık sürüklenir; içerik kaydırması ve düğmeler etkilenmez. Yeterince çekilince
 * (ya da hızlı fiskede) pencere aşağı kayıp kapanır, yoksa yerine döner. Geniş ekranda pencere
 * ortada durduğu için sürükleme yoktur; Kapat, Escape ve dışına dokunma her yerde çalışır.
 */
export function useSheetDrag<T extends HTMLElement = HTMLDivElement>(
  onClose: () => void,
  options: {
    /** Panelin ref'i zaten varsa o kullanılır. */
    ref?: RefObject<T>;
    /** Bu genişlikten (px) itibaren pencere altta durmaz, sürükleme kapanır. */
    wideFrom?: number;
  } = {},
): SheetDrag<T> {
  const ownRef = useRef<T>(null);
  const panelRef = options.ref ?? ownRef;
  const wideFrom = options.wideFrom ?? 768;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const drag = useRef<{
    id: number;
    startY: number;
    lastY: number;
    lastT: number;
    v: number;
  } | null>(null);
  const closing = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (closing.current && clearTimeout(closing.current)), []);

  const offset = (clientY: number) => Math.max(0, clientY - (drag.current?.startY ?? clientY));

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (window.matchMedia?.(`(min-width: ${wideFrom}px)`).matches) return;
    if ((e.target as HTMLElement).closest(INTERACTIVE)) return;
    drag.current = {
      id: e.pointerId,
      startY: e.clientY,
      lastY: e.clientY,
      lastT: e.timeStamp,
      v: 0,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (panelRef.current) panelRef.current.style.transition = "none";
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dt = e.timeStamp - d.lastT;
    if (dt > 0) d.v = (e.clientY - d.lastY) / dt;
    d.lastY = e.clientY;
    d.lastT = e.timeStamp;
    if (panelRef.current) panelRef.current.style.translate = `0 ${offset(e.clientY)}px`;
  };
  const settle = (close: boolean) => {
    drag.current = null;
    const panel = panelRef.current;
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!close) {
      if (panel) {
        panel.style.transition = calm ? "none" : "translate 180ms ease-out";
        panel.style.translate = "0 0";
      }
      return;
    }
    if (!panel || calm) return onCloseRef.current();
    panel.style.transition = "translate 160ms ease-in";
    panel.style.translate = "0 100%";
    closing.current = setTimeout(() => onCloseRef.current(), 150);
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dy = offset(e.clientY);
    settle(dy > SHEET_CLOSE_DISTANCE || (dy > FLICK_DISTANCE && d.v > FLICK_SPEED));
  };
  const onPointerCancel = () => {
    if (drag.current) settle(false);
  };

  return {
    panelRef,
    handleProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      style: { touchAction: "none", userSelect: "none" },
    },
  };
}

/**
 * Başlığın üstündeki küçük çizgi: pencerenin aşağı çekilebildiğini gösterir. Sürüklenen bölge
 * `handleProps` alan başlıktır; çizgi yalnızca işarettir (panel `relative` olmalı).
 */
export function SheetPill({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute top-1.5 left-1/2 h-1 w-10 -translate-x-1/2 rounded-full bg-border md:hidden",
        className,
      )}
    />
  );
}

/** Pencerenin tepesindeki tutamaç: aşağı çekince kapanır (yalnızca telefonda görünür). */
export function SheetGrabber({
  drag,
  className,
}: {
  drag: SheetDrag<HTMLElement>;
  className?: string;
}) {
  return (
    <div
      {...drag.handleProps}
      data-sheet-grabber
      aria-hidden="true"
      className={cn(
        "flex h-6 shrink-0 cursor-grab items-center justify-center active:cursor-grabbing md:hidden",
        className,
      )}
    >
      <span className="h-1 w-10 rounded-full bg-border" />
    </div>
  );
}

/**
 * Alttan açılan pencere: telefonda alttan kayar, geniş ekranda ortada belirir (`index.css` ›
 * `.sheet-backdrop` / `.sheet-panel`). Dışına dokununca, "Kapat"la ya da Escape ile kapanır.
 * Açılınca odak pencereye geçer, kapanınca eski yerine döner; açıkken arkadaki sayfa kaymaz.
 */
export function Sheet({
  title,
  description,
  onClose,
  children,
  className,
}: {
  title: ReactNode;
  /** Başlığın altında tek satırlık açıklama. */
  description?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const drag = useSheetDrag(onClose);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-6">
      <div
        className="sheet-backdrop absolute inset-0 bg-black/60"
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        ref={drag.panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn(
          "sheet-panel pb-safe relative flex max-h-[88dvh] w-full flex-col rounded-t-xl border border-border bg-surface md:max-w-lg md:rounded-xl",
          className,
        )}
      >
        <SheetPill />
        {/* Başlık şeridi tutamaçtır: aşağı çekince pencere kapanır (düğmeler hariç). */}
        <div
          {...drag.handleProps}
          className="flex shrink-0 items-start gap-3 border-b border-border p-4"
        >
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="font-display text-lg font-bold">
              {title}
            </h2>
            {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="-mt-1 -mr-2 flex size-11 shrink-0 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-foreground"
          >
            <X className="size-5" aria-hidden />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
      </div>
    </div>
  );
}

/**
 * Onay penceresi (tarayıcının kendi onay kutusu yerine): ne olacağını söyler, "Vazgeç" ve onay
 * düğmesi sunar. Geri alınamayan işlemde `danger` onay düğmesini kırmızı yapar.
 */
export function ConfirmSheet({
  title,
  description,
  confirmLabel = "Onayla",
  danger,
  pending,
  onConfirm,
  onClose,
}: {
  title: ReactNode;
  description?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  /** İşlem sürerken düğmeler kilitlenir. */
  pending?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet title={title} onClose={onClose} className="md:max-w-sm">
      <div className="flex flex-col gap-4">
        {description && <p className="text-sm text-muted">{description}</p>}
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
            Vazgeç
          </Button>
          <Button
            type="button"
            disabled={pending}
            onClick={onConfirm}
            className={cn(danger && "bg-danger text-background hover:bg-danger/90")}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
