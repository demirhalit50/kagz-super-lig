import type { AbilityHistoryPoint } from "@kagz/shared";
import { useState } from "react";
import { abilityTone } from "@/lib/rating";
import { cn } from "@/lib/utils";

const W = 320;
const H = 150;
const PAD = { top: 22, right: 16, bottom: 24, left: 28 };

/** Y ekseni: verinin 5 puan dışına, 10'un katlarına yuvarlanmış 0–100 arası aralık. */
export function abilityDomain(values: number[]): [number, number] {
  const lo = Math.max(0, Math.floor((Math.min(...values) - 5) / 10) * 10);
  const hi = Math.min(100, Math.ceil((Math.max(...values) + 5) / 10) * 10);
  return [lo, hi === lo ? lo + 10 : hi];
}

/**
 * Sezon sezon MY çizgisi (GAME_DESIGN: gelişim katsayısı gizli, yerine bu grafik). Tek seri,
 * başlık seriyi adlandırır. Bir sezona dokununca (ya da klavyeyle odaklanınca) o sezonun değeri
 * yazılır; başta son sezon seçilidir. Ekran okuyucu için aynı veri tablo olarak da vardır.
 */
export function AbilityChart({ history }: { history: AbilityHistoryPoint[] }) {
  const [selected, setSelected] = useState(history.length - 1);
  if (history.length === 0) return null;

  const [lo, hi] = abilityDomain(history.map((p) => p.currentAbility));
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const step = history.length > 1 ? innerW / (history.length - 1) : 0;
  const x = (i: number) => PAD.left + (history.length > 1 ? i * step : innerW / 2);
  const y = (v: number) => PAD.top + innerH - ((v - lo) / (hi - lo)) * innerH;
  const ticks = [lo, (lo + hi) / 2, hi];
  const path = history
    .map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.currentAbility).toFixed(1)}`)
    .join(" ");
  const sel = history[Math.min(selected, history.length - 1)]!;
  const selI = history.indexOf(sel);
  const colW = history.length > 1 ? step : innerW;

  return (
    <figure className="m-0">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block h-auto w-full"
        role="group"
        aria-label="Sezon sezon MY grafiği"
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
              {Math.round(t)}
            </text>
          </g>
        ))}
        {history.map((p, i) => (
          <text
            key={p.season}
            x={x(i)}
            y={H - 6}
            textAnchor="middle"
            className="fill-muted text-[10px]"
          >
            S{p.season}
          </text>
        ))}

        {history.length > 1 && (
          <path
            d={path}
            fill="none"
            stroke="var(--color-home)"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}
        <line
          x1={x(selI)}
          x2={x(selI)}
          y1={PAD.top}
          y2={PAD.top + innerH}
          stroke="var(--color-muted)"
          strokeWidth={1}
          strokeDasharray="2 3"
        />
        {history.map((p, i) => (
          <circle
            key={p.season}
            cx={x(i)}
            cy={y(p.currentAbility)}
            r={i === selI ? 5 : 4}
            fill="var(--color-home)"
            stroke="var(--color-surface)"
            strokeWidth={2}
          />
        ))}
        <text
          x={Math.min(Math.max(x(selI), PAD.left + 24), W - PAD.right - 24)}
          y={y(sel.currentAbility) - 11}
          textAnchor="middle"
          className="fill-foreground text-[12px] font-semibold tabular-nums"
        >
          {sel.currentAbility}
        </text>

        {/* Dokunma alanları: her sezon için sütun boyu, en az 44 px'e karşılık gelen genişlik. */}
        {history.map((p, i) => (
          <rect
            key={p.season}
            x={x(i) - colW / 2}
            y={0}
            width={colW}
            height={H}
            fill="transparent"
            tabIndex={0}
            role="button"
            aria-label={`${p.season}. sezon: ${p.age} yaş, MY ${p.currentAbility}`}
            aria-pressed={i === selI}
            onClick={() => setSelected(i)}
            onFocus={() => setSelected(i)}
            className="cursor-pointer outline-none"
          />
        ))}
      </svg>
      <figcaption className="mt-1 text-center text-xs text-muted tabular-nums" aria-live="polite">
        {sel.season}. sezon · {sel.age} yaş · MY{" "}
        <span className={cn("font-semibold", abilityTone(sel.currentAbility))}>
          {sel.currentAbility}
        </span>
      </figcaption>
      <table className="sr-only">
        <caption>Sezon sezon MY</caption>
        <thead>
          <tr>
            <th>Sezon</th>
            <th>Yaş</th>
            <th>MY</th>
          </tr>
        </thead>
        <tbody>
          {history.map((p) => (
            <tr key={p.season}>
              <td>{p.season}</td>
              <td>{p.age}</td>
              <td>{p.currentAbility}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
