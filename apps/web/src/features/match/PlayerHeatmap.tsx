import {
  PITCH_LENGTH as L,
  PITCH_WIDTH as W,
  type MatchDetail,
  type MatchReplay,
} from "@kagz/shared";
import { useId, useMemo, useState } from "react";
import { PitchMarkings } from "./Pitch";
import { HEAT_COLS, HEAT_ROWS, heatGrid, pitchSpells } from "./heatmap";

const CELL_W = L / HEAT_COLS;
const CELL_H = W / HEAT_ROWS;
/** Bu oranın altındaki hücreler çizilmez (saha görünsün). */
const FLOOR = 0.06;
const opacity = (v: number) => 0.15 + 0.7 * Math.pow(v, 0.8);

/**
 * Oyuncu ısı haritası: seçilen oyuncunun maç boyunca nerede durduğu (konum örnekleri, saniyede 2).
 * Oyuna sonradan girenler de seçilebilir; yalnızca sahada kaldığı süre sayılır.
 */
export function PlayerHeatmap({
  match,
  replay,
  replayLoading,
  homeName,
  awayName,
}: {
  match: MatchDetail;
  replay: MatchReplay | undefined;
  replayLoading?: boolean;
  homeName: string;
  awayName: string;
}) {
  const selectId = useId();
  const lineups = match.lineups;
  const spells = useMemo(
    () => (lineups ? pitchSpells(lineups, match.events) : new Map()),
    [lineups, match.events],
  );
  const groups = useMemo(() => {
    if (!lineups) return [];
    return (["home", "away"] as const).map((side) => ({
      side,
      label: side === "home" ? homeName : awayName,
      players: [...lineups[side], ...(lineups.bench?.[side] ?? [])].filter((p) =>
        spells.has(p.playerId),
      ),
    }));
  }, [lineups, spells, homeName, awayName]);

  const fallback =
    (match.playerOfTheMatchId && spells.has(match.playerOfTheMatchId)
      ? match.playerOfTheMatchId
      : groups[0]?.players[0]?.playerId) ?? null;
  const [chosen, setChosen] = useState<string | null>(null);
  const playerId = chosen && spells.has(chosen) ? chosen : fallback;
  const entry = playerId ? spells.get(playerId) : undefined;
  const player = groups.flatMap((g) => g.players).find((p) => p.playerId === playerId);

  const grid = useMemo(
    () => (replay && entry ? heatGrid(replay.frames, entry.side, entry.spells) : null),
    [replay, entry],
  );

  if (!lineups || !playerId || !entry) return null;
  const color = entry.side === "home" ? "var(--color-home)" : "var(--color-away)";
  const minutes = grid && replay ? Math.round((grid.samples * replay.frameInterval) / 60) : 0;

  return (
    <figure className="m-0">
      <figcaption className="mb-2 flex flex-col gap-2">
        <span className="text-sm font-semibold">Isı haritası</span>
        <label htmlFor={selectId} className="sr-only">
          Oyuncu
        </label>
        <select
          id={selectId}
          value={playerId}
          onChange={(e) => setChosen(e.target.value)}
          className="min-h-11 w-full rounded-md border border-border bg-surface-2 px-3 text-sm"
        >
          {groups.map((g) => (
            <optgroup key={g.side} label={g.label}>
              {g.players.map((p) => (
                <option key={p.playerId} value={p.playerId}>
                  {p.position} · {p.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </figcaption>

      {grid ? (
        <svg
          viewBox={`-20 -20 ${L + 40} ${W + 40}`}
          className="block h-auto w-full rounded-lg"
          role="img"
          aria-label={`${player?.name ?? "Oyuncu"} ısı haritası, sahada ${minutes} dakika`}
        >
          <PitchMarkings />
          <g>
            {grid.cells.map((v, k) =>
              v < FLOOR ? null : (
                <rect
                  key={k}
                  x={(k % HEAT_COLS) * CELL_W}
                  y={Math.floor(k / HEAT_COLS) * CELL_H}
                  width={CELL_W}
                  height={CELL_H}
                  fill={color}
                  fillOpacity={opacity(v)}
                />
              ),
            )}
          </g>
        </svg>
      ) : (
        <p className="rounded-lg bg-surface-2 p-3 text-sm text-muted">
          {replayLoading ? "Konum verisi yükleniyor…" : "Bu maçın konum verisi yok."}
        </p>
      )}

      {grid && (
        <div className="mt-2 flex items-center justify-between gap-3 text-[11px] text-muted">
          <span className="flex items-center gap-1.5">
            Az
            <span
              className="h-2 w-16 rounded-full"
              style={{
                background: `linear-gradient(to right, transparent, ${color})`,
              }}
              aria-hidden
            />
            Çok
          </span>
          <span className="tabular-nums">
            {minutes} dk · hücum {entry.side === "home" ? "→" : "←"}
          </span>
        </div>
      )}
    </figure>
  );
}
