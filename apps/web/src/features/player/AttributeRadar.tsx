import type { PlayerPublic } from "@kagz/shared";
import { cn } from "@/lib/utils";
import { attributeTone } from "@/features/squad/player-utils";
import { attributeProfile, radarAxes, type RadarPoint } from "./attribute-profile";

const W = 300;
const H = 250;
const CX = W / 2;
const CY = H / 2;
const R = 78;
/** Özellikler 1–20: halkalar 5, 10, 15, 20'de. */
const MAX = 20;
const RINGS = [5, 10, 15, 20];

const angle = (i: number, n: number) => -Math.PI / 2 + (2 * Math.PI * i) / n;
const point = (i: number, n: number, r: number): [number, number] => [
  CX + r * Math.cos(angle(i, n)),
  CY + r * Math.sin(angle(i, n)),
];
const polygon = (values: readonly number[]) =>
  values
    .map((v, i) => point(i, values.length, (Math.max(0, Math.min(MAX, v)) / MAX) * R))
    .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
    .join(" ");

/** Oyuncu değeri tam sayı; takım ortalaması bir ondalıklı (virgülle). */
const fmt = (v: number) => v.toLocaleString("tr-TR", { maximumFractionDigits: 1 });
const describe = (points: RadarPoint[]) =>
  points.map((p) => `${p.label} ${fmt(p.value)}`).join(", ");

/**
 * Özellik altıgeni (oyunlardaki oyuncu kartı gibi): altı grubun 1–20 ortalaması. Saha oyuncusunda
 * Hız, Şut, Pas, Dribling, Savunma, Fizik; kalecide kalecilik özellikleri (`attribute-profile.ts`).
 * Değerler köşelerde yazılıdır (dokunma ya da üzerine gelme gerekmez). `compare` verilirse ikinci
 * oyuncu turuncu çizilir (dizilimde karşılaştırma); eksenler ilk oyuncunun mevkisine göre.
 */
export function AttributeRadar({
  player,
  compare,
  className,
}: {
  player: Pick<PlayerPublic, "position" | "attributes">;
  compare?: Pick<PlayerPublic, "position" | "attributes">;
  className?: string;
}) {
  const axes = radarAxes(player);
  return (
    <RadarChart
      a={attributeProfile(player, axes)}
      b={compare ? attributeProfile(compare, axes) : undefined}
      className={className}
    />
  );
}

/**
 * Altıgen çizimi: `a` mavi, `b` (varsa) turuncu kesikli. Takım altıgeni gibi oyuncu dışı
 * profiller de bunu kullanır (`teamProfile`).
 */
export function RadarChart({
  a,
  b,
  label: title = "Özellik altıgeni",
  className,
}: {
  a: RadarPoint[];
  b?: RadarPoint[];
  label?: string;
  className?: string;
}) {
  const n = a.length;
  const label = b
    ? `${title}: ${describe(a)}. Karşılaştırılan: ${describe(b)}`
    : `${title}: ${describe(a)}`;
  // İki ondalıklı değer yan yana sığsın diye yanlarda boşluk ("12,4 · 11,8").
  const pad = b && [...a, ...b].some((p) => !Number.isInteger(p.value)) ? 30 : 0;

  return (
    <figure className={cn("m-0 mx-auto w-full max-w-xs", className)}>
      <svg
        viewBox={`${-pad} 0 ${W + 2 * pad} ${H}`}
        className="block h-auto w-full"
        role="img"
        aria-label={label}
      >
        {RINGS.map((v) => (
          <polygon
            key={v}
            points={polygon(Array.from({ length: n }, () => v))}
            fill={v === MAX ? "var(--color-surface-2)" : "none"}
            stroke="var(--color-border)"
            strokeWidth={1}
          />
        ))}
        {a.map((p, i) => {
          const [x, y] = point(i, n, R);
          return <line key={p.key} x1={CX} y1={CY} x2={x} y2={y} stroke="var(--color-border)" />;
        })}

        {b && (
          <polygon
            points={polygon(b.map((p) => p.value))}
            fill="var(--color-away)"
            fillOpacity={0.2}
            stroke="var(--color-away)"
            strokeWidth={2}
            strokeDasharray="5 3"
            strokeLinejoin="round"
          />
        )}
        <polygon
          points={polygon(a.map((p) => p.value))}
          fill="var(--color-home)"
          fillOpacity={0.3}
          stroke="var(--color-home)"
          strokeWidth={2}
          strokeLinejoin="round"
        />
        {a.map((p, i) => {
          const [x, y] = point(i, n, (Math.min(MAX, p.value) / MAX) * R);
          return <circle key={p.key} cx={x} cy={y} r={3} fill="var(--color-home)" />;
        })}

        {a.map((p, i) => {
          const [x, y] = point(i, n, R + 16);
          const dx = Math.cos(angle(i, n));
          const dy = Math.sin(angle(i, n));
          const anchor = Math.abs(dx) < 0.1 ? "middle" : dx > 0 ? "start" : "end";
          // Üst köşede ad değerin üstünde, alt köşede altında; yanlarda ortalı.
          const labelY = dy < -0.9 ? y - 16 : dy > 0.9 ? y + 4 : y - 7;
          const valueY = labelY + 15;
          const other = b?.[i];
          return (
            <g key={p.key}>
              <text
                x={x}
                y={labelY}
                textAnchor={anchor}
                dominantBaseline="middle"
                className="fill-muted text-[11px]"
              >
                {p.label}
              </text>
              <text
                x={x}
                y={valueY}
                textAnchor={anchor}
                dominantBaseline="middle"
                className="text-[15px] font-bold tabular-nums"
              >
                {other ? (
                  <>
                    <tspan fill="var(--color-home)">{fmt(p.value)}</tspan>
                    <tspan className="fill-muted text-[11px] font-normal"> · </tspan>
                    <tspan fill="var(--color-away)">{fmt(other.value)}</tspan>
                  </>
                ) : (
                  <tspan className={toneFill(p.value)}>{fmt(p.value)}</tspan>
                )}
              </text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

/** `attributeTone` renginin SVG dolgu karşılığı (Tailwind sınıfları kaynakta açıkça yazılı olmalı). */
const TONE_FILL: Record<string, string> = {
  "text-success": "fill-success",
  "text-foreground": "fill-foreground",
  "text-muted": "fill-muted",
  "text-danger": "fill-danger",
};
const toneFill = (v: number) => TONE_FILL[attributeTone(v)] ?? "fill-foreground";
