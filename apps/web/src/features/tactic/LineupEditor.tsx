import { AvailabilityTags } from "@/features/squad/Availability";
import {
  CONDITION_WARNING_BELOW,
  FORMATION_LAYOUTS,
  formLabel,
  POSITION_LABELS,
  type PlayerCondition,
  type PlayerPublic,
  type Position,
} from "@kagz/shared";
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { ConditionMeter, FormMark, type StatusMap } from "@/features/squad/PlayerStatus";
import { cn } from "@/lib/utils";
import {
  BENCH_SIZE,
  isOutOfPosition,
  positionPenalty,
  removeFromBench,
  sameSpot,
  swap,
  type LineupDraft,
  type Spot,
} from "./lineup-editor";
import { PlayerComparison, PlayerInfo } from "./PlayerCompare";

const DRAG_TYPE = "application/x-kagz-spot";

/**
 * İlk 11 ve yedek düzenleyici. Oyuncuya dokununca özellikleri görünür; ikinci bir oyuncuya
 * dokununca ikisi karşılaştırılır ve "Yer değiştir" ile yer değiştirirler (Halit isteği,
 * 2026-12-03). Boş yere dokununca seçilen oyuncu doğrudan oraya geçer. Masaüstünde sürükle-bırak
 * doğrudan yer değiştirir.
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
  const [compare, setCompare] = useState<Spot | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const byId = new Map(players.map((p) => [p.id, p]));
  const layout = FORMATION_LAYOUTS[draft.formation];
  const inLineup = new Set([...draft.slots, ...draft.bench]);
  const reserves = players.filter((p) => !inLineup.has(p.id));

  const playerAt = (spot: Spot) => {
    const id =
      spot.kind === "slot"
        ? draft.slots[spot.index]
        : spot.kind === "bench"
          ? draft.bench[spot.index]
          : spot.playerId;
    return id ? byId.get(id) : undefined;
  };
  const clear = () => {
    setSelected(null);
    setCompare(null);
  };

  const pick = (spot: Spot) => {
    if (!selected) return setSelected(spot);
    if (sameSpot(selected, spot)) return clear();
    if (compare && sameSpot(compare, spot)) return setCompare(null);
    // İki oyuncu: önce karşılaştır; boş yer: doğrudan taşı.
    if (playerAt(selected) && playerAt(spot)) return setCompare(spot);
    onChange(swap(draft, selected, spot));
    clear();
  };
  const swapCompared = () => {
    if (!selected || !compare) return;
    onChange(swap(draft, selected, compare));
    clear();
  };

  const first = selected ? playerAt(selected) : undefined;
  const second = compare ? playerAt(compare) : undefined;
  useEffect(() => {
    if (compare) panelRef.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [compare]);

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
      clear();
    },
  });

  const isSel = (spot: Spot) =>
    (!!selected && sameSpot(selected, spot)) || (!!compare && sameSpot(compare, spot));
  const selectedName = first ? `${first.firstName} ${first.lastName}` : "Boş yer";

  return (
    <div className="flex flex-col gap-4">
      <p className="min-h-5 text-sm text-muted" aria-live="polite">
        {compare
          ? 'Karşılaştırılıyor. Yer değiştirmek için "Yer değiştir" düğmesine bas.'
          : selected
            ? `Seçildi: ${selectedName}. Karşılaştırmak için başka bir oyuncuya, taşımak için boş yere dokun.`
            : "Özelliklerini görmek için oyuncuya dokun; ikinci oyuncuya dokununca karşılaştırılır."}
      </p>

      {/* Masaüstünde saha solda, oyuncu bilgisi ve karşılaştırma sağda; telefonda alt alta. */}
      <div className="flex flex-col gap-4 md:grid md:grid-cols-[minmax(0,32rem)_19rem] md:items-start md:justify-center">
        {/* Saha: alt taraf kendi kalemiz, hücum yukarı. */}
        <div
          className="relative mx-auto aspect-[68/92] w-full max-w-lg overflow-hidden rounded-lg border border-border bg-[#14301f]"
          role="group"
          aria-label={`İlk 11, ${draft.formation}`}
        >
          <PitchLines />
          {/* Oyuncular içteki alana yerleşir: köşe etiketleri ve isim sahanın kenarından taşmasın
              (4-2-3-1'de forvet ve kaleci kesiliyordu). */}
          <div className="absolute inset-x-8 top-8 bottom-10">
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
                  aria-label={`${POSITION_LABELS[slot.position]} yuvası: ${p ? `${p.firstName} ${p.lastName}` : "boş"}${off ? ", mevki dışı" : ""}${p ? `, güç ${p.currentAbility}` : ""}${st ? `, form ${formLabel(st.form)}, kondisyon %${st.condition}` : ""}`}
                  className="absolute flex w-16 -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-0.5 outline-none"
                  style={{
                    left: `${Math.min(100, Math.max(0, slot.y * 100))}%`,
                    top: `${Math.min(100, Math.max(0, 100 - (slot.x / 0.66) * 100))}%`,
                  }}
                >
                  {/* Daire konduğu mevkiyi gösterir; güç, kondisyon ve mevki cezası dairenin
                      köşelerinde: blok kısa kalır, komşu oyuncuların yazıları üst üste binmez. */}
                  <span className="relative">
                    <span
                      className={cn(
                        "flex size-11 items-center justify-center rounded-full border-2 font-display text-xs font-bold shadow",
                        p
                          ? "border-white/80 bg-home text-white"
                          : "border-dashed border-white/60 text-white/70",
                        off && "border-warning",
                        isSel(spot) && "ring-4 ring-warning",
                      )}
                    >
                      {POSITION_LABELS[slot.position]}
                    </span>
                    {p && (
                      <span
                        className="absolute -top-1.5 -left-3 rounded bg-black/70 px-1 text-[10px] leading-4 font-semibold text-white tabular-nums"
                        title="Güç (MY)"
                      >
                        {p.currentAbility}
                      </span>
                    )}
                    {st && (
                      <span
                        className={cn(
                          "absolute -top-1.5 -right-3 rounded px-1 text-[10px] leading-4 font-semibold tabular-nums",
                          st.condition < CONDITION_WARNING_BELOW
                            ? "bg-warning text-black"
                            : "bg-black/70 text-white",
                        )}
                      >
                        %{st.condition}
                      </span>
                    )}
                    {p && <SlotPenalty player={p.position} slot={slot.position} />}
                  </span>
                  <span className="max-w-full truncate rounded bg-black/60 px-1 text-[11px] leading-4 text-white">
                    {st && st.form !== 0 && (
                      <FormMark form={st.form} className="mr-0.5 text-[10px]" />
                    )}
                    {p ? p.lastName : "boş"}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div ref={panelRef} className="scroll-mb-20 md:sticky md:top-4">
          {first && second ? (
            <PlayerComparison
              a={first}
              b={second}
              statusA={status?.[first.id]}
              statusB={status?.[second.id]}
              onSwap={swapCompared}
              onClose={clear}
            />
          ) : (
            first && <PlayerInfo player={first} status={status?.[first.id]} onClose={clear} />
          )}
          {!first && (
            <p className="hidden rounded-lg border border-dashed border-border p-3 text-xs text-muted md:block">
              Oyuncuya dokununca özellikleri burada görünür.
            </p>
          )}
        </div>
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
          {selected?.kind === "bench" && !compare && (
            <button
              type="button"
              onClick={() => {
                onChange(removeFromBench(draft, selected.index));
                clear();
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
      {status && <ConditionMeter value={status.condition} />}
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

export function PitchLines() {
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

/**
 * Dairenin sağ alt köşesinde, oyuncu kendi mevkisinde değilse otomatik dizilimin kullandığı ceza
 * (mesafeye göre −3 / −6 / −12 / −18 / −25, GAME_DESIGN › Mevki dışı oynama; kaleci yuvası ×).
 */
function SlotPenalty({ player, slot }: { player: Position; slot: Position }) {
  const pen = positionPenalty(player, slot);
  if (pen === 0) return null;
  return (
    <span
      className="absolute -right-3 -bottom-1 rounded bg-warning px-1 text-[10px] leading-4 font-semibold text-black tabular-nums"
      aria-label={`Kendi mevkisi ${POSITION_LABELS[player]}, ceza ${pen >= 1000 ? "kaleci değil" : pen}`}
    >
      {pen >= 1000 ? "×" : `−${pen}`}
    </span>
  );
}
