import {
  ATTRIBUTE_LABELS,
  GOALKEEPING_ATTRIBUTES,
  MENTAL_ATTRIBUTES,
  PERSONALITY_DESCRIPTIONS,
  PERSONALITY_LABELS,
  PHYSICAL_ATTRIBUTES,
  POSITION_LABELS,
  TECHNICAL_ATTRIBUTES,
  type AttributeChanges,
  type AttributeKey,
  type PlayerCondition,
  type PlayerPublic,
} from "@kagz/shared";
import { ArrowDown, ArrowUp, ChevronRight, X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { Link } from "react-router";
import { AttributeMeter } from "@/components/AbilityBadge";
import { Badge } from "@/components/ui/badge";
import { SheetPill, useSheetDrag } from "@/components/ui/sheet";
import { SeasonRatingLine } from "@/features/match/RatingBadge";
import { AttributeRadar } from "@/features/player/AttributeRadar";
import { cn } from "@/lib/utils";
import { fullName, readAttribute } from "./player-utils";
import { displayAttribute } from "@/lib/attribute-scale";
import { nationality } from "./portrait-pool";
import { PlayerStatusDetail } from "./PlayerStatus";
import { abilityTone } from "@/lib/rating";
import { MarketValueLine } from "@/features/player/MarketValue";

const GROUPS: { title: string; keys: readonly AttributeKey[] }[] = [
  { title: "Teknik", keys: TECHNICAL_ATTRIBUTES },
  { title: "Zihinsel", keys: MENTAL_ATTRIBUTES },
  { title: "Fiziksel", keys: PHYSICAL_ATTRIBUTES },
  { title: "Kalecilik", keys: GOALKEEPING_ATTRIBUTES },
];

/** Kalecide kalecilik özellikleri başa alınır. */
export function orderedGroups(player: Pick<PlayerPublic, "position">) {
  if (player.position !== "GK") return GROUPS;
  return [GROUPS[3]!, ...GROUPS.slice(0, 3)];
}

/**
 * Oyuncu kartı: telefonda alttan açılan, masaüstünde ortada duran pencere.
 * Esc, arka plan ya da kapat düğmesi kapatır. Gizli değerler yok; potansiyel yalnızca aralık.
 */
export function PlayerSheet({
  player,
  note,
  status,
  footer,
  onClose,
}: {
  player: PlayerPublic;
  note?: string;
  /** Günün formu ve kondisyon (yalnızca kendi kulübünde). */
  status?: PlayerCondition;
  footer?: ReactNode;
  onClose: () => void;
}) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const drag = useSheetDrag(onClose);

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
        className="sheet-panel pb-safe relative max-h-[88dvh] w-full overflow-y-auto rounded-t-xl border border-border bg-surface md:max-w-lg md:rounded-xl"
      >
        <div
          {...drag.handleProps}
          className="sticky top-0 flex items-start gap-3 border-b border-border bg-surface p-4"
        >
          <SheetPill />
          <span className="font-display text-2xl font-bold text-muted tabular-nums">
            {player.shirtNumber ?? "–"}
          </span>
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="truncate text-lg font-bold">
              {fullName(player)}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
              <Badge variant="outline">{POSITION_LABELS[player.position]}</Badge>
              <span>Milliyet · {nationality}</span>
              {note && <span className="text-foreground">{note}</span>}
            </div>
          </div>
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

        <div className="flex flex-col gap-4 p-4">
          <dl className="grid grid-cols-4 gap-2 text-center">
            <Fact
              label="MY"
              value={
                <span className={abilityTone(player.currentAbility)}>{player.currentAbility}</span>
              }
              strong
            />
            <Fact
              label="Potansiyel"
              value={`${player.potentialRange.min}–${player.potentialRange.max}`}
            />
            <Fact label="Yaş" value={player.age} />
            <Fact label="Kişilik" value={PERSONALITY_LABELS[player.personality]} small />
          </dl>
          <p className="-mt-2 text-xs text-muted">
            {PERSONALITY_LABELS[player.personality]}: {PERSONALITY_DESCRIPTIONS[player.personality]}
          </p>
          <SeasonRatingLine rating={player.seasonRating} />
          <MarketValueLine value={player.marketValue} />

          {status && <PlayerStatusDetail status={status} />}

          <AttributeRadar player={player} />
          <AttributeGroups player={player} />

          <p className="text-xs text-muted">
            Potansiyel kesin değil, tahmini bir aralık. Antrenörün oyuncu tanıması arttıkça daralır.
          </p>
          <Link
            to={`/players/${player.id}`}
            className="flex min-h-11 items-center justify-between rounded-md border border-border px-3 text-sm font-medium hover:bg-surface-2"
          >
            Profili aç (sezon sezon MY)
            <ChevronRight className="size-4 text-muted" aria-hidden />
          </Link>
          {footer}
        </div>
      </div>
    </div>
  );
}

