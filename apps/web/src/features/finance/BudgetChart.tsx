import { useState, type KeyboardEvent, type PointerEvent } from "react";
import { formatMoney } from "@/lib/format";
import type { BudgetPoint } from "./budget-series";

const W = 320;
const H = 150;
const PAD = { top: 14, right: 12, bottom: 22, left: 60 };

const dayFormat = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "short",
  timeZone: "Europe/Istanbul",
});
const signed = (v: number) => (v > 0 ? `+${formatMoney(v)}` : formatMoney(v));

/**
 * Y ekseni: verinin aralığı, iki yanda biraz boşlukla (bütçe milyonlarken haftalık değişim
 * görünsün diye 0'dan başlamaz; çizgi grafik, alan dolgusu yok). Değişim çok küçükse aralık en az
 * bütçenin %5'i. Bütçe eksiye düşmediyse eksen 0'ın altına inmez.
 */
export function budgetDomain(values: number[]): [number, number] {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(max - min, Math.abs(max) * 0.05, 1);
  const lo = min - span * 0.15;
  return [min >= 0 ? Math.max(0, lo) : lo, max + span * 0.15];
}

/**
 * Bütçe seyri: gün sonu bütçesi, basamak çizgi (bütçe hareket olmayan günlerde değişmez). Zaman
 * ekseni gerçek tarihlere göre. Grafiğe dokunup kaydırınca (ya da ok tuşlarıyla) en yakın günün
 * bütçesi ve o günkü değişim yazılır; başta son gün seçilidir. Aynı veri tablo olarak da vardır.
 */
export function BudgetChart({ points }: { points: BudgetPoint[] }) {
  const [selected, setSelected] = useState<number | null>(null);
  if (points.length === 0) return null;

  const [lo, hi] = budgetDomain(points.map((p) => p.balance));
  const t0 = points[0]!.at;
  const t1 = points.at(-1)!.at;
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const x = (at: number) => PAD.left + (t1 > t0 ? ((at - t0) / (t1 - t0)) * innerW : innerW / 2);
  const y = (v: number) => PAD.top + innerH - ((v - lo) / (hi - lo)) * innerH;
  const line = points
    .map((p, i) =>
      i === 0
        ? `M${x(p.at).toFixed(1)},${y(p.balance).toFixed(1)}`
        : `H${x(p.at).toFixed(1)}V${y(p.balance).toFixed(1)}`,
    )
    .join("");
  const ticks = [lo, (lo + hi) / 2, hi].map((v) => Math.round(v));
  const selI = Math.min(selected ?? points.length - 1, points.length - 1);
  const sel = points[selI]!;

  const nearest = (clientX: number, el: SVGSVGElement) => {
    const r = el.getBoundingClientRect();
    const vx = ((clientX - r.left) / r.width) * W;
    let best = 0;
    points.forEach((p, i) => {
      if (Math.abs(x(p.at) - vx) < Math.abs(x(points[best]!.at) - vx)) best = i;
    });
    setSelected(best);
  };
  const onPointer = (e: PointerEvent<SVGSVGElement>) => {
    if (e.type === "pointermove" && e.buttons === 0 && e.pointerType !== "mouse") return;
    nearest(e.clientX, e.currentTarget);
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    const d = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (!d) return;
    e.preventDefault();
    setSelected(Math.max(0, Math.min(points.length - 1, selI + d)));
  };

  return (
    <figure className="m-0">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block h-auto w-full touch-pan-y outline-none"
        role="slider"
        tabIndex={0}
        aria-label="Bütçe seyri"
        aria-valuemin={0}
        aria-valuemax={points.length - 1}
        aria-valuenow={selI}
        aria-valuetext={`${dayFormat.format(sel.at)}: ${formatMoney(sel.balance)}`}
        onPointerDown={onPointer}
        onPointerMove={onPointer}
        onKeyDown={onKey}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={y(t)}
              y2={y(t)}
              stroke="var(--color-border)"
              strokeWidth={1}
            />
            <text
              x={PAD.left - 6}
              y={y(t)}
              textAnchor="end"
              dominantBaseline="middle"
              className="fill-muted text-[10px] tabular-nums"
            >
              {formatMoney(t)}
            </text>
          </g>
        ))}
        <text x={x(t0)} y={H - 6} textAnchor="start" className="fill-muted text-[10px]">
          {dayFormat.format(t0)}
        </text>
        {t1 > t0 && (
          <text x={x(t1)} y={H - 6} textAnchor="end" className="fill-muted text-[10px]">
            {dayFormat.format(t1)}
          </text>
        )}

        <path
          d={line}
          fill="none"
          stroke="var(--color-home)"
          strokeWidth={2}
          strokeLinejoin="round"
        />
        <line
          x1={x(sel.at)}
          x2={x(sel.at)}
          y1={PAD.top}
          y2={PAD.top + innerH}
          stroke="var(--color-muted)"
          strokeWidth={1}
          strokeDasharray="2 3"
        />
        <circle
          cx={x(sel.at)}
          cy={y(sel.balance)}
          r={5}
          fill="var(--color-home)"
          stroke="var(--color-surface)"
          strokeWidth={2}
        />
      </svg>
      <figcaption className="mt-1 text-center text-xs text-muted tabular-nums" aria-live="polite">
        {dayFormat.format(sel.at)} ·{" "}
        <span className="text-foreground">{formatMoney(sel.balance)}</span> ({signed(sel.change)})
      </figcaption>
      <table className="sr-only">
        <caption>Gün gün bütçe</caption>
        <thead>
          <tr>
            <th>Gün</th>
            <th>Bütçe</th>
            <th>Değişim</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.day}>
              <td>{dayFormat.format(p.at)}</td>
              <td>{formatMoney(p.balance)}</td>
              <td>{signed(p.change)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
