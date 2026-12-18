import { Download, Share2, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { downloadBlob, imageAsDataUrl, svgToPngBlob } from "@/lib/svg-image";

/**
 * Paylaşılabilir görsel penceresi (oyuncu kartı, sezon özeti kartı): SVG'yi önizler, PNG olarak
 * indirir ya da telefonun paylaşım menüsüyle gönderir. Arma görseli verilirse önce `data:` adresine
 * çevrilir (SVG resim olarak çizilirken dış adres yüklenmez).
 */
export function ShareImageDialog({
  title,
  fileName,
  shareTitle,
  crestUrl,
  awayCrestUrl,
  onClose,
  children,
}: {
  title: string;
  fileName: string;
  shareTitle: string;
  crestUrl?: string | null;
  awayCrestUrl?: string | null;
  onClose: () => void;
  children: (
    ref: RefObject<SVGSVGElement>,
    crestImage: string | null,
    awayImage: string | null,
  ) => ReactNode;
}) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [crests, setCrests] = useState<(string | null)[] | null>(null);
  const preparing = !!(crestUrl || awayCrestUrl) && !crests;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  useEffect(() => {
    if (!crestUrl && !awayCrestUrl) return;
    let live = true;
    void Promise.all(
      [crestUrl, awayCrestUrl].map((url) => (url ? imageAsDataUrl(url) : null)),
    ).then((d) => live && setCrests(d));
    return () => {
      live = false;
    };
  }, [crestUrl, awayCrestUrl]);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [onClose]);

  const run = async (mode: "download" | "share") => {
    if (!svgRef.current) return;
    setBusy(true);
    setError(null);
    try {
      const blob = await svgToPngBlob(svgRef.current, 2);
      const file = new File([blob], fileName, { type: "image/png" });
      if (mode === "share" && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: shareTitle });
      } else {
        downloadBlob(blob, fileName);
      }
    } catch (e) {
      // Paylaşımı kullanıcı kapattıysa hata sayılmaz.
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        setError("Kart oluşturulamadı. Tekrar dene.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-6">
      <div className="absolute inset-0 bg-black/60" aria-hidden="true" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="pb-safe relative max-h-[92dvh] w-full overflow-y-auto rounded-t-xl border border-border bg-surface md:max-w-md md:rounded-xl"
      >
        <div className="flex items-center gap-3 border-b border-border p-4">
          <h2 id={titleId} className="flex-1 text-lg font-bold">
            {title}
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="-m-2 flex size-11 shrink-0 items-center justify-center rounded-md text-muted hover:bg-surface-2"
          >
            <X className="size-5" />
          </button>
        </div>
        <div className="flex flex-col items-center gap-3 p-4">
          {children(svgRef, crests?.[0] ?? null, crests?.[1] ?? null)}
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <div className="grid w-full max-w-[18rem] grid-cols-2 gap-2">
            <Button
              variant="outline"
              disabled={busy || preparing}
              onClick={() => void run("download")}
            >
              <Download className="size-4" aria-hidden /> İndir
            </Button>
            <Button disabled={busy || preparing || !canShare} onClick={() => void run("share")}>
              <Share2 className="size-4" aria-hidden /> Paylaş
            </Button>
          </div>
          {!canShare && (
            <p className="text-center text-xs text-muted">
              Bu tarayıcı doğrudan paylaşmayı desteklemiyor; kartı indirip gönderebilirsin.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/** Dosya adı için sade yazı: "kagz-<parça>.png" (Türkçe harfler sadeleşir). */
export function slugFileName(text: string, fallback: string) {
  const slug = text
    .toLocaleLowerCase("tr")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `kagz-${slug || fallback}.png`;
}
