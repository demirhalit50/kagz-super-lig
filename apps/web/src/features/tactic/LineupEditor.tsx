import { AvailabilityTags } from "@/features/squad/Availability";
import {
  CONDITION_WARNING_BELOW,
  POSITION_LABELS,
  type KitDesign,
  type PlayerCondition,
  type PlayerPublic,
} from "@kagz/shared";
import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { ArrowLeftRight } from "lucide-react";
import { AbilityBadge } from "@/components/AbilityBadge";
import { useSheetDrag } from "@/components/ui/sheet";
import { FormMark, MoraleMark, type StatusMap } from "@/features/squad/PlayerStatus";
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
import { PitchView, PlayerFace, type Dnd } from "./PitchView";
import { QuickSwap } from "./QuickSwap";

export { PitchLines } from "./PitchView";

const DRAG_TYPE = "application/x-kagz-spot";
/** Seçilen oyuncuyla alttan açılan panel arasında bırakılan boşluk (px). */
const PANEL_GAP = 12;

/**
 * İlk 11 ve yedek düzenleyici (kullanıcı isteği, 2026-12-08: daha elverişli ve pürüzsüz).
 *
 * - Oyuncuya dokununca bilgisi ve hızlı değişiklik listesi açılır: ilk 11'den biri için
 *   "Yerine kim?", yedek ya da kadro dışı biri için "Kimin yerine?"; aday seçimi karşılaştırmayı açar.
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
  const [compared, setCompared] = useState<Spot | null>(null);
  const [note, setNote] = useState<SwapNote | null>(null);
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
    setCompared(null);
    setSelected(null);
  };
  // Alt panel lg'ye kadar alttan açılır: aşağı çekince seçim kapanır.
  const drag = useSheetDrag(clear, { ref: panelRef, wideFrom: 1024 });

  /** Yer değiştirir; yedekten ya da kadro dışından sahaya giren olursa kısa not ve "Geri al". */
  const apply = (from: Spot, to: Spot) => {
    if (sameSpot(from, to)) return;
    const a = playerAt(from);
    const b = playerAt(to);
    const [into, outOf] = from.kind === "slot" ? [b, a] : to.kind === "slot" ? [a, b] : [];
    const crossing = (from.kind === "slot") !== (to.kind === "slot");
    setNote(
      crossing && into ? { into, out: outOf, before: draft, seq: (note?.seq ?? 0) + 1 } : null,
    );
    onChange(swap(draft, from, to));
    clear();
  };
  const pick = (spot: Spot) => {
    if (!selected) return setSelected(spot);
    if (sameSpot(selected, spot)) return clear();
    if (!playerAt(selected) || !playerAt(spot)) return apply(selected, spot);
    setCompared(compared && sameSpot(compared, spot) ? null : spot);
  };
  const touch = useTouchDrag(apply);

  const first = selected ? playerAt(selected) : undefined;
  const second = compared ? playerAt(compared) : undefined;

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    panel.scrollTop = 0;
    if (getComputedStyle(panel).position === "sticky" && panel.getBoundingClientRect().top < 0) {
      panel.scrollIntoView?.({ block: "start" });
    }
  }, [first?.id, second?.id]);

  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      clear();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected]);
  // Telefonda panel alttan açılıp sahanın altını örter: seçilen oyuncu panelin altında kalıyorsa
  // sayfa, oyuncu panelin hemen üstüne gelecek kadar kayar. (`offsetTop` açılış kaymasından
  // etkilenmez; geniş ekranda panel sabit değildir, hiçbir şey kaymaz.)
  useEffect(() => {
    const panel = panelRef.current;
    const picked = rootRef.current?.querySelector<HTMLElement>(
      'button[draggable="true"][aria-pressed="true"]',
    );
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
      apply(from, spot);
    },
    onPointerDown: playerAt(spot) ? (e) => touch.start(e, spot, playerAt(spot)!) : undefined,
  });

  const isSel = (spot: Spot) =>
    (!!selected && sameSpot(selected, spot)) || (!!compared && sameSpot(compared, spot));
  const selectedName = first ? `${first.firstName} ${first.lastName}` : "Boş yer";

  const quick =
    selected && first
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
          gainFor={
            quick?.mode === "player"
              ? (index) =>
                  quick.options.find((o) => o.spot.kind === "slot" && o.spot.index === index)
                    ?.gain ?? null
              : undefined
          }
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
            {second && compared && selected ? (
              <PlayerComparison
                a={first}
                b={second}
                statusA={status?.[first.id]}
                statusB={status?.[second.id]}
                onClose={clear}
                onBack={() => setCompared(null)}
                onSwap={
                  selected.kind === "reserve" && compared.kind === "reserve"
                    ? undefined
                    : () => apply(selected, compared)
                }
              />
            ) : (
              <PlayerInfo
                player={first}
                status={status?.[first.id]}
                onClose={clear}
                attributesCollapsed
              >
                {quick && (
                  <QuickSwap
                    // Seçim değişince "Tümünü göster" kapanır.
                    key={JSON.stringify(selected)}
                    mode={quick.mode}
                    options={quick.options}
                    status={status}
                    onChoose={pick}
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
            Bir oyuncu seçerek özellik altıgenini aç. İkinci oyuncuyu seçerek kıyasla.
          </p>
        )}
      </div>

      {/* İpucu sahanın altında: telefonda saha ilk ekranda, sekmelerin hemen altında başlar. */}
      <p className="min-h-5 text-xs text-muted" aria-live="polite">
        {second
          ? `${selectedName} ile ${second.firstName} ${second.lastName} karşılaştırılıyor.`
          : selected
            ? first
              ? `${selectedName} seçildi. Kıyaslamak için başka bir oyuncuya dokun.`
              : "Boş yer seçildi. Oraya koymak istediğin oyuncuya dokun."
            : "Karşılaştırmak için iki oyuncu seç. Hızlı değişiklik için sürükle ve bırak."}
      </p>

      <SwapToast
        note={note}
        onUndo={() => {
          if (note) onChange(note.before);
          setNote(null);
        }}
        onDone={() => setNote(null)}
      />

      <section aria-label="Yedekler">
        <h2 className="mb-2 flex items-baseline justify-between text-sm font-semibold">
          <span>
            Yedek kulübesi{" "}
            <span className="font-normal text-muted">
              {draft.bench.length} / {BENCH_SIZE}
            </span>
          </span>
          <span className="text-xs font-normal text-muted">Basılı tut, sahaya sürükle</span>
        </h2>
        <ul className="-mx-4 flex snap-x gap-2 overflow-x-auto px-4 pt-2 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
          {Array.from({ length: BENCH_SIZE }, (_, i) => {
            const id = draft.bench[i];
            const p = id ? byId.get(id) : undefined;
            // Boş yerlerden yalnızca ilki hedef olur (sıra boşluksuz tutulur).
            if (!p && i > draft.bench.length) return null;
            const spot: Spot = { kind: "bench", index: i };
            return (
              <li key={p ? p.id : `empty-${i}`} className="shrink-0 snap-start">
                <BenchCard
                  player={p}
                  spot={spot}
                  kit={kit}
                  status={p ? status?.[p.id] : undefined}
                  selected={isSel(spot)}
                  dragging={!!p && touch.draggingId === p.id}
                  onClick={() => pick(spot)}
                  dnd={dnd(spot)}
                />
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
          <ul className="-mx-4 flex snap-x gap-2 overflow-x-auto px-4 pt-2 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
            {reserves.map((p) => {
              const spot: Spot = { kind: "reserve", playerId: p.id };
              return (
                <li key={p.id} className="shrink-0 snap-start">
                  <BenchCard
                    player={p}
                    spot={spot}
                    kit={kit}
                    status={status?.[p.id]}
                    selected={isSel(spot)}
                    dragging={touch.draggingId === p.id}
                    onClick={() => pick(spot)}
                    dnd={dnd(spot)}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {belowPitch}

      {touch.ghost}
    </div>
  );
}

interface SwapNote {
  into: PlayerPublic;
  out: PlayerPublic | undefined;
  /** Değişiklikten önceki dizilim ("Geri al"). */
  before: LineupDraft;
  seq: number;
}

/** Sahaya giren oyuncunun notu: kim girdi, kim çıktı, güç farkı; birkaç saniye sonra kaybolur. */
function SwapToast({
  note,
  onUndo,
  onDone,
}: {
  note: SwapNote | null;
  onUndo: () => void;
  onDone: () => void;
}) {
  useEffect(() => {
    if (!note) return;
    const t = window.setTimeout(onDone, 6000);
    return () => window.clearTimeout(t);
  }, [note, onDone]);
  if (!note) return null;
  const diff = note.out ? note.into.currentAbility - note.out.currentAbility : null;
  return (
    <div
      role="status"
      aria-label="Oyuncu değişikliği"
      className="flex min-h-12 items-center gap-3 rounded-lg border border-warning/50 bg-surface px-3 py-2 text-sm"
    >
      <ArrowLeftRight className="size-4 shrink-0 text-warning" aria-hidden />
      <span className="min-w-0 flex-1">
        <b>{note.into.lastName}</b> girdi
        {note.out && (
          <>
            , <b>{note.out.lastName}</b> çıktı
          </>
        )}
        {diff !== null && diff !== 0 && (
          <span className={cn("ml-1 font-semibold", diff > 0 ? "text-success" : "text-danger")}>
            · güç {diff > 0 ? `+${diff}` : `−${-diff}`}
          </span>
        )}
      </span>
      <button
        type="button"
        onClick={onUndo}
        className="min-h-11 shrink-0 rounded-md border border-border px-3 text-sm hover:bg-surface-2"
      >
        Geri al
      </button>
    </div>
  );
}

/**
 * Yedek ve kadro dışı kartı: 3D yüz, sağ üstte güç (MY), altında soyadı ve sayıyla kondisyon.
 * Sakat ya da cezalı oyuncunun etiketi kartın altında yazar.
 */
function BenchCard({
  player,
  spot,
  kit,
  status,
  selected,
  dragging,
  onClick,
  dnd,
}: {
  player: PlayerPublic | undefined;
  spot: Spot;
  kit: KitDesign;
  status?: PlayerCondition;
  selected: boolean;
  dragging: boolean;
  onClick: () => void;
  dnd: Dnd;
}) {
  const low = status && status.condition < CONDITION_WARNING_BELOW;
  return (
    <button
      type="button"
      {...dnd}
      draggable={!!player}
      data-spot={JSON.stringify(spot)}
      onClick={onClick}
      aria-pressed={selected}
      aria-label={
        player
          ? `${player.firstName} ${player.lastName} (${POSITION_LABELS[player.position]}, güç ${player.currentAbility}${status ? `, kondisyon %${status.condition}` : ""})`
          : "Boş yedek yeri"
      }
      className={cn(
        "flex w-[4.75rem] flex-col items-center gap-0.5 rounded-lg border bg-surface px-1 pt-2 pb-1.5 select-none [-webkit-touch-callout:none]",
        selected ? "border-warning ring-2 ring-warning" : "border-border hover:bg-surface-2",
        !player && "min-h-[7.5rem] justify-center border-dashed",
        dragging && "opacity-30",
      )}
    >
      {player ? (
        <>
          <span className="relative">
            <PlayerFace player={player} kit={kit} className="size-11" />
            <span className="absolute -top-1 -left-2 rounded bg-black/70 px-1 font-display text-[10px] leading-4 font-bold text-white/90">
              {POSITION_LABELS[player.position]}
            </span>
            <AbilityBadge
              value={player.currentAbility}
              size="sm"
              className="absolute -top-1 -right-2 shadow-sm"
            />
          </span>
          <span className="mt-0.5 max-w-full truncate text-[11px] leading-4 font-medium">
            {player.lastName}
          </span>
          {status && (
            <span className="flex items-center gap-1 text-[11px] leading-4">
              <FormMark form={status.form} className="text-[11px]" />
              <MoraleMark level={status.morale.level} className="size-3.5" />
              <span
                aria-label={`Kondisyon %${status.condition}`}
                className={cn(
                  "font-display font-bold tabular-nums",
                  low ? "text-warning" : "text-muted",
                )}
              >
                %{status.condition}
              </span>
            </span>
          )}
          <AvailabilityTags player={player} compact />
        </>
      ) : (
        <span className="text-[11px] text-muted">Boş yer</span>
      )}
    </button>
  );
}

/**
 * Dokunmatik sürükle-bırak: oyuncuya basılı tutunca (0,25 sn) kart parmağı izler; bir yuvanın ya
 * da kartın üstünde bırakınca yer değiştirir. Kısa dokunuş eskisi gibi seçer; parmak hemen
 * kayarsa şerit kayar. Fare için tarayıcının kendi sürükle-bırakı kullanılır.
 */
function useTouchDrag(onDrop: (from: Spot, to: Spot) => void) {
  const [drag, setDrag] = useState<{
    from: Spot;
    player: PlayerPublic;
    x: number;
    y: number;
  } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const suppressClick = useRef(false);

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) =>
      setDrag((d) => (d ? { ...d, x: e.clientX, y: e.clientY } : d));
    // Sürüklerken sayfa kaymasın.
    const block = (e: TouchEvent) => e.preventDefault();
    const end = (e: PointerEvent) => {
      const el = document
        .elementsFromPoint(e.clientX, e.clientY)
        .find((n) => n instanceof HTMLElement && n.closest("[data-spot]"))
        ?.closest<HTMLElement>("[data-spot]");
      const to = el?.dataset.spot ? (JSON.parse(el.dataset.spot) as Spot) : null;
      const from = drag.from;
      setDrag(null);
      suppressClick.current = true;
      window.setTimeout(() => (suppressClick.current = false), 50);
      if (to) onDrop(from, to);
    };
    const cancel = () => setDrag(null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("touchmove", block, { passive: false });
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("touchmove", block);
    };
    // Yalnızca sürükleme başlayıp bitince yeniden bağlanır.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!drag]);

  // Sürükleme bitince gelen tıklamayı yut (seçim açılmasın).
  useEffect(() => {
    const swallow = (e: MouseEvent) => {
      if (!suppressClick.current) return;
      e.stopPropagation();
      e.preventDefault();
    };
    window.addEventListener("click", swallow, true);
    return () => window.removeEventListener("click", swallow, true);
  }, []);

  const start = (e: ReactPointerEvent<HTMLElement>, from: Spot, player: PlayerPublic) => {
    if (e.pointerType !== "touch") return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const cancel = () => {
      window.clearTimeout(timer.current);
      window.removeEventListener("pointermove", early);
      window.removeEventListener("pointerup", cancel);
      window.removeEventListener("pointercancel", cancel);
    };
    const early = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) cancel();
    };
    window.addEventListener("pointermove", early);
    window.addEventListener("pointerup", cancel);
    window.addEventListener("pointercancel", cancel);
    timer.current = window.setTimeout(() => {
      cancel();
      navigator.vibrate?.(15);
      setDrag({ from, player, x: x0, y: y0 });
    }, 250);
  };

  const ghost = drag ? (
    <div
      aria-hidden
      className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-1/2 scale-110 -rotate-6 drop-shadow-[0_12px_14px_rgba(0,0,0,0.8)]"
      style={{ left: drag.x, top: drag.y }}
    >
      <span className="flex flex-col items-center rounded-lg border-2 border-warning bg-surface px-2 py-1.5">
        <span className="font-display text-lg font-bold">{drag.player.currentAbility}</span>
        <span className="text-[11px] font-semibold">{drag.player.lastName}</span>
      </span>
    </div>
  ) : null;

  return { start, ghost, draggingId: drag?.player.id ?? null };
}
