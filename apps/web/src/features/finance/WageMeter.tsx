import { formatMoney } from "@/lib/format";

/** Maaş / tavan çubuğu. Oran yazıyla da verilir; renk tek başına bilgi taşımaz. */
export function WageMeter({ total, cap, label }: { total: number; cap: number; label?: string }) {
  const pct = cap > 0 ? Math.round((total / cap) * 100) : 0;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-muted">{label ?? "Maaş / tavan"}</span>
        <span className="tabular-nums">
          {formatMoney(total)} / {formatMoney(cap)} · %{pct}
        </span>
      </div>
      <div
        role="meter"
        aria-label={label ?? "Maaş / tavan"}
        aria-valuemin={0}
        aria-valuemax={cap}
        aria-valuenow={total}
        aria-valuetext={`%${pct}`}
        className="h-2 overflow-hidden rounded-full bg-surface-2"
      >
        <div className="h-full rounded-full bg-home" style={{ width: `${Math.min(100, pct)}%` }} />
      </div>
    </div>
  );
}
