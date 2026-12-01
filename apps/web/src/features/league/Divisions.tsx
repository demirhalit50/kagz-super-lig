import {
  DIVISION_LABELS,
  DIVISION_ZONE_LABELS,
  DIVISIONS,
  divisionZone,
  type Club,
  type Division,
  type DivisionZone,
  type LeagueStructure,
} from "@kagz/shared";
import { Link, useSearchParams } from "react-router-dom";
import { ClubBadge } from "@/components/ClubBadge";
import { Badge } from "@/components/ui/badge";
import { useClubs, useLeagueStructure, useMe } from "@/hooks/queries";
import { cn } from "@/lib/utils";

/**
 * İki lig (GAME_DESIGN › Lig yapısı). Tek lig oynanıyorsa (`divisions` tek elemanlı) bu
 * dosyadaki her şey görünmez ve ekranlar eskisi gibi kalır.
 */

/** Seçili lig: adresteki `?lig=`, yoksa kendi kulübünün ligi, yoksa Süper Lig. */
export function useDivisionChoice() {
  const structure = useLeagueStructure();
  const me = useMe();
  const clubs = useClubs();
  const [params, setParams] = useSearchParams();
  const two = structure.data?.divisions.length === 2;
  const own = clubs.data?.find((c) => c.id === me.data?.user?.clubId)?.division;
  const raw = params.get("lig");
  const division: Division | undefined = !two
    ? undefined
    : raw === "super" || raw === "first"
      ? raw
      : (own ?? "super");
  const setDivision = (d: Division) => {
    const next = new URLSearchParams(params);
    next.set("lig", d);
    setParams(next, { replace: true });
  };
  return { two, division, setDivision, structure: structure.data };
}

export function DivisionTabs({
  division,
  onChange,
}: {
  division: Division;
  onChange: (d: Division) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="Lig seç"
      className="mb-3 grid grid-cols-2 gap-1 rounded-lg border border-border p-1"
    >
      {DIVISIONS.map((d) => (
        <button
          key={d}
          type="button"
          role="tab"
          aria-selected={division === d}
          onClick={() => onChange(d)}
          className={cn(
            "min-h-11 rounded-md text-sm font-medium",
            division === d ? "bg-home/15 text-home" : "text-muted hover:text-foreground",
          )}
        >
          {DIVISION_LABELS[d]}
        </button>
      ))}
    </div>
  );
}

export const ZONE_BAR: Record<DivisionZone, string> = {
  promotion: "bg-success",
  playoff: "bg-warning",
  relegation: "bg-danger",
};

/** Puan tablosu sırasının bölgesi; tek ligde hep null. */
export function zoneFor(structure: LeagueStructure | undefined, division: Division | undefined) {
  if (!structure || !division || structure.divisions.length !== 2) return undefined;
  const size = (d: Division) =>
    structure.divisions.find((x) => x.division === d)?.clubIds.length ?? 0;
  const sizes = { super: size("super"), first: size("first") };
  return (position: number) => divisionZone(division, position, sizes, structure.rules);
}

/** Lig bitince play-off eşleşmesi. */
export function PlayoffCard({
  structure,
  clubs,
}: {
  structure: LeagueStructure;
  clubs: Map<string, Club>;
}) {
  const p = structure.playoff;
  if (!p) return null;
  const name = (id: string) => clubs.get(id)?.name ?? id;
  const side = (id: string, d: Division) => {
    const c = clubs.get(id);
    return (
      <span className="flex min-w-0 flex-1 items-center gap-2">
        {c && <ClubBadge club={c} size="sm" />}
        <span className="min-w-0">
          <span className="block truncate font-semibold">{name(id)}</span>
          <span className="text-xs text-muted">{DIVISION_LABELS[d]}</span>
        </span>
      </span>
    );
  };
  return (
    <section
      aria-label="Play-off"
      className="mb-3 flex flex-col gap-2 rounded-lg border border-warning/50 bg-surface p-3"
    >
      <div className="flex items-center gap-2">
        <Badge variant="warning">Play-off</Badge>
        {p.winnerClubId && (
          <span className="text-sm">
            Kazanan: <strong>{name(p.winnerClubId)}</strong> Süper Lig&apos;de
          </span>
        )}
      </div>
      <div className="flex items-center gap-2 text-sm">
        {side(p.superClubId, "super")}
        <span className="text-muted">–</span>
        {side(p.firstClubId, "first")}
      </div>
      <p className="text-xs text-muted">
        Tek maç, tarafsız saha; berabere biterse uzatma ve penaltı. Kazanan gelecek sezon Süper
        Lig&apos;de oynar.
      </p>
      {p.fixtureId && (
        <Link to={`/matches/${p.fixtureId}`} className="min-h-11 text-sm text-home underline">
          Maça git
        </Link>
      )}
    </section>
  );
}

/** Kulüp sayfasında lig rozeti (yalnızca iki lig varken kulübün `division` alanı dolu). */
export function DivisionBadge({ club }: { club: Club }) {
  if (!club.division) return null;
  return (
    <Badge variant={club.division === "super" ? "home" : "outline"}>
      {DIVISION_LABELS[club.division]}
    </Badge>
  );
}

export { DIVISION_ZONE_LABELS };
