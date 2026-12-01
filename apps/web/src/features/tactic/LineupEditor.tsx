import { AvailabilityTags } from "@/features/squad/Availability";
import {
  CONDITION_WARNING_BELOW,
  FORMATION_LAYOUTS,
  formLabel,
  POSITION_LABELS,
  type PlayerCondition,
  type PlayerPublic,
} from "@kagz/shared";
import { useState, type DragEvent, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { ConditionMeter, FormMark, type StatusMap } from "@/features/squad/PlayerStatus";
import { cn } from "@/lib/utils";
import {
  BENCH_SIZE,
  isOutOfPosition,
  removeFromBench,
  sameSpot,
  swap,
  type LineupDraft,
  type Spot,
} from "./lineup-editor";

const DRAG_TYPE = "application/x-kagz-spot";

/**
 * İlk 11 ve yedek düzenleyici. Telefonda dokun-seç: iki yere sırayla dokununca oyuncular yer
 * değiştirir. Masaüstünde aynı işlem sürükle-bırakla da yapılır.
 */
export function LineupEditor({
  draft,
  players,
  status,
  onChange,
}: {
  draft: LineupDraft;
  players: PlayerPublic[];
  /** Günün formu ve kondisyon; verilirse sahada ve listelerde gösterilir. */
  status?: StatusMap;
  onChange: (next: LineupDraft) => void;
}) {
  const [selected, setSelected] = useState<Spot | null>(null);
  const byId = new Map(players.map((p) => [p.id, p]));
  const layout = FORMATION_LAYOUTS[draft.formation];
  const inLineup = new Set([...draft.slots, ...draft.bench]);
  const reserves = players.filter((p) => !inLineup.has(p.id));

  const pick = (spot: Spot) => {
    if (!selected) return setSelected(spot);
    if (sameSpot(selected, spot)) return setSelected(null);
    onChange(swap(draft, selected, spot));
    setSelected(null);
  };

  const dnd = (spot: Spot) => ({
    draggable: true,
    onDragStart: (e: DragEvent) => {
      e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(spot));
      e.dataTransfer.effectAllowed = "move";
    },
    onDragOver: (e: DragEvent) => {
      if (e.dataTransfer.types.includes(DRAG_TYPE)) e.preventDefault();
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      const from = JSON.parse(e.dataTransfer.getData(DRAG_TYPE)) as Spot;
      onChange(swap(draft, from, spot));
      setSelected(null);
    },
  });

  const isSel = (spot: Spot) => !!selected && sameSpot(selected, spot);
  const selectedName = (() => {
    if (!selected) return null;
    const id =
      selected.kind === "slot"
        ? draft.slots[selected.index]
        : selected.kind === "bench"
          ? draft.bench[selected.index]
          : selected.playerId;
    const p = id ? byId.get(id) : undefined;
    return p ? `${p.firstName} ${p.lastName}` : "Boş yer";
  })();

  return (
    <div className="flex flex-col gap-4">
      <p className="min-h-5 text-sm text-muted" aria-live="polite">
        {selected
          ? `Seçildi: ${selectedName}. Yer değiştireceği oyuncuya ya da boş yere dokun.`
          : "Yer değiştirmek için iki oyuncuya sırayla dokun."}
      </p>

      {/* Saha: alt taraf kendi kalemiz, hücum yukarı. */}
      <div
        className="relative mx-auto aspect-[68/70] w-full max-w-md overflow-hidden rounded-lg border border-border bg-[#14301f]"
        role="group"
        aria-label={`İlk 11, ${draft.formation}`}
      >
        <PitchLines />
        {layout.map((slot, i) => {
          const id = draft.slots[i];
          const p = id ? byId.get(id) : undefined;
          const spot: Spot = { kind: "slot", index: i };
          const off = p && isOutOfPosition(p.position, slot.position);
          const st = p ? status?.[p.id] : undefined;
          return (
            <button
              key={i}
              type="button"
              {...dnd(spot)}
              onClick={() => pick(spot)}
              aria-pressed={isSel(spot)}
              aria-label={`${POSITION_LABELS[slot.position]} yuvası: ${p ? `${p.firstName} ${p.lastName}` : "boş"}${off ? ", mevki dışı" : ""}${st ? `, form ${formLabel(st.form)}, kondisyon %${st.condition}` : ""}`}
              className="absolute flex w-16 -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-0.5 outline-none"
              style={{
                left: `${Math.min(92, Math.max(8, slot.y * 100))}%`,
                top: `${Math.min(94, Math.max(6, 100 - (slot.x / 0.66) * 100))}%`,
              }}
            >
              <span
                className={cn(
                  "flex size-11 items-center justify-center rounded-full border-2 font-display text-sm font-bold tabular-nums shadow",
                  p
                    ? "border-white/80 bg-home text-white"
                    : "border-dashed border-white/60 text-white/70",
                  off && "border-warning",
                  isSel(spot) && "ring-4 ring-warning",
                )}
              >
                {p ? (p.shirtNumber ?? "–") : POSITION_LABELS[slot.position]}
              </span>
              <span className="max-w-full truncate rounded bg-black/50 px-1 text-[11px] leading-4 text-white">
                {st && st.form !== 0 && <FormMark form={st.form} className="mr-0.5 text-[10px]" />}
                {p ? p.lastName : POSITION_LABELS[slot.position]}
              </span>
              {st && st.condition < CONDITION_WARNING_BELOW && (
                <span className="rounded bg-warning px-1 text-[10px] leading-4 font-semibold text-black tabular-nums">
                  %{st.condition}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <section aria-label="Yedekler">
        <h2 className="mb-2 text-sm font-semibold">
          Yedekler{" "}
          <span className="font-normal text-muted">
            {draft.bench.length} / {BENCH_SIZE}
          </span>
        </h2>
        <ul className="flex flex-col gap-1.5">
          {Array.from({ length: BENCH_SIZE }, (_, i) => {
            const id = draft.bench[i];
            const p = id ? byId.get(id) : undefined;
            // Boş yerlerden yalnızca ilki hedef olur (sıra boşluksuz tutulur).
            if (!p && i > draft.bench.length) return null;
            const spot: Spot = { kind: "bench", index: i };
            return (
              <li key={i}>
                {p ? (
                  <PlayerRow
                    player={p}
                    status={status?.[p.id]}
                    selected={isSel(spot)}
                    onClick={() => pick(spot)}
                    dnd={dnd(spot)}
                  />
                ) : (
                  <EmptyRow selected={isSel(spot)} onClick={() => pick(spot)} dnd={dnd(spot)}>
                    Boş yedek yeri
                  </EmptyRow>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-label="Kadro dışı">
        <div className="mb-2 flex min-h-11 items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">
            Kadro dışı <span className="font-normal text-muted">{reserves.length} oyuncu</span>
          </h2>
          {selected?.kind === "bench" && (
            <button
              type="button"
              onClick={() => {
                onChange(removeFromBench(draft, selected.index));
                setSelected(null);
              }}
              className="min-h-11 rounded-md border border-border px-3 text-sm hover:bg-surface-2"
            >
              Kadro dışına al
            </button>
          )}
        </div>
        {reserves.length === 0 ? (
          <p className="text-sm text-muted">Herkes ilk 11'de ya da yedekte.</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {reserves.map((p) => {
              const spot: Spot = { kind: "reserve", playerId: p.id };
              return (
                <li key={p.id}>
                  <PlayerRow
                    player={p}
                    status={status?.[p.id]}
                    selected={isSel(spot)}
                    onClick={() => pick(spot)}
                    dnd={dnd(spot)}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

interface Dnd {
  draggable: boolean;
  onDragStart: (e: DragEvent) => void;
  onDragOver: (e: DragEvent) => void;
  onDrop: (e: DragEvent) => void;
}

function PlayerRow({
  player,
  status,
  selected,
  onClick,
  dnd,
}: {
  player: PlayerPublic;
  status?: PlayerCondition;
  selected: boolean;
  onClick: () => void;
  dnd: Dnd;
}) {
  return (
    <button
      type="button"
      {...dnd}
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        "flex min-h-11 w-full items-center gap-3 rounded-md border bg-surface px-3 text-left text-sm",
        selected ? "border-warning ring-2 ring-warning" : "border-border hover:bg-surface-2",
      )}
    >
      <span className="w-6 text-center font-display font-bold text-muted tabular-nums">
        {player.shirtNumber ?? "–"}
      </span>
      <span className="min-w-0 flex-1 truncate">
        {player.firstName} {player.lastName}
      </span>
      <AvailabilityTags player={player} compact />
      {status && <FormMark form={status.form} />}
      {status && (
        <ConditionMeter value={status.condition} className="hidden min-[400px]:inline-flex" />
      )}
      <Badge variant="outline">{POSITION_LABELS[player.position]}</Badge>
      <span className="w-7 text-right font-display font-bold tabular-nums">
        {player.currentAbility}
      </span>
    </button>
  );
}

function EmptyRow({
  selected,
  onClick,
  dnd,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  dnd: Dnd;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      {...dnd}
      draggable={false}
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        "flex min-h-11 w-full items-center rounded-md border border-dashed px-3 text-left text-sm text-muted",
        selected ? "border-warning ring-2 ring-warning" : "border-border hover:bg-surface-2",
      )}
    >
      {children}
    </button>
  );
}

function PitchLines() {
  return (
    <svg
      viewBox="0 0 68 70"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 size-full"
      aria-hidden="true"
    >
      <g fill="none" stroke="rgba(255,255,255,0.25)" strokeWidth="0.4">
        {/* Orta çizgi ve orta yuvarlak (x = 0.5 → üstten ~%24) */}
        <line x1="0" y1="17" x2="68" y2="17" />
        <circle cx="34" cy="17" r="9.15" />
        {/* Ceza sahası ve kale alanı (alt) */}
        <rect x="13.84" y="53.5" width="40.32" height="16.5" />
        <rect x="24.84" y="64.5" width="18.32" height="5.5" />
      </g>
    </svg>
  );
}
