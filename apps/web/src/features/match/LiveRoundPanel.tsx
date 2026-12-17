import {
  DIVISION_LABELS,
  formatMatchMinute,
  type Club,
  type LiveRoundMatch,
  type LiveStandingRow,
} from "@kagz/shared";
import { useEffect, useMemo, useRef } from "react";
import { ClubBadge } from "@/components/ClubBadge";
import { useClubs, useLiveRound, useMe } from "@/hooks/queries";
import { useFlip } from "@/hooks/useFlip";
import { cn } from "@/lib/utils";

/** İzlenen maçta gol olunca sunucu saatinin de gole varması için kısa bekleme (ms). */
const GOAL_REFRESH_DELAY_MS = 1_500;

interface Props {
  fixtureId: string;
  /** İzlenen maçta ekranda görünen gol sayısı: değişince skorlar ve tablo hemen yenilenir. */
  goals: number;
}

/**
 * Canlı maç ekranındaki "Skorlar" paneli (GAME_DESIGN › Maç izleme kuralları › Diğer maçlar ve
 * canlı puan durumu): aynı anda oynanan maçların skorları ve lig maçında canlı puan durumu. Her
 * maçın skoru kendi yayın saatiyle açılmış gollerdir; tabloda başlamış maçlar o anki skoruyla
 * bitmiş sayılır, ok canlı maçlar başlamadan önceki sıraya göredir.
 */
