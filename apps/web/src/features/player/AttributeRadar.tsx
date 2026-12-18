import { useState } from "react";
import { ATTRIBUTE_LABELS, keyAttributesFor, type PlayerPublic } from "@kagz/shared";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { attributeBand, BAND_FILL } from "@/lib/rating";
import { displayAttribute } from "@/lib/attribute-scale";
import {
  attributeProfile,
  groupedAxes,
  radarAxes,
  type RadarAxis,
  type RadarPoint,
} from "./attribute-profile";

const W = 300;
const H = 250;
const CX = W / 2;
const CY = H / 2;
const R = 78;
/** Ham ölçek 1–20 (ekranda ×5): halkalar 25, 50, 75, 100'de. */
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

/** Köşelerdeki sayı 100 üzerinden (ham değer 1–20; `lib/attribute-scale.ts`). */
const fmt = (v: number) => String(displayAttribute(v));
const describe = (points: RadarPoint[]) =>
  points.map((p) => `${p.label} ${fmt(p.value)}`).join(", ");

/**
 * Özellik altıgeni (oyunlardaki oyuncu kartı gibi): altı grubun ortalaması, 100 üzerinden yazılır. Saha oyuncusunda
 * Hız, Şut, Pas, Dribling, Savunma, Fizik; kalecide kalecilik özellikleri (`attribute-profile.ts`).
 * Değerler köşelerde yazılıdır (dokunma ya da üzerine gelme gerekmez). `compare` verilirse ikinci
 * oyuncu turuncu çizilir (dizilimde karşılaştırma); eksenler ilk oyuncunun mevkisine göre.
 * Grafiğin altında hangi köşenin hangi özelliklerin ortalaması olduğu açılır satırda yazar.
 */
export function AttributeRadar({
  player,
  compare,
  positional = false,
  className,
}: {
  player: Pick<PlayerPublic, "position" | "attributes">;
  positional?: boolean;
  compare?: Pick<PlayerPublic, "position" | "attributes">;
  className?: string;
}) {
  const [byRole, setByRole] = useState(positional);
  const axes =
    positional && byRole
      ? keyAttributesFor(player.position, 6).map((key) => ({
          key,
          label: ATTRIBUTE_LABELS[key],
          keys: [key],
        }))
      : radarAxes(player);
  const chart = (
    <RadarChart
      a={attributeProfile(player, axes)}
      b={compare ? attributeProfile(compare, axes) : undefined}
      label={positional && byRole ? "Mevki özellikleri" : undefined}
      axes={axes}
      className={className}
    />
  );
  if (!positional) return chart;
  return (
    <div>
      <div
        role="group"
        aria-label="Radar görünümü"
        className="mx-auto flex max-w-xs rounded-lg bg-background p-1"
      >
        {[true, false].map((role) => (
          <button
            key={String(role)}
            type="button"
            className="min-h-11 flex-1 rounded-md text-sm text-muted aria-pressed:bg-surface-2 aria-pressed:text-foreground"
            aria-pressed={byRole === role}
            onClick={() => setByRole(role)}
          >
            {role ? "Mevkiye göre" : "Genel"}
          </button>
        ))}
      </div>
      {chart}
    </div>
  );
}

/**
 * Altıgen çizimi: `a` mavi, `b` (varsa) turuncu kesikli. Takım altıgeni gibi oyuncu dışı
 * profiller de bunu kullanır (`teamProfile`). `axes` verilirse ortalama olan köşelerin içeriği
 * grafiğin altında açılır satırda listelenir.
 */
export function RadarChart({
  a,
  b,
  axes,
  label: title = "Özellik altıgeni",
  className,
}: {
  a: RadarPoint[];
  b?: RadarPoint[];
  axes?: readonly RadarAxis[];
  label?: string;
  className?: string;
}) {
  const groups = axes ? groupedAxes(axes) : [];
  const n = a.length;
  const label = b
    ? `${title}: ${describe(a)}. Karşılaştırılan: ${describe(b)}`
    : `${title}: ${describe(a)}`;

  return (
    <figure className={cn("m-0 mx-auto w-full max-w-xs", className)}>
      <svg
        viewBox={a.some((p) => p.label.length > 11) ? `-22 0 ${W + 44} ${H}` : `0 0 ${W} ${H}`}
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
      {groups.length > 0 && (
        <figcaption className="text-xs text-muted">
          <details className="group">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-center gap-1 [&::-webkit-details-marker]:hidden">
              Köşeler neyin ortalaması?
              <ChevronDown
                className="size-4 transition-transform group-open:rotate-180"
                aria-hidden
              />
            </summary>
            <ul className="flex flex-col gap-1 pb-2">
              {groups.map((g) => (
                <li key={g.key}>
                  <span className="font-semibold">{g.label}:</span> {g.parts}
                </li>
              ))}
            </ul>
          </details>
        </figcaption>
      )}
    </figure>
  );
}

/** `attributeTone` renginin SVG dolgu karşılığı. */
const toneFill = (v: number) => BAND_FILL[attributeBand(v)];
