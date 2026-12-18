import { Pin, Check } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { cn } from "@/lib/utils";

type Shortcut = { to: string; label: string; icon: ReactNode };
const limit = 3;
function readPins(key: string) {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(list)
      ? [...new Set(list.filter((v): v is string => typeof v === "string"))].slice(0, limit)
      : [];
  } catch {
    return [];
  }
}
export function PinnedLinks({
  userId,
  links,
  pending,
}: {
  userId: string;
  links: Shortcut[];
  pending?: ReadonlySet<string>;
}) {
  const key = "kagz.pins.v1." + userId;
  const [saved, setSaved] = useState(() => readPins(key));
  const [draft, setDraft] = useState<string[] | null>(null);
  const [temporary, setTemporary] = useState(false);
  const pins = saved.flatMap((to) => links.filter((l) => l.to === to));
  function save() {
    if (!draft) return;
    setSaved(draft);
    try {
      localStorage.setItem(key, JSON.stringify(draft));
      setTemporary(false);
    } catch {
      setTemporary(true);
    }
    setDraft(null);
  }
  return (
    <>
      <div className="flex min-h-11 items-center justify-between gap-2">
        <h2 className="font-display text-base font-semibold">Hızlı erişim</h2>
        <button
          type="button"
          className="flex min-h-11 items-center gap-1 text-xs font-semibold text-home"
          aria-expanded={!!draft}
          onClick={() => setDraft(draft ? null : pins.map((p) => p.to))}
        >
          <Pin className="size-4" aria-hidden />
          {draft ? "Vazgeç" : pins.length ? "Sabitleri düzenle" : "Kısayol sabitle"}
        </button>
      </div>
      {temporary && (
        <p role="status" className="text-xs text-muted">
          Tarayıcı kaydetmeye izin vermedi. Seçim bu sayfada geçerli.
        </p>
      )}
      {draft ? (
        <div className="mb-3 rounded-xl border border-border bg-surface p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-sm text-muted" aria-live="polite">
              En fazla 3 kısayol · {draft.length}/3
            </p>
            <button
              type="button"
              className="min-h-11 rounded-lg bg-home px-4 text-sm font-semibold text-background"
              onClick={save}
            >
              Kaydet
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {links.map((l) => {
              const active = draft.includes(l.to);
              return (
                <button
                  type="button"
                  key={l.to}
                  aria-pressed={active}
                  disabled={!active && draft.length >= limit}
                  onClick={() =>
                    setDraft(active ? draft.filter((t) => t !== l.to) : [...draft, l.to])
                  }
                  className={cn(
                    "flex min-h-11 items-center justify-center gap-1 rounded-lg border px-1 text-xs disabled:opacity-50",
                    active ? "border-home bg-home/10 text-home" : "border-border",
                  )}
                >
                  {active && <Check className="size-4 shrink-0" aria-hidden />}
                  {l.label}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        pins.length > 0 && (
          <div className="mb-3 grid grid-cols-3 gap-2" role="group" aria-label="Sabitlediklerin">
            {pins.map((l) => (
              <Link
                key={l.to}
                to={l.to}
                className="relative flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg border border-home/30 bg-home/10 px-1 py-2 text-center text-xs font-semibold sm:flex-row sm:gap-2 [&_svg]:size-5 [&_svg]:text-home"
              >
                {l.icon}
                {l.label}
                {pending?.has(l.to) && (
                  <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-danger">
                    <span className="sr-only">Bekleyen iş var</span>
                  </span>
                )}
              </Link>
            ))}
          </div>
        )
      )}
    </>
  );
}