export function LiveRoundPanel({ fixtureId, goals }: Props) {
  const round = useLiveRound(fixtureId, true);
  const clubs = useClubs();
  const me = useMe();
  const clubMap = useMemo(() => new Map((clubs.data ?? []).map((c) => [c.id, c])), [clubs.data]);
  const ownClubId = me.data?.user?.clubId ?? null;
  // Sıra değişince satır yeni yerine kayarak gider.
  const flipRef = useFlip<HTMLTableSectionElement>(
    (round.data?.standings?.rows ?? []).map((r) => r.clubId),
  );

  // Kendi maçında gol: bir sonraki yoklamayı beklemeden yenile.
  const { refetch } = round;
  const seen = useRef(goals);
  useEffect(() => {
    if (seen.current === goals) return;
    seen.current = goals;
    const timer = setTimeout(() => void refetch(), GOAL_REFRESH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [goals, refetch]);

  if (round.isPending) return <p className="px-3 py-3 text-sm text-muted">Skorlar yükleniyor…</p>;
  if (!round.data) return <p className="px-3 py-3 text-sm text-muted">Skorlar alınamadı.</p>;
  const { matches, standings } = round.data;
  const watched = matches.find((m) => m.fixtureId === fixtureId);
  const watchedClubs = new Set(watched ? [watched.homeClubId, watched.awayClubId] : []);

  return (
    <div className="@container flex flex-col gap-3 py-2">
      <section aria-labelledby="live-round-matches">
        <h3 id="live-round-matches" className="px-3 pb-1 text-xs font-semibold text-muted">
          Maçlar
        </h3>
        <ul>
          {matches.map((m) => (
            <MatchRow
              key={m.fixtureId}
              match={m}
              clubs={clubMap}
              watched={m.fixtureId === fixtureId}
            />
          ))}
        </ul>
      </section>

      {standings && (
        <section aria-labelledby="live-round-table">
          <h3 id="live-round-table" className="px-3 pb-1 text-xs font-semibold text-muted">
            Canlı puan durumu
            {standings.division && ` · ${DIVISION_LABELS[standings.division]}`}
          </h3>
          <table className="w-full text-xs tabular-nums">
            <caption className="sr-only">Canlı puan durumu</caption>
            <thead className="text-muted">
              <tr className="border-b border-border">
                <th scope="col" className="w-11 py-1 pl-2 text-left font-medium">
                  #
                </th>
                <th scope="col" className="py-1 text-left font-medium">
                  Kulüp
                </th>
                <Th title="Oynanan">O</Th>
                <Th title="Averaj">AV</Th>
                <Th title="Puan" className="pr-3">
                  P
                </Th>
              </tr>
            </thead>
            <tbody ref={flipRef}>
              {standings.rows.map((r) => (
                <TableRow
                  key={r.clubId}
                  row={r}
                  club={clubMap.get(r.clubId)}
                  own={r.clubId === ownClubId}
                  inMatch={watchedClubs.has(r.clubId)}
                />
              ))}
            </tbody>
          </table>
          <p className="border-t border-border px-3 pt-2 text-[11px] text-muted">
            <span className="text-danger">●</span> maçı sürüyor. Canlı maçlar şu anki skoruyla
            bitmiş sayılır; ok, maçlar başlamadan önceki sıraya göre.
          </p>
        </section>
      )}
    </div>
  );
}

function MatchRow({
  match: m,
  clubs,
  watched,
}: {
  match: LiveRoundMatch;
  clubs: Map<string, Club>;
  watched: boolean;
}) {
  const home = clubs.get(m.homeClubId)?.name ?? "…";
  const away = clubs.get(m.awayClubId)?.name ?? "…";
  const status =
    m.phase === "live" && m.clock
      ? {
          text: formatMatchMinute(m.clock),
          sr: `${formatMatchMinute(m.clock).slice(0, -1)}. dakika`,
        }
      : m.phase === "finished"
        ? { text: "MS", sr: "Maç sonu" }
        : { text: "–", sr: "Başlamadı" };
  const lead = (side: "home" | "away") =>
    m.phase !== "waiting" && m.score[side] > m.score[side === "home" ? "away" : "home"];
  return (
    <li
      className={cn(
        "grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-2 @md:grid-cols-[2.5rem_minmax(0,18rem)_auto] border-b border-border/60 px-2 py-1 text-sm last:border-0",
        watched && "bg-home/10",
      )}
      aria-current={watched ? "true" : undefined}
    >
      <span
        className={cn(
          "row-span-2 text-center text-xs tabular-nums",
          m.phase === "live" ? "font-semibold text-danger" : "text-muted",
        )}
      >
        <span aria-hidden="true">{status.text}</span>
        <span className="sr-only">{status.sr}:</span>
      </span>
      <span className={cn("truncate", watched && "font-semibold")}>{home}</span>
      <Goals value={m.score.home} lead={lead("home")} />
      <span className={cn("truncate", watched && "font-semibold")}>{away}</span>
      <Goals value={m.score.away} lead={lead("away")} />
    </li>
  );
}

function Goals({ value, lead }: { value: number; lead: boolean }) {
  return (
    <span
      className={cn(
        "w-5 text-right font-display tabular-nums",
        lead ? "font-bold text-foreground" : "text-muted",
      )}
    >
      {value}
    </span>
  );
}

function TableRow({
  row: r,
  club,
  own,
  inMatch,
}: {
  row: LiveStandingRow;
  club: Club | undefined;
  own: boolean;
  inMatch: boolean;
}) {
  const moved = r.previousPosition - r.position;
  return (
    <tr
      className={cn("border-b border-border/50 last:border-0", own && "bg-home/10")}
      aria-current={own ? "true" : undefined}
    >
      <td className="py-1 pl-2 whitespace-nowrap text-muted">
        {r.position}
        {moved > 0 && (
          <span className="ml-1 text-[10px] font-semibold text-success">
            <span aria-hidden="true">▲{moved}</span>
            <span className="sr-only">, {moved} sıra yükseldi</span>
          </span>
        )}
        {moved < 0 && (
          <span className="ml-1 text-[10px] font-semibold text-danger">
            <span aria-hidden="true">▼{-moved}</span>
            <span className="sr-only">, {-moved} sıra düştü</span>
          </span>
        )}
      </td>
      <td className="max-w-0 py-1">
        <span className="flex min-h-7 items-center gap-1.5 pr-1">
          {club && (
            // Dar panelde (telefon yatay) yer ada kalsın.
            <span className="hidden shrink-0 @xs:inline-flex">
              <ClubBadge club={club} size="sm" />
            </span>
          )}
          <span className={cn("truncate", (own || inMatch) && "font-semibold")}>
            {club?.name ?? "…"}
          </span>
          {r.live && (
            <span className="shrink-0 text-[10px] text-danger">
              <span aria-hidden="true">●</span>
              <span className="sr-only">maçı sürüyor</span>
            </span>
          )}
        </span>
      </td>
      <td className="py-1 text-right">{r.played}</td>
      <td className="py-1 text-right">
        {r.goalDifference > 0 ? `+${r.goalDifference}` : r.goalDifference}
      </td>
      <td className="py-1 pr-3 text-right font-display font-bold">{r.points}</td>
    </tr>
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
    <th scope="col" className={cn("w-7 py-1 text-right font-medium", className)}>
      <abbr title={title} className="no-underline">
        {children}
      </abbr>
    </th>
  );
}
