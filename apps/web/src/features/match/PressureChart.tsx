import type { PressureSlice } from "./replay";

/**
 * 5 dakikalık dilimlerle baskı grafiği. Ev sahibi orta çizginin üstünde (mavi),
 * deplasman altında (turuncu). Goller dilimin ucunda küçük bir topla işaretlenir.
 * Ölçek tüm maça göre sabittir; oynatma ilerledikçe çubuklar eklenir.
 */
export function PressureChart({
  slices,
  totalSlices,
  max,
}: {
  /** t anına kadar oynanmış dilimler. */
  slices: PressureSlice[];
  /** Maçın toplam dilim sayısı (grafik genişliği). */
  totalSlices: number;
  /** Tüm maçtaki en yüksek dilim puanı (ölçek). */
  max: number;
}) {
  const W = 10;
  const H = 64;
  const mid = H / 2;
  const scale = (v: number) => (max > 0 ? (v / max) * (mid - 7) : 0);
  const width = Math.max(totalSlices, slices.length) * W;
  const halfX = (45 / 5) * W;

  return (
    <figure className="m-0">
      <figcaption className="mb-1 flex justify-between text-xs text-muted">
        <span>Baskı</span>
        <span>5 dakikalık dilimler</span>
      </figcaption>
      <svg
        viewBox={`0 0 ${width} ${H}`}
        preserveAspectRatio="none"
        className="block h-16 w-full"
        role="img"
        aria-label="Baskı grafiği"
      >
        <line x1={0} y1={mid} x2={width} y2={mid} stroke="var(--color-border)" strokeWidth={1} />
        <line
          x1={halfX}
          y1={2}
          x2={halfX}
          y2={H - 2}
          stroke="var(--color-border)"
          strokeWidth={0.6}
          strokeDasharray="2 2"
        />
        {slices.map((s, i) => {
          const x = i * W + 1.5;
          const hh = scale(s.home);
          const ah = scale(s.away);
          return (
            <g key={s.startMinute}>
              <rect x={x} y={mid - hh} width={W - 3} height={hh} className="fill-home" rx={1} />
              <rect x={x} y={mid} width={W - 3} height={ah} className="fill-away" rx={1} />
              {s.goals.home > 0 && <circle cx={x + (W - 3) / 2} cy={3.5} r={2.5} fill="#fff" />}
              {s.goals.away > 0 && <circle cx={x + (W - 3) / 2} cy={H - 3.5} r={2.5} fill="#fff" />}
            </g>
          );
        })}
      </svg>
      <div className="mt-0.5 flex justify-between text-[10px] text-muted tabular-nums">
        <span>0'</span>
        <span>45'</span>
        <span>90'</span>
      </div>
    </figure>
  );
}
