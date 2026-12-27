import { formatMatchMinute, PITCH_LENGTH as L, PITCH_WIDTH as W, type Side } from "@kagz/shared";
import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { PitchMarkings } from "./Pitch";
import { Link } from "react-router";
import { shotDistance, shotOutcomeLabel, type ReportShot } from "./report";

const kindName = {
  foot: "Ayak",
  header: "Kafa",
  volley: "Vole",
  bicycle: "Röveşata",
  freeKick: "Serbest vuruş",
  penalty: "Penaltı",
};
const COLOR: Record<Side, string> = { home: "var(--color-home)", away: "var(--color-away)" };

/** Direkten dönen şutun çemberi noktalı (auta giden kesik çizgiden ayrılsın). */
const WOODWORK_DASH = "3 6";

/** Daire yarıçapı (desimetre): xG ile büyür, en küçüğü de dokunulabilir kalır. */
const radius = (xg: number) => 12 + Math.sqrt(Math.max(0, xg)) * 34;
/**
 * Görünmez dokunma halkasının yarıçapı (saha birimi). Telefonda (390 px) saha ~360 px genişlikte
 * çizilir: 66 birim ~22 px yarıçap, yani 44 px'lik dokunma alanı.
 */
const HIT_RADIUS = 66;

const describe = (s: ReportShot, team: string) =>
  `${s.minute}. dakika, ${s.name} (${team}), xG ${s.xg.toFixed(2)}, ${shotOutcomeLabel(s)}`;

/**
 * Şut haritası: iki takımın şutları tek sahada (ev sahibi sağdaki kaleye, deplasman soldakine).
 * Daire büyüklüğü xG; gol dolu, kaleyi bulan (kurtarış) düz çizgi, auta ya da engellenen kesik
 * çizgi, direkten dönen noktalı çizgi. Bir şuta dokununca dakikası, atanı ve xG'si altta yazar (üzerine gelme gerekmez).
 */
