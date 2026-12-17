import { AvailabilityTags } from "@/features/squad/Availability";
import {
  POSITION_LABELS,
  type KitDesign,
  type PlayerCondition,
  type PlayerPublic,
} from "@kagz/shared";
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { AbilityBadge } from "@/components/AbilityBadge";
import { Badge } from "@/components/ui/badge";
import { useSheetDrag } from "@/components/ui/sheet";
import {
  ConditionMeter,
  FormMark,
  MoraleMark,
  type StatusMap,
} from "@/features/squad/PlayerStatus";
import { cn } from "@/lib/utils";
import {
  BENCH_SIZE,
  removeFromBench,
  sameSpot,
  slotCandidates,
  slotsFor,
  swap,
  type LineupDraft,
  type Spot,
} from "./lineup-editor";
import { PlayerComparison, PlayerInfo } from "./PlayerCompare";
import { PitchView, type Dnd } from "./PitchView";
import { QuickSwap } from "./QuickSwap";

export { PitchLines } from "./PitchView";

const DRAG_TYPE = "application/x-kagz-spot";
/** Seçilen oyuncuyla alttan açılan panel arasında bırakılan boşluk (px). */
const PANEL_GAP = 12;

/**
 * İlk 11 ve yedek düzenleyici (kullanıcı isteği, 2026-12-08: daha elverişli ve pürüzsüz).
 *
 * - Oyuncuya dokununca bilgisi ve hızlı değişiklik listesi açılır: ilk 11'den biri için
 *   "Yerine kim?", yedek ya da kadro dışı biri için "Kimin yerine?"; tek dokunuşla yer değiştirir.
 *   Telefonda ve tablette panel alttan açılır, seçilen oyuncu panelin üstünde kalacak şekilde sayfa
 *   kayar; geniş ekranda (1024 px ve üstü) panel sahanın yanındadır.
 * - İkinci bir oyuncuya dokununca ikisi karşılaştırılır, "Yer değiştir" ile yer değiştirirler
 *   (Halit isteği, 2026-12-03). Boş yere dokununca seçilen oyuncu doğrudan oraya geçer.
 * - Masaüstünde sürükle-bırak doğrudan yer değiştirir. Esc paneli kapatır.
 */
