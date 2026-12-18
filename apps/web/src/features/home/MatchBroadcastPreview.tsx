import { ChevronDown, Video } from "lucide-react";
import { useId, useState } from "react";
import before from "./pitch-before.webp";
import after from "./pitch-after.webp";

export function MatchBroadcastPreview() {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <section
      className="overflow-hidden rounded-xl border border-home/25 bg-linear-to-r from-home/10 to-surface"
      aria-label="3D maç yayını"
    >
      <button
        type="button"
        aria-controls={id}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-12 w-full items-center gap-2 px-3 py-2 text-left hover:bg-home/5 sm:gap-3 sm:px-4"
      >
        <Video aria-hidden className="size-4 shrink-0 text-home" />
        <span className="text-sm font-semibold">3D maç yayını</span>
        <span className="hidden text-xs text-muted md:inline">
          Yeni tribünler ve oyuncu hareketleri
        </span>
        <span className="ml-auto text-xs font-semibold text-home">
          {open ? "Kapat" : "Farkı gör"}
        </span>
        <ChevronDown
          aria-hidden
          className={open ? "size-4 rotate-180 text-home" : "size-4 text-home"}
        />
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <div className="px-3 pb-3 sm:px-4 sm:pb-4">
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  [before, "Önce", "Seyrek tribünler"],
                  [after, "Şimdi", "Dolu üst tribün, bayraklar ve çim gölgeleri"],
                ] as const
              ).map(([src, label, alt]) => (
                <figure key={label} className="relative overflow-hidden rounded-lg">
                  <img src={src} width={656} height={408} alt={alt} className="w-full" />
                  <figcaption className="absolute bottom-1 left-1 rounded bg-slate-950/90 px-2 py-1 text-xs font-semibold text-white sm:bottom-2 sm:left-2">
                    {label}
                  </figcaption>
                </figure>
              ))}
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted">
              Aynı deneme maçından iki görüntü. Canlı maçta Yayın, Geniş ve Yakın kameraları
              arasında geçiş yapabilirsin. 3D desteklenmiyorsa maç 2D açılır.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
