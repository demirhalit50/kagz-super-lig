import { Volume2, VolumeX, X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { SheetPill, useSheetDrag } from "@/components/ui/sheet";
import { soundEngine } from "@/lib/audio/engine";
import type { SoundPrefs } from "@/lib/audio/prefs";
import { cn } from "@/lib/utils";
import { useSoundPrefs } from "./hooks";

/**
 * Üst çubuktaki hoparlör düğmesi (GAME_DESIGN › Ses ve müzik): ses ayarlarını açar. Ses varsayılan
 * kapalıdır; tercih bu cihazda hatırlanır.
 */
export function SoundButton() {
  const prefs = useSoundPrefs();
  const [open, setOpen] = useState(false);
  const on = prefs.enabled;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={on ? "Ses ayarları (ses açık)" : "Ses ayarları (ses kapalı)"}
        aria-haspopup="dialog"
        className="flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-foreground"
      >
        {on ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}
      </button>
      {/* Başlığın bulanık arka planı (backdrop-filter) sabit konumlu pencereyi kendine hapseder:
          pencere doğrudan body'ye çizilir. */}
      {open &&
        createPortal(<SoundSheet prefs={prefs} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

/** Ses ayarları penceresi (başlıktaki düğme ve telefondaki hesap menüsü açar). */
export function SoundSheet({ prefs, onClose }: { prefs: SoundPrefs; onClose: () => void }) {
  const titleId = useId();
  const volumeId = useId();
  const drag = useSheetDrag(onClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const set = (patch: Partial<SoundPrefs>) => soundEngine().update(patch);
  const volume = Math.round(prefs.volume * 100);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-6">
      <div className="sheet-backdrop absolute inset-0 bg-black/60" aria-hidden onClick={onClose} />
      <div
        ref={drag.panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="sheet-panel pb-safe relative flex w-full max-w-md flex-col gap-1 rounded-t-xl border border-border bg-surface p-4 md:rounded-xl"
      >
        <SheetPill />
        <div {...drag.handleProps} className="flex items-center justify-between gap-2">
          <h2 id={titleId} className="font-display text-lg font-bold">
            Ses
          </h2>
          <Button type="button" variant="ghost" size="icon" aria-label="Kapat" onClick={onClose}>
            <X />
          </Button>
        </div>
        <ul className="divide-y divide-border">
          <SwitchRow
            title="Ses"
            description="Menüde müzik, maçta tribün ve düdük."
            on={prefs.enabled}
            onChange={(enabled) => set({ enabled })}
          />
          <li className={cn("flex flex-col gap-1 py-3", !prefs.enabled && "opacity-60")}>
            <label htmlFor={volumeId} className="flex justify-between text-sm font-medium">
              Ses seviyesi <span className="text-muted tabular-nums">%{volume}</span>
            </label>
            <input
              id={volumeId}
              type="range"
              min={0}
              max={100}
              step={5}
              value={volume}
              disabled={!prefs.enabled}
              onChange={(e) => set({ volume: Number(e.target.value) / 100 })}
              className="block h-11 w-full accent-[var(--color-home)]"
            />
          </li>
          <SwitchRow
            title="Menü müziği"
            description="Ekranlar arasında gezerken telifsiz müzik."
            on={prefs.music}
            disabled={!prefs.enabled}
            onChange={(music) => set({ music })}
          />
          <SwitchRow
            title="Arayüz sesleri"
            description="Menü ve düğmelerde hafif dokunma sesi."
            on={prefs.ui ?? false}
            disabled={!prefs.enabled}
            onChange={(ui) => set({ ui })}
          />
          <SwitchRow
            title="Maç sesleri"
            description="Maç oynarken tribün uğultusu, gol coşkusu ve hakem düdüğü."
            on={prefs.match}
            disabled={!prefs.enabled}
            onChange={(match) => set({ match })}
          />
        </ul>
        <p className="text-xs text-muted">Bu ayar yalnızca bu cihazda hatırlanır.</p>
      </div>
    </div>
  );
}

function SwitchRow({
  title,
  description,
  on,
  disabled,
  onChange,
}: {
  title: string;
  description: string;
  on: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <li className="flex items-center justify-between gap-3 py-3">
      <div>
        <p id={id} className="text-sm font-medium">
          {title}
        </p>
        <p className="text-xs text-muted">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby={id}
        disabled={disabled}
        onClick={() => onChange(!on)}
        className={cn(
          "relative h-7 w-12 shrink-0 rounded-full border transition-colors disabled:opacity-60",
          "before:absolute before:-inset-2 before:content-['']",
          on ? "border-home bg-home" : "border-border bg-surface-2",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 size-5 rounded-full bg-white transition-all",
            on ? "left-6" : "left-0.5",
          )}
        />
      </button>
    </li>
  );
}
