import type { Club } from "@kagz/shared";
import { TrendingUp } from "lucide-react";
import { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useFixtures, useStandings } from "@/hooks/queries";
import { seasonPositions, type SeasonPosition } from "./season-positions";

const W = 320;
const H = 150;
const PAD = { top: 18, right: 14, bottom: 22, left: 26 };

/** Kulüp sayfasındaki "Sezon grafiği" kartı; lig maçı oynanmadıysa görünmez. */
export function SeasonPositionCard({ club }: { club: Pick<Club, "id" | "division"> }) {
  const fixtures = useFixtures();
  const standings = useStandings(club.division);
  const order = useMemo(() => standings.data?.rows.map((r) => r.clubId) ?? [], [standings.data]);
  const points = useMemo(
    () => (fixtures.data ? seasonPositions(club.id, fixtures.data, club.division, order) : []),
    [fixtures.data, club.id, club.division, order],
  );
  if (points.length === 0) return null;
  const clubCount = standings.data?.rows.length ?? Math.max(...points.map((p) => p.position));

  return (
    <Card className="mb-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <TrendingUp className="size-5 text-muted" aria-hidden /> Sezon grafiği
        </CardTitle>
      </CardHeader>
      <CardContent>
        <SeasonPositionChart points={points} clubCount={clubCount} />
      </CardContent>
    </Card>
  );
}

/**
 * Sezon boyunca lig sırası: hafta hafta çizgi, 1. sıra üstte. Bir haftaya dokununca (ya da
 * klavyeyle odaklanınca) o haftanın sırası ve puanı yazılır; başta son hafta seçilidir. Ekran
 * okuyucu için aynı veri tablo olarak da vardır.
 */
export function SeasonPositionChart({
  points,
  clubCount,
}: {
  points: SeasonPosition[];
  clubCount: number;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  if (points.length === 0) return null;

  const n = Math.max(2, clubCount);
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const step = points.length > 1 ? innerW / (points.length - 1) : 0;
  const x = (i: number) => PAD.left + (points.length > 1 ? i * step : innerW / 2);
  const y = (pos: number) => PAD.top + ((pos - 1) / (n - 1)) * innerH;
  const ticks = [...new Set([1, Math.round((n + 1) / 2), n])];
  const path = points
    .map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.position).toFixed(1)}`)
    .join(" ");
  const selI = Math.min(selected ?? points.length - 1, points.length - 1);
  const sel = points[selI]!;
  const colW = points.length > 1 ? step : innerW;
  const labelled = [...new Set([0, Math.floor((points.length - 1) / 2), points.length - 1])];

  return (
    <figure className="m-0">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block h-auto w-full"
        role="group"
        aria-label="Sezon boyunca lig sırası"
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
              {t}.
            </text>
          </g>
        ))}
        {labelled.map((i) => (
          <text
            key={i}
            x={x(i)}
            y={H - 6}
            textAnchor="middle"
            className="fill-muted text-[10px] tabular-nums"
          >
            {points[i]!.round}. hf
          </text>
        ))}

        {points.length > 1 && (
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
        {points.map((p, i) => (
          <circle
            key={p.round}
            cx={x(i)}
            cy={y(p.position)}
            r={i === selI ? 5 : points.length > 20 ? 2.5 : 3.5}
            fill="var(--color-home)"
            stroke="var(--color-surface)"
            strokeWidth={i === selI ? 2 : 1}
          />
        ))}

        {/* Dokunma alanları: her hafta için sütun boyu. */}
        {points.map((p, i) => (
          <rect
            key={p.round}
            x={x(i) - colW / 2}
            y={0}
            width={colW}
            height={H}
            fill="transparent"
            tabIndex={0}
            role="button"
            aria-label={`${p.round}. hafta: ${p.position}. sıra, ${p.points} puan`}
            aria-pressed={i === selI}
            onClick={() => setSelected(i)}
            onFocus={() => setSelected(i)}
            className="cursor-pointer outline-none"
          />
        ))}
      </svg>
      <figcaption className="mt-1 text-center text-xs text-muted tabular-nums" aria-live="polite">
        {sel.round}. hafta · {sel.position}. sıra · {sel.points} puan
      </figcaption>
      <table className="sr-only">
        <caption>Hafta hafta lig sırası</caption>
        <thead>
          <tr>
            <th>Hafta</th>
            <th>Sıra</th>
            <th>Puan</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.round}>
              <td>{p.round}</td>
              <td>{p.position}</td>
              <td>{p.points}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
