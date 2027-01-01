import { POSITION_LABELS } from "@kagz/shared";
import { useState } from "react";
import { AbilityBadge } from "@/components/AbilityBadge";
import { AvailabilityTags, isAvailable } from "@/features/squad/Availability";
import { ConditionMeter, type StatusMap } from "@/features/squad/PlayerStatus";
import { cn } from "@/lib/utils";
import type { Spot, SwapOption } from "./lineup-editor";

/** İlk bakışta gösterilen satır sayısı; kalanı "Tümünü göster" ile açılır. */
const VISIBLE = 5;

const gainText = (g: number) => (g > 0 ? `+${g}` : g < 0 ? `−${-g}` : "±0");

/**
 * Hızlı değişiklik (kullanıcı isteği, 2026-12-08: "daha elverişli"). İlk 11'den biri seçilince
 * "Yerine kim?": yedek ve kadro dışı oyuncular, o yuvaya en uygun olandan başlayarak. Yedek ya da
 * kadro dışı biri seçilince "Kimin yerine?": girebileceği ilk 11 yuvaları. Dolu bir yuvada
 * karşılaştırmayı açar. Fark: yuvadaki güç (MY − mevki cezası) ne kadar değişir.
 */
export function QuickSwap({
  mode,
  options,
  status,
  onChoose,
}: {
  mode: "slot" | "player";
  options: SwapOption[];
  status?: StatusMap;
  onChoose: (spot: Spot) => void;
}) {
  const [all, setAll] = useState(false);
  const title = mode === "slot" ? "Yerine kim?" : "Kimin yerine?";
  const shown = all ? options : options.slice(0, VISIBLE);
  return (
    <section aria-label={title} className="flex flex-col gap-1.5">
      <h4 className="flex items-baseline justify-between gap-2 text-xs font-semibold tracking-wide text-muted uppercase">
        {title}
        <span className="font-normal tracking-normal normal-case">Fark: güç ve mevki cezası</span>
      </h4>
      {options.length === 0 ? (
        <p className="text-sm text-muted">
          {mode === "slot"
            ? "Yedeklerde ve kadro dışında bu yuvaya girebilecek oyuncu yok."
            : "Bu oyuncu ilk 11'de hiçbir yuvaya giremiyor."}
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {shown.map((o) => (
            <li key={mode === "slot" ? o.player.id : `slot-${(o.spot as { index: number }).index}`}>
              {mode === "slot" ? (
                <CandidateRow option={o} status={status} onChoose={onChoose} />
              ) : (
                <SlotRow option={o} onChoose={onChoose} />
              )}
            </li>
          ))}
        </ul>
      )}
      {options.length > VISIBLE && (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          className="min-h-11 rounded-md text-sm text-home hover:bg-surface-2"
        >
          {all ? "Daha az göster" : `Tümünü göster (${options.length})`}
        </button>
      )}
    </section>
  );
}

function Gain({ value }: { value: number }) {
  return (
    <span
      className={cn(
        "w-8 shrink-0 text-right text-xs font-semibold tabular-nums",
        value > 0 ? "text-success" : value < 0 ? "text-danger" : "text-muted",
      )}
    >
      {gainText(value)}
    </span>
  );
}

function Penalty({ value }: { value: number }) {
  if (value === 0) return null;
  return (
    <span className="rounded bg-warning px-1 text-[11px] leading-4 font-semibold text-black tabular-nums">
      −{value}
    </span>
  );
}

/** "Yerine kim?" satırı: aday oyuncu. */
function CandidateRow({
  option: o,
  status,
  onChoose,
}: {
  option: SwapOption;
  status?: StatusMap;
  onChoose: (spot: Spot) => void;
}) {
  const p = o.player;
  const st = status?.[p.id];
  const where = o.spot.kind === "bench" ? "Yedek" : "Kadro dışı";
  return (
    <button
      type="button"
      onClick={() => onChoose(o.spot)}
      aria-label={`${p.firstName} ${p.lastName} (${where}, ${POSITION_LABELS[p.position]}, güç ${p.currentAbility}${o.penalty ? `, mevki cezası ${o.penalty}` : ""}) karşılaştır, fark ${gainText(o.gain)}`}
      className={cn(
        "flex min-h-12 w-full items-center gap-2 rounded-md border border-border bg-surface px-2 py-1 text-left hover:bg-surface-2",
        !isAvailable(p) && "opacity-70",
      )}
    >
      <AbilityBadge value={p.currentAbility} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">
          {p.firstName} {p.lastName}
        </span>
        <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
          <span className="font-display font-bold">{POSITION_LABELS[p.position]}</span>
          <span>{where}</span>
          <Penalty value={o.penalty} />
          <AvailabilityTags player={p} compact />
          {st && <ConditionMeter value={st.condition} />}
        </span>
      </span>
      <Gain value={o.gain} />
    </button>
  );
}

/** "Kimin yerine?" satırı: ilk 11 yuvası ve orada oynayan. */
function SlotRow({ option: o, onChoose }: { option: SwapOption; onChoose: (spot: Spot) => void }) {
  const c = o.current;
  return (
    <button
      type="button"
      onClick={() => onChoose(o.spot)}
      aria-label={`${POSITION_LABELS[o.slotPosition]}: ${c ? `${c.firstName} ${c.lastName} (güç ${c.currentAbility})` : "boş yuva"}${c ? " karşılaştır" : " yerleştir"}${o.penalty ? `, mevki cezası ${o.penalty}` : ""}, fark ${gainText(o.gain)}`}
      className="flex min-h-12 w-full items-center gap-2 rounded-md border border-border bg-surface px-2 py-1 text-left hover:bg-surface-2"
    >
      <span className="w-9 shrink-0 font-display text-xs font-bold text-muted">
        {POSITION_LABELS[o.slotPosition]}
      </span>
      {c ? <AbilityBadge value={c.currentAbility} /> : <span className="min-w-8" />}
      <span className="min-w-0 flex-1 truncate text-sm">
        {c ? `${c.firstName} ${c.lastName}` : "Boş yuva"}
      </span>
      <Penalty value={o.penalty} />
      <Gain value={o.gain} />
    </button>
  );
}
