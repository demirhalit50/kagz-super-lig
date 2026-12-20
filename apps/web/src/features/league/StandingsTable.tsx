import {
  DIVISION_ZONE_LABELS,
  type Club,
  type DivisionZone,
  type FormResult,
  type StandingRow,
} from "@kagz/shared";
import { ArrowUp, ArrowDown } from "lucide-react";
import { Link } from "react-router";
import { MatchdayBadge } from "@/components/ClubBadge";
import { cn } from "@/lib/utils";
import { ZONE_BAR } from "./Divisions";

const FORM_LABEL: Record<FormResult, string> = { W: "G", D: "B", L: "M" };
const FORM_TEXT: Record<FormResult, string> = { W: "galibiyet", D: "beraberlik", L: "mağlubiyet" };
const FORM_CLASS: Record<FormResult, string> = {
  W: "bg-success/20 text-success",
  D: "bg-surface-2 text-muted",
  L: "bg-danger/20 text-danger",
};

/**
 * Puan tablosu. Telefonda yalnızca sıra, kulüp, O, AV, P (dar ekranda kayma olmasın);
 * md ve üstünde G/B/M, atılan/yenilen ve son 5 maç da görünür. Kendi kulübün vurgulanır.
 */
export function StandingsTable({
  rows,
  clubs,
  ownClubId,
  zoneOf,
  previous,
}: {
  rows: StandingRow[];
  clubs: Map<string, Club>;
  ownClubId?: string | null;
  /** İki lig varken sıranın bölgesi (çıkar / play-off / düşer). */
  previous?: ReadonlyMap<string, number>;
  zoneOf?: (position: number) => DivisionZone | null;
}) {
  const zones = zoneOf
    ? (["promotion", "playoff", "relegation"] as const).filter((z) =>
        rows.some((r) => zoneOf(r.position) === z),
      )
    : [];
  const wide = "hidden md:table-cell";
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-surface">
      <table className="w-full text-sm tabular-nums">
        <caption className="sr-only">Puan tablosu</caption>
        <thead className="text-xs text-muted">
          <tr className="border-b border-border">
            <th scope="col" className="w-8 py-2 text-center font-medium">
              #
            </th>
            <th scope="col" className="py-2 text-left font-medium">
              Kulüp
            </th>
            <Th title="Oynanan">O</Th>
            <Th title="Galibiyet" className={wide}>
              G
            </Th>
            <Th title="Beraberlik" className={wide}>
              B
            </Th>
            <Th title="Mağlubiyet" className={wide}>
              M
            </Th>
            <Th title="Atılan gol" className={wide}>
              A
            </Th>
            <Th title="Yenilen gol" className={wide}>
              Y
            </Th>
            <Th title="Averaj">AV</Th>
            <Th title="Puan" className="w-11 pr-2 pl-1 text-center sm:w-16 sm:pr-3 sm:pl-3">
              P
            </Th>
            <th scope="col" className={cn(wide, "py-2 pr-3 text-left font-medium")}>
              Son 5
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const club = clubs.get(r.clubId);
            const own = r.clubId === ownClubId;
            const zone = zoneOf?.(r.position) ?? null;
            return (
              <tr
                key={r.clubId}
                className={cn(
                  "border-b border-border/50 last:border-0",
                  own ? "bg-home/15" : "hover:bg-surface-2/60",
                )}
                aria-current={own ? "true" : undefined}
              >
                <td className="relative py-1 text-center text-muted">
                  {zone && (
                    <span
                      aria-hidden="true"
                      className={cn("absolute inset-y-1 left-0 w-1 rounded-r", ZONE_BAR[zone])}
                    />
                  )}
                  {r.position}
                  {previous?.has(r.clubId) && (
                    <Movement
                      key={previous.get(r.clubId)! - r.position}
                      delta={previous.get(r.clubId)! - r.position}
                    />
                  )}
                  {zone && <span className="sr-only">, {DIVISION_ZONE_LABELS[zone]}</span>}
                </td>
                <td className="max-w-0 py-1">
                  <Link to={`/clubs/${r.clubId}`} className="flex min-h-11 items-center gap-2 pr-1">
                    {club && <MatchdayBadge club={club} size="md" />}
                    <span className={cn("truncate", own && "font-bold")}>
                      {club?.name ?? r.clubId}
                    </span>
                    {own && (
                      <span className="hidden shrink-0 rounded bg-home px-1.5 py-0.5 text-[11px] font-bold tracking-wider text-background md:inline">
                        SEN
                      </span>
                    )}
                    {r.deduction !== undefined && (
                      <span className="shrink-0 text-xs font-semibold text-danger">
                        −{r.deduction}
                        <span className="sr-only"> puan cezası</span>
                      </span>
                    )}
                  </Link>
                </td>
                <Td>{r.played}</Td>
                <Td className={wide}>{r.won}</Td>
                <Td className={wide}>{r.drawn}</Td>
                <Td className={wide}>{r.lost}</Td>
                <Td className={wide}>{r.goalsFor}</Td>
                <Td className={wide}>{r.goalsAgainst}</Td>
                <Td
                  className={cn(
                    r.goalDifference > 0 && "text-success",
                    r.goalDifference < 0 && "text-danger",
                  )}
                >
                  {r.goalDifference > 0
                    ? `+${r.goalDifference}`
                    : r.goalDifference < 0
                      ? `−${-r.goalDifference}`
                      : 0}
                </Td>
                <td className="py-1 pr-2 pl-1 text-center sm:pr-3 sm:pl-3">
                  <span
                    className={cn(
                      "inline-flex h-7 min-w-8 items-center justify-center rounded-md px-1 font-display font-bold",
                      own ? "bg-home text-background" : "bg-surface-2",
                    )}
                  >
                    {r.points}
                  </span>
                </td>
                <td className={cn(wide, "py-1 pr-3")}>
                  <span
                    className="flex gap-0.5"
                    aria-label={`Son maçlar: ${r.form.map((x) => FORM_TEXT[x]).join(", ") || "yok"}`}
                  >
                    {r.form.map((x, i) => (
                      <span
                        key={i}
                        aria-hidden="true"
                        className={cn(
                          "flex size-5 items-center justify-center rounded text-[11px] font-bold",
                          FORM_CLASS[x],
                        )}
                      >
                        {FORM_LABEL[x]}
                      </span>
                    ))}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {zones.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border px-3 py-2 text-xs">
          {zones.map((z) => (
            <li key={z} className="flex items-center gap-1.5">
              <span aria-hidden="true" className={cn("h-3 w-1 rounded", ZONE_BAR[z])} />
              {DIVISION_ZONE_LABELS[z]}
            </li>
          ))}
        </ul>
      )}
      <p className="border-t border-border px-3 py-2 text-xs text-muted">
        O: oynanan · AV: averaj · P: puan. Eşitlikte ikili averaj (aralarındaki maçlar bitince),
        sonra genel averaj ve atılan gol.
        {rows.some((r) => r.deduction !== undefined) && (
          <>
            {" "}
            <span className="font-semibold text-danger">−3</span> gibi kırmızı sayı: kredi borcunu
            vadesinde ödemeyen kulübün silinen puanı (P'den düşüldü).
          </>
        )}
      </p>
    </div>
  );
}

