import type { HeadToHead, HeadToHeadMatch, ManagerRecord } from "@kagz/shared";
import { Swords } from "lucide-react";
import { Link } from "react-router-dom";
import { useClubs, useMatchHeadToHead } from "@/hooks/queries";
import { cn } from "@/lib/utils";

function useClubNames(): Map<string, string> {
  const clubs = useClubs();
  return new Map((clubs.data ?? []).map((c) => [c.id, c.shortName]));
}

function scoreLine(m: HeadToHeadMatch, clubs: Map<string, string>) {
  const pen = m.penalties ? ` (pen. ${m.penalties.home}–${m.penalties.away})` : "";
  return `${clubs.get(m.homeClubId) ?? "?"} ${m.homeScore}–${m.awayScore} ${clubs.get(m.awayClubId) ?? "?"}${pen}`;
}

/** "3G 1B 2M" kısaltması. */
export const recordShort = (r: ManagerRecord) => `${r.wins}G ${r.draws}B ${r.losses}M`;

/**
 * İkili geçmiş (GAME_DESIGN › Menajer sayfası ve ikili geçmiş): iki menajerin aralarındaki resmi
 * maçlar; dostluk ve Salı Turnuvası ayrı satırda. Maç ekranı ve menajer sayfası kullanır.
 */
export function HeadToHeadView({
  data,
  title = "İkili geçmiş",
}: {
  data: HeadToHead;
  title?: string;
}) {
  const names = useClubNames();
  const { manager, opponent, record, recent, biggestMargin, friendly, tournament } = data;
  const extra = [
    friendly.played > 0 && `dostluk ${recordShort(friendly)}`,
    tournament && tournament.played > 0 && `Salı Turnuvası ${recordShort(tournament)}`,
  ].filter(Boolean);
  return (
    <section
      aria-label="İkili geçmiş"
      className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3"
    >
      <h2 className="text-sm font-semibold">
        {title}{" "}
        <span className="font-normal text-muted">
          {manager.name} – {opponent.name}
        </span>
      </h2>
      {record.played === 0 ? (
        <p className="text-sm text-muted">İki menajer daha önce resmi maçta karşılaşmadı.</p>
      ) : (
        <>
          <dl className="grid grid-cols-3 gap-1.5 text-center">
            {(
              [
                [manager.name, record.wins, "text-home"],
                ["Beraberlik", record.draws, "text-muted"],
                [opponent.name, record.losses, "text-away"],
              ] as const
            ).map(([label, n, tone]) => (
              <div key={label} className="rounded-md bg-surface-2 px-1 py-1.5">
                <dd className={cn("font-display text-xl font-bold tabular-nums", tone)}>{n}</dd>
                <dt className="truncate text-[11px] text-muted">{label}</dt>
              </div>
            ))}
          </dl>
          <p className="text-xs text-muted tabular-nums">
            {record.played} resmi maç · goller {record.goalsFor}–{record.goalsAgainst}
          </p>
          {biggestMargin && (
            <p className="text-xs">
              <span className="text-muted">En farklı maç: </span>
              {scoreLine(biggestMargin, names)}
            </p>
          )}
          <ul className="flex flex-col gap-1" aria-label="Son karşılaşmalar">
            {recent.map((m) => (
              <li key={m.fixtureId}>
                <Link
                  to={`/matches/${m.fixtureId}`}
                  className="flex min-h-11 items-center justify-between gap-2 rounded-md bg-surface-2 px-2 text-sm"
                >
                  <span className="truncate">{scoreLine(m, names)}</span>
                  <span className="shrink-0 text-xs text-muted">{m.season}. sezon</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      {extra.length > 0 && (
        <p className="text-xs text-muted tabular-nums">Resmi sayılmaz: {extra.join(" · ")}</p>
      )}
    </section>
  );
}

/** Maç ekranındaki ikili geçmiş; taraflardan biri bot ya da sahipsizse gösterilmez. */
export function HeadToHeadCard({ fixtureId }: { fixtureId: string }) {
  const h2h = useMatchHeadToHead(fixtureId);
  if (!h2h.data) return null;
  return <HeadToHeadView data={h2h.data} />;
}

/**
 * Sıradaki maç kartındaki tek satır: kendi menajerin açısından ikili geçmiş (`manager` ev
 * sahibinin menajeri olduğundan deplasmanda sayılar çevrilir).
 */
export function HeadToHeadLine({ fixtureId, home }: { fixtureId: string; home: boolean }) {
  const h2h = useMatchHeadToHead(fixtureId);
  if (!h2h.data) return null;
  const { record, opponent, manager } = h2h.data;
  const rival = home ? opponent : manager;
  const mine: ManagerRecord = home
    ? record
    : {
        ...record,
        wins: record.losses,
        losses: record.wins,
        goalsFor: record.goalsAgainst,
        goalsAgainst: record.goalsFor,
      };
  return (
    <Link
      to={`/managers/${rival.userId}`}
      className="flex min-h-11 items-center gap-2 rounded-md bg-surface-2 px-2 text-sm"
    >
      <Swords className="size-4 shrink-0 text-muted" aria-hidden />
      <span className="min-w-0 flex-1 truncate">
        {mine.played === 0 ? (
          <>{rival.name} ile ilk resmi maçın</>
        ) : (
          <>
            {rival.name} ile:{" "}
            <span className="font-semibold tabular-nums">{recordShort(mine)}</span>
          </>
        )}
      </span>
    </Link>
  );
}
