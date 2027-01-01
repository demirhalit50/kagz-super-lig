import { ArrowLeftRight, SlidersHorizontal, Tv, X, type LucideIcon } from "lucide-react";
import { useId, useRef, useState, type ReactNode } from "react";

export type CoachPanels = { tactics: ReactNode; bench: ReactNode };
type Tool = { id: string; label: string; icon: LucideIcon; select: () => void };

export function BroadcastDesk({
  pitch,
  controls,
  tools,
  analysis,
  panel,
  items,
  coach,
}: {
  pitch: ReactNode;
  controls: ReactNode;
  tools: ReactNode;
  analysis: ReactNode;
  panel: string;
  items: Tool[];
  coach?: CoachPanels;
}) {
  const [mode, setMode] = useState<"analysis" | keyof CoachPanels | null>(null);
  const id = useId();
  const tv = useRef<HTMLButtonElement | null>(null);
  const buttons: Tool[] = [
    ...items.map((item) => ({
      ...item,
      select: () => {
        item.select();
        setMode("analysis");
      },
    })),
    ...(coach
      ? [
          {
            id: "tactics",
            label: "Taktik",
            icon: SlidersHorizontal,
            select: () => setMode("tactics"),
          },
          {
            id: "bench",
            label: "Değişiklik",
            icon: ArrowLeftRight,
            select: () => setMode("bench"),
          },
        ]
      : []),
  ];
  const active = buttons.find((b) => b.id === (mode === "analysis" ? panel : mode));
  function close() {
    setMode(null);
    tv.current?.focus();
  }
  return (
    <div
      data-broadcast-desk=""
      className="flex flex-col gap-2 match-wide:h-full"
      onKeyDown={(event) => {
        if (active && event.key === "Escape" && !event.defaultPrevented) {
          event.stopPropagation();
          close();
        }
      }}
    >
      <div
        role="tabpanel"
        id={id}
        aria-label={active?.label ?? "Yayın"}
        className="relative flex min-h-0 flex-col gap-2 match-wide:flex-1 match-wide:flex-row"
      >
        {pitch}
        {active && (
          <aside
            aria-label={active.label}
            className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-white/10 bg-surface shadow-xl match-wide:@max-[60rem]:absolute match-wide:@max-[60rem]:inset-y-0 match-wide:@max-[60rem]:right-0 match-wide:@max-[60rem]:z-20 match-wide:@max-[60rem]:w-[min(90%,22rem)] @[60rem]:w-[clamp(20rem,29%,24rem)]"
          >
            <div className="flex shrink-0 items-center gap-2 border-b border-white/10 bg-slate-950/40 pl-4 font-semibold">
              <active.icon aria-hidden className="size-4 text-teal-300" />
              {active.label}
              <button
                type="button"
                onClick={close}
                aria-label="Paneli kapat"
                className="ml-auto grid size-11 place-items-center hover:text-teal-300"
              >
                <X aria-hidden className="size-5" />
              </button>
            </div>
            {mode === "analysis"
              ? analysis
              : mode && (
                  <div
                    key={mode}
                    className="max-h-80 overflow-y-auto overscroll-contain p-3 match-wide:max-h-none"
                  >
                    {coach?.[mode]}
                  </div>
                )}
          </aside>
        )}
      </div>
      <div className="flex shrink-0 items-center justify-between gap-2">
        <div className="min-w-0 flex-1 overflow-x-auto">{controls}</div>
        {tools}
      </div>
      <div
        role="tablist"
        onKeyDown={(event) => {
          const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
          if (!keys.includes(event.key)) return;
          const tabs = Array.from(
            event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
          );
          const index = tabs.findIndex((tab) => tab === event.target);
          if (index < 0) return;
          event.preventDefault();
          const next =
            event.key === "Home"
              ? 0
              : event.key === "End"
                ? tabs.length - 1
                : (index + (event.key === "ArrowLeft" ? -1 : 1) + tabs.length) % tabs.length;
          if (index !== next) {
            tabs[next]?.focus();
            tabs[next]?.click();
          }
        }}
        aria-label="Maç görünümü"
        className="flex shrink-0 gap-1 overflow-x-auto rounded-xl border border-white/10 bg-slate-950 p-1 text-xs font-semibold text-slate-200"
      >
        {[{ id: "tv", label: "Yayın", icon: Tv, select: () => setMode(null) }, ...buttons].map(
          ({ id: key, label, icon: Icon, select }) => {
            const selected = key === (active?.id ?? "tv");
            return (
              <button
                key={key}
                type="button"
                ref={key === "tv" ? tv : undefined}
                role="tab"
                tabIndex={selected ? 0 : -1}
                aria-selected={selected}
                aria-controls={id}
                className="inline-flex min-h-11 grow shrink-0 items-center justify-center gap-1.5 rounded-lg px-1.5 @[58rem]:px-3 hover:bg-white/10 aria-selected:bg-teal-200 aria-selected:text-slate-950"
                onClick={() => {
                  if (selected) setMode(null);
                  else select();
                }}
              >
                <Icon className="hidden size-4 @[58rem]:block" aria-hidden />
                {label}
              </button>
            );
          },
        )}
      </div>
    </div>
  );
}