/** Dört özellik grubu (kalecide kalecilik başta). Oyuncu kartı ve profil sayfası kullanır. */
export function AttributeGroups({
  player,
  compact,
  changes,
}: {
  player: PlayerPublic;
  /** Dar panel (dizilim ekranı): iki sütun, küçük yazı. */
  compact?: boolean;
  /** Gelişim okları: son haftalarda değişen özellikler (oyuncu profili). */
  changes?: AttributeChanges;
}) {
  return (
    <div
      className={cn(
        "grid",
        compact ? "grid-cols-2 gap-x-3 gap-y-2" : "grid-cols-1 gap-4 sm:grid-cols-2",
      )}
    >
      {orderedGroups(player).map((g) => (
        <section key={g.title} aria-label={g.title}>
          <h3
            className={cn(
              "mb-1 font-semibold tracking-wide text-muted uppercase",
              compact ? "text-[11px]" : "text-xs",
            )}
          >
            {g.title}
          </h3>
          <dl>
            {g.keys.map((key) => {
              const v = readAttribute(player.attributes, key);
              return (
                <div
                  key={key}
                  className={cn(
                    "flex items-center justify-between gap-1 border-b border-border/50",
                    compact ? "py-0.5 text-xs" : "py-1.5 text-sm",
                  )}
                >
                  <dt className="truncate text-muted">{ATTRIBUTE_LABELS[key]}</dt>
                  <dd className="flex items-center gap-1.5">
                    {changes && <ChangeArrow delta={changes.changes[key]} weeks={changes.weeks} />}
                    <AttributeMeter raw={v} compact={compact} />
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>
      ))}
    </div>
  );
}

/** Özelliğin son haftalardaki değişimi: yeşil yukarı ya da kırmızı aşağı ok ve miktar. */
function ChangeArrow({ delta, weeks }: { delta: number | undefined; weeks: number }) {
  if (!delta) return null;
  const up = delta > 0;
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <span
      className={cn(
        "flex items-center text-[11px] font-semibold tabular-nums",
        up ? "text-success" : "text-danger",
      )}
      aria-label={`son ${weeks} haftada ${up ? "+" : "−"}${displayAttribute(Math.abs(delta))}`}
    >
      <Icon className="size-3" aria-hidden />
      {displayAttribute(Math.abs(delta))}
    </span>
  );
}

export function Fact({
  label,
  value,
  strong,
  small,
}: {
  label: string;
  value: ReactNode;
  strong?: boolean;
  small?: boolean;
}) {
  return (
    <div className="rounded-md bg-surface-2 px-1 py-2">
      <dt className="text-[11px] text-muted">{label}</dt>
      <dd
        className={cn(
          "tabular-nums",
          strong ? "font-display text-xl font-bold" : "font-semibold",
          small && "text-xs leading-5",
        )}
      >
        {value}
      </dd>
    </div>
  );
}