export function LineupEditor({
  draft,
  players,
  status,
  kit,
  onChange,
  belowPitch,
}: {
  draft: LineupDraft;
  players: PlayerPublic[];
  /** Günün formu ve kondisyon; verilirse sahada ve listelerde gösterilir. */
  status?: StatusMap;
  /** Sahadaki oyuncuların forması. */
  kit: KitDesign;
  onChange: (next: LineupDraft) => void;
  /** Sahanın hemen altında (yedeklerden önce) gösterilecek içerik: özet, forma seçimi, notlar. */
  belowPitch?: ReactNode;
}) {
  const [selected, setSelected] = useState<Spot | null>(null);
  const [compare, setCompare] = useState<Spot | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const byId = new Map(players.map((p) => [p.id, p]));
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
  // Alt panel lg'ye kadar alttan açılır: aşağı çekince seçim kapanır.
  const drag = useSheetDrag(clear, { ref: panelRef, wideFrom: 1024 });

  const pick = (spot: Spot) => {
    if (!selected) return setSelected(spot);
    if (sameSpot(selected, spot)) return clear();
    if (compare && sameSpot(compare, spot)) return setCompare(null);
    // İki oyuncu: önce karşılaştır; boş yer: doğrudan taşı.
    if (playerAt(selected) && playerAt(spot)) return setCompare(spot);
    onChange(swap(draft, selected, spot));
    clear();
  };
  const swapTo = (spot: Spot) => {
    if (!selected) return;
    onChange(swap(draft, selected, spot));
    clear();
  };

  const first = selected ? playerAt(selected) : undefined;
  const second = compare ? playerAt(compare) : undefined;

  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setSelected(null);
      setCompare(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected]);
  useEffect(() => {
    if (compare) panelRef.current?.scrollTo?.({ top: 0, behavior: "smooth" });
  }, [compare]);
  // Telefonda panel alttan açılıp sahanın altını örter: seçilen oyuncu panelin altında kalıyorsa
  // sayfa, oyuncu panelin hemen üstüne gelecek kadar kayar. (`offsetTop` açılış kaymasından
  // etkilenmez; geniş ekranda panel sabit değildir, hiçbir şey kaymaz.)
  useEffect(() => {
    const panel = panelRef.current;
    const picked = rootRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!selected || !panel || !picked) return;
    if (getComputedStyle(panel).position !== "fixed") return;
    const over = picked.getBoundingClientRect().bottom + PANEL_GAP - panel.offsetTop;
    if (over <= 0) return;
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    window.scrollBy?.({ top: over, behavior: calm ? "auto" : "smooth" });
  }, [selected]);

  const dnd = (spot: Spot): Dnd => ({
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

  const quick =
    selected && first && !compare
      ? selected.kind === "slot"
        ? { mode: "slot" as const, options: slotCandidates(draft, players, selected.index) }
        : { mode: "player" as const, options: slotsFor(draft, players, first.id) }
      : null;

  return (
    <div ref={rootRef} className="flex flex-col gap-3">
      {/* Geniş ekranda saha solda, panel sağda; telefonda ve tablette panel alttan açılır. */}
      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,32rem)_20rem] lg:items-start lg:justify-center">
        <PitchView
          draft={draft}
          players={players}
          status={status}
          kit={kit}
          isSelected={isSel}
          onPick={pick}
          dnd={dnd}
        />

        {first ? (
          <div
            ref={panelRef}
            className="sheet-panel fixed inset-x-0 bottom-[calc(4rem+var(--voice-bar,0px)+env(safe-area-inset-bottom))] z-20 max-h-[min(58dvh,32rem)] overflow-y-auto rounded-t-xl border-t border-border bg-background shadow-[0_-12px_32px_rgba(0,0,0,0.5)] md:bottom-[var(--voice-bar-md,0px)] md:left-[220px] lg:sticky lg:inset-x-auto lg:top-4 lg:bottom-auto lg:z-auto lg:max-h-[calc(100dvh-2rem)] lg:rounded-lg lg:border-0 lg:bg-transparent lg:shadow-none"
          >
            {/* Tutamaç: aşağı çekince seçim kapanır (geniş ekranda panel yanda, tutamaç yok). */}
            <div
              {...drag.handleProps}
              aria-hidden="true"
              className="flex h-5 cursor-grab items-center justify-center active:cursor-grabbing lg:hidden"
            >
              <span className="h-1 w-10 rounded-full bg-border" />
            </div>
            {first && second ? (
              <PlayerComparison
                a={first}
                b={second}
                statusA={status?.[first.id]}
                statusB={status?.[second.id]}
                onSwap={() => compare && swapTo(compare)}
                onClose={clear}
              />
            ) : (
              <PlayerInfo player={first} status={status?.[first.id]} onClose={clear}>
                {quick && (
                  <QuickSwap
                    // Seçim değişince "Tümünü göster" kapanır.
                    key={JSON.stringify(selected)}
                    mode={quick.mode}
                    options={quick.options}
                    status={status}
                    onChoose={swapTo}
                  />
                )}
                {selected?.kind === "bench" && (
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
              </PlayerInfo>
            )}
          </div>
        ) : (
          <p className="hidden rounded-lg border border-dashed border-border p-3 text-xs text-muted lg:block">
            Oyuncuya dokununca bilgisi ve yerine girebilecek oyuncular burada görünür.
          </p>
        )}
      </div>

      {/* İpucu sahanın altında: telefonda saha ilk ekranda, sekmelerin hemen altında başlar. */}
      <p className="min-h-5 text-xs text-muted" aria-live="polite">
        {compare
          ? 'Karşılaştırılıyor. Yer değiştirmek için "Yer değiştir" düğmesine bas.'
          : selected
            ? first
              ? `Seçildi: ${selectedName}. Listeden birini seç ya da karşılaştırmak için başka bir oyuncuya dokun.`
              : "Boş yer seçildi. Oraya koymak istediğin oyuncuya dokun."
            : "Oyuncuya dokun: bilgisi ve yerine girebilecekler açılır."}
      </p>

      {belowPitch}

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
              <li key={p ? p.id : `empty-${i}`}>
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
        <h2 className="mb-2 text-sm font-semibold">
          Kadro dışı <span className="font-normal text-muted">{reserves.length} oyuncu</span>
        </h2>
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

/** Yedek ve kadro dışı satırı: iki satır (isim kesilmesin), sağda renkli güç. */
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
        "flex min-h-12 w-full items-center gap-3 rounded-md border bg-surface px-3 py-1.5 text-left",
        selected ? "border-warning ring-2 ring-warning" : "border-border hover:bg-surface-2",
      )}
    >
      <span className="w-6 shrink-0 text-center font-display font-bold text-muted tabular-nums">
        {player.shirtNumber ?? "–"}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">
          {player.firstName} {player.lastName}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
          <Badge variant="outline">{POSITION_LABELS[player.position]}</Badge>
          <AvailabilityTags player={player} compact />
          {status && <FormMark form={status.form} />}
          {status && <MoraleMark level={status.morale.level} />}
          {status && <ConditionMeter value={status.condition} />}
        </span>
      </span>
      <AbilityBadge value={player.currentAbility} />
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