export function ShotMap({
  shots,
  source,
  href,
  homeName,
  awayName,
}: {
  shots: ReportShot[];
  source?: string;
  href?: string;
  homeName: string;
  awayName: string;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const name = (side: Side) => (side === "home" ? homeName : awayName);
  // Büyük daireler altta, küçükler üstte: hepsine dokunulabilsin.
  const order = useMemo(
    () => shots.map((s, i) => ({ s, i })).sort((a, b) => b.s.xg - a.s.xg || a.i - b.i),
    [shots],
  );
  const totals = (side: Side) => {
    const list = shots.filter((s) => s.side === side);
    return {
      count: list.length,
      goals: list.filter((s) => s.outcome === "goal").length,
      xg: list.reduce((sum, s) => sum + s.xg, 0),
    };
  };
  const home = totals("home");
  const away = totals("away");
  const current = selected !== null ? shots[selected] : undefined;

  return (
    <figure className="m-0">
      <figcaption className="mb-2 flex flex-col gap-1 text-xs">
        <span className="text-sm font-semibold">Şut haritası</span>
        <span className="flex justify-between gap-2 text-muted">
          <span className="flex items-center gap-1.5">
            <span className="size-2 shrink-0 rounded-full bg-away" aria-hidden />
            <span className="tabular-nums">
              {away.count} şut · {away.goals} gol · xG {away.xg.toFixed(2)}
            </span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="tabular-nums">
              {home.count} şut · {home.goals} gol · xG {home.xg.toFixed(2)}
            </span>
            <span className="size-2 shrink-0 rounded-full bg-home" aria-hidden />
          </span>
        </span>
        {source && <span className="text-muted">{source}</span>}
      </figcaption>

      <svg
        viewBox={`-20 -20 ${L + 40} ${W + 40}`}
        className="block h-auto w-full rounded-lg"
        role="group"
        aria-label={`Şut haritası: ${homeName} ${home.count} şut, ${home.goals} gol; ${awayName} ${away.count} şut, ${away.goals} gol`}
      >
        <PitchMarkings />
        {order.map(({ s, i }) => {
          const r = radius(s.xg);
          const active = selected === i;
          return (
            <g
              key={i}
              role="button"
              tabIndex={0}
              aria-label={describe(s, name(s.side))}
              aria-pressed={active}
              className="cursor-pointer outline-none"
              onClick={() => setSelected(active ? null : i)}
              onKeyDown={(ev) => {
                if (ev.key !== "Enter" && ev.key !== " ") return;
                ev.preventDefault();
                setSelected(active ? null : i);
              }}
            >
              <circle cx={s.x} cy={s.y} r={Math.max(r, HIT_RADIUS)} fill="transparent" />
              <circle
                cx={s.x}
                cy={s.y}
                r={r}
                fill={s.outcome === "goal" ? COLOR[s.side] : "rgba(14,20,27,0.35)"}
                stroke={s.outcome === "goal" ? "#fff" : COLOR[s.side]}
                strokeWidth={s.outcome === "goal" ? 3 : 5}
                strokeDasharray={
                  s.woodwork
                    ? WOODWORK_DASH
                    : s.outcome === "block" || s.outcome === "miss"
                      ? "8 6"
                      : undefined
                }
              />
            </g>
          );
        })}
        {current && (
          <g pointerEvents="none" aria-hidden="true">
            <circle
              cx={current.x}
              cy={current.y}
              r={radius(current.xg) + 10}
              stroke="white"
              strokeWidth="5"
              fill="none"
            />
          </g>
        )}
      </svg>
      {shots.length > 1 && (
        <div className="mt-2 flex items-center justify-between gap-2 text-xs">
          <button
            type="button"
            className="min-h-11 rounded-lg border border-border px-3"
            onClick={() => setSelected(((selected ?? 0) + shots.length - 1) % shots.length)}
          >
            ← Önceki şut
          </button>
          <span className="tabular-nums text-muted">
            {selected === null ? shots.length + " şut" : selected + 1 + " / " + shots.length}
          </span>
          <button
            type="button"
            className="min-h-11 rounded-lg border border-border px-3"
            onClick={() => setSelected(((selected ?? -1) + 1) % shots.length)}
          >
            Sonraki şut →
          </button>
        </div>
      )}

      <p className="mt-2 min-h-5 text-xs" aria-live="polite">
        {current ? (
          <>
            <span className="tabular-nums text-muted">{formatMatchMinute(current)}</span>{" "}
            <span className="font-semibold">{current.name}</span>{" "}
            <span className={current.side === "home" ? "text-home" : "text-away"}>
              ({name(current.side)})
            </span>
            <span className="text-muted">
              {" "}
              · xG {current.xg.toFixed(2)} · {shotOutcomeLabel(current)}
            </span>
          </>
        ) : (
          <span className="text-muted">Ayrıntı için bir şuta dokun.</span>
        )}
      </p>

      {current && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-2 p-3 text-xs">
          <div>
            {current.kind && <span>{kindName[current.kind]} · </span>}
            <strong className="text-sm tabular-nums">
              {shotDistance(current).toFixed(2).replace(".", ",")} m
            </strong>{" "}
            · {current.contact ? "3D vuruş" : "Olay konumu (yaklaşık)"}
            {current.contact &&
              Math.hypot(current.eventBall[0] - current.x, current.eventBall[1] - current.y) >
                5 && (
                <p className="mt-1 text-muted">
                  Olay anındaki top ·{" "}
                  {shotDistance({ ...current, x: current.eventBall[0], y: current.eventBall[1] })
                    .toFixed(2)
                    .replace(".", ",")}{" "}
                  m
                </p>
              )}
          </div>
          {href && (
            <Link
              className="rounded-lg bg-primary px-3 py-2 font-semibold text-primary-foreground"
              to={
                href +
                (href.includes("?") ? "&" : "?") +
                "t=" +
                Math.max(0, Math.floor((current.contact?.t ?? current.t) - 5))
              }
            >
              Atağı izle
            </Link>
          )}
        </div>
      )}
      <ul aria-label="Şut haritası açıklaması" className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        <Legend kind="goal" label="Gol" />
        <Legend kind="save" label="Kaleyi buldu" />
        <Legend kind="miss" label="Auta / engellendi" />
        {shots.some((s) => s.woodwork) && <Legend kind="woodwork" label="Direkten döndü" />}
        <li className="text-[11px] text-muted">Büyük daire = yüksek xG</li>
      </ul>
    </figure>
  );
}

function Legend({ kind, label }: { kind: "goal" | "save" | "miss" | "woodwork"; label: string }) {
  return (
    <li className="flex items-center gap-1.5 text-[11px] text-muted">
      <svg viewBox="0 0 12 12" className="size-3 shrink-0" aria-hidden>
        <circle
          cx={6}
          cy={6}
          r={4.5}
          className={cn(kind === "goal" ? "fill-muted" : "fill-none", "stroke-muted")}
          strokeWidth={1.5}
          strokeDasharray={kind === "miss" ? "2.5 1.5" : kind === "woodwork" ? "1 1.5" : undefined}
        />
      </svg>
      {label}
    </li>
  );
}