function Movement({ delta }: { delta: number }) {
  const text =
    delta === 0
      ? "Geçen haftaya göre sıra değişmedi"
      : Math.abs(delta) + " sıra " + (delta > 0 ? "yükseldi" : "düştü");
  const Icon = delta > 0 ? ArrowUp : ArrowDown;
  return (
    <span
      role="img"
      title={text}
      aria-label={text}
      className={cn(
        "mx-auto flex h-3.5 w-fit items-center justify-center rounded px-0.5 text-[11px] font-semibold",
        delta > 0 ? "rank-up bg-success/10" : delta < 0 ? "rank-down bg-danger/10" : null,
        delta > 0 ? "text-success" : delta < 0 ? "text-danger" : "text-muted",
      )}
    >
      {delta === 0 ? (
        "–"
      ) : (
        <>
          <Icon className="size-3" aria-hidden />
          {Math.abs(delta)}
        </>
      )}
    </span>
  );
}

function Th({
  children,
  title,
  className,
}: {
  children: string;
  title: string;
  className?: string;
}) {
  return (
    <th scope="col" title={title} className={cn("w-9 py-2 text-right font-medium", className)}>
      <abbr title={title} className="no-underline">
        {children}
      </abbr>
    </th>
  );
}

function Td({ children, className }: { children: React.ReactNode; className?: string }) {
  return <td className={cn("py-1 text-right", className)}>{children}</td>;
}
