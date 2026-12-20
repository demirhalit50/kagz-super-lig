import {
  CONDITION_WARNING_BELOW,
  type ConditionSample,
  type MatchLineups,
  type Side,
} from "@kagz/shared";
import { cn } from "@/lib/utils";

/**
 * İki takımın sahadaki 11'er oyuncusu: mevki, güç (MY, verilmişse) ve anlık kondisyon (%85 altı
 * sarı). Kondisyon verisi yoksa (ör. sunucu canlıda göndermiyorsa) kadro ve güç yine görünür.
 */
export function ConditionPanel({
  sample,
  lineups,
  homeName,
  awayName,
  abilities,
}: {
  sample: ConditionSample | null;
  lineups: MatchLineups | null;
  homeName: string;
  awayName: string;
  abilities?: ReadonlyMap<string, number>;
}) {
  if (!lineups) {
    return <p className="px-3 py-3 text-sm text-muted">Kadro verisi yok.</p>;
  }
  return (
    <div className="@container">
      <div className="grid grid-cols-1 gap-4 p-3 @sm:grid-cols-2 @sm:gap-3">
        <TeamColumn
          side="home"
          name={homeName}
          values={sample?.home ?? null}
          lineup={lineups.home}
          abilities={abilities}
        />
        <TeamColumn
          side="away"
          name={awayName}
          values={sample?.away ?? null}
          lineup={lineups.away}
          abilities={abilities}
        />
      </div>
    </div>
  );
}

function TeamColumn({
  side,
  name,
  values,
  lineup,
  abilities,
}: {
  side: Side;
  name: string;
  values: number[] | null;
  lineup: MatchLineups["home"];
  abilities?: ReadonlyMap<string, number>;
}) {
  return (
    <section aria-label={`${name} kondisyon`} className="min-w-0">
      <h3
        className={cn(
          "mb-1.5 truncate text-xs font-semibold",
          side === "home" ? "text-home" : "text-away",
        )}
      >
        {name}
      </h3>
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
        {lineup.map((p) => {
          const v = values ? Math.round(values[p.slot] ?? 0) : null;
          const low = v !== null && v < CONDITION_WARNING_BELOW;
          const ability = abilities?.get(p.playerId);
          return (
            <li key={p.playerId} className="min-w-0 text-xs">
              <div className="mb-0.5 flex items-baseline gap-1.5">
                <span className="w-5 shrink-0 text-right text-muted tabular-nums">
                  {p.shirtNumber ?? p.slot + 1}
                </span>
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                <span className="shrink-0 text-[11px] text-muted">{p.position}</span>
                {ability !== undefined && (
                  <span
                    className="shrink-0 rounded bg-surface-2 px-1 font-semibold tabular-nums"
                    aria-label={`Güç ${ability}`}
                  >
                    {ability}
                  </span>
                )}
                {v !== null && (
                  <span
                    className={cn(
                      "tabular-nums",
                      low ? "font-semibold text-warning" : "text-muted",
                    )}
                  >
                    %{v}
                  </span>
                )}
              </div>
              {v !== null && (
                <div
                  className="ml-6.5 h-1.5 overflow-hidden rounded-full bg-surface-2"
                  role="meter"
                  aria-valuenow={v}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${p.name} kondisyon`}
                >
                  <div
                    className={cn(
                      "h-full rounded-full transition-[width] duration-500",
                      low ? "bg-warning" : side === "home" ? "bg-home" : "bg-away",
                    )}
                    style={{ width: `${v}%` }}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
