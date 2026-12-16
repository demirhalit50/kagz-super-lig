import {
  FORMATION_LAYOUTS,
  type Formation,
  type LineupEntry,
  type MatchLineups,
  type Side,
} from "@kagz/shared";
import { useContext, useState } from "react";
import { cn } from "@/lib/utils";
import { LineupPitch } from "./MatchPreview";
import { WornKitsContext } from "./Pitch";

/**
 * Sahadaki 11'in dizilişi: yuva mevkilerinden (maç kadrosu yuva sırasında, mevki yuvanın mevkisi)
 * formasyon bulunur. Hiçbiri tutmazsa null.
 */
export function formationOf(lineup: readonly LineupEntry[]): Formation | null {
  const bySlot = [...lineup].sort((a, b) => a.slot - b.slot).map((p) => p.position);
  for (const [formation, layout] of Object.entries(FORMATION_LAYOUTS) as [
    Formation,
    (typeof FORMATION_LAYOUTS)[Formation],
  ][]) {
    if (layout.length === bySlot.length && layout.every((s, i) => s.position === bySlot[i])) {
      return formation;
    }
  }
  return null;
}

/** 11'in güç ortalaması (gücü bilinen oyuncular). */
export function averageAbility(
  lineup: readonly LineupEntry[],
  abilities: ReadonlyMap<string, number> | undefined,
): number | null {
  const values = lineup
    .map((p) => abilities?.get(p.playerId))
    .filter((v): v is number => v !== undefined);
  if (values.length === 0) return null;
  return Math.round(values.reduce((a, b) => a + b, 0) / values.length);
}

/**
 * "Diziliş" paneli (kullanıcı isteği, 2026-12-16: "maçta karşı takımın dizilişini ve oyuncularının
 * güçlerini görebilelim"): iki takımın sahadaki dizilişi, oyuncu güçleri ve 11'in güç ortalaması.
 * Dizilim herkese açıktır (GAME_DESIGN › Maç öncesi görünürlük). Formasyon ilk 11'in yuva
 * mevkilerinden bulunur (giren yedeğin mevkisi kendi mevkisidir); oyuncular sahadakilerdir.
 * Menajer için ilk açılışta rakip seçilir.
 */
export function FormationPanel({
  lineups,
  onPitch,
  abilities,
  homeName,
  awayName,
  initialSide = "home",
}: {
  /** İlk 11 (formasyon için). */
  lineups: MatchLineups | null;
  /** Oyuncu değişikliklerinden sonra sahadakiler (yoksa ilk 11). */
  onPitch?: MatchLineups | null;
  abilities?: ReadonlyMap<string, number>;
  homeName: string;
  awayName: string;
  initialSide?: Side;
}) {
  const [side, setSide] = useState<Side>(initialSide);
  const kits = useContext(WornKitsContext);
  if (!lineups) {
    return <p className="px-3 py-3 text-sm text-muted">Kadro verisi yok.</p>;
  }
  const names: Record<Side, string> = { home: homeName, away: awayName };
  const current = onPitch ?? lineups;
  const lineup = current[side];
  const formation = formationOf(lineups[side]);
  return (
    <div className="flex flex-col gap-2 p-3">
      <div
        role="tablist"
        aria-label="Takım"
        className="grid grid-cols-2 gap-1 rounded-lg bg-background p-1"
      >
        {(["home", "away"] as const).map((s) => {
          const f = formationOf(lineups[s]);
          const avg = averageAbility(current[s], abilities);
          return (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={side === s}
              onClick={() => setSide(s)}
              className={cn(
                "flex min-h-11 min-w-0 flex-col items-center justify-center rounded-md px-1 text-sm font-medium",
                side === s ? "bg-surface-2 text-foreground" : "text-muted",
              )}
            >
              <span
                className={cn(
                  "max-w-full truncate text-xs font-semibold",
                  s === "home" ? "text-home" : "text-away",
                )}
              >
                {names[s]}
              </span>
              <span className="font-display text-xs font-bold tabular-nums text-muted">
                {[f, avg !== null ? `güç ort. ${avg}` : null].filter(Boolean).join(" · ")}
              </span>
            </button>
          );
        })}
      </div>
      {formation ? (
        <LineupPitch
          formation={formation}
          starters={lineup}
          abilities={abilities}
          kit={kits?.[side] ?? null}
          link={false}
        />
      ) : (
        <ul className="grid gap-1 text-xs">
          {lineup.map((p) => (
            <li key={p.playerId} className="flex items-baseline gap-1.5">
              <span className="w-8 shrink-0 text-muted">{p.position}</span>
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
              {abilities?.get(p.playerId) !== undefined && (
                <span className="font-semibold tabular-nums">{abilities.get(p.playerId)}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
