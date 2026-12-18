import { formatMatchMinute, type Club, type Fixture, type LiveRoundMatch } from "@kagz/shared";
import { useState } from "react";
import { Link } from "react-router";
import { MatchdayBadge } from "@/components/ClubBadge";
import { formatKickoff } from "@/lib/format";
import { useLiveRound } from "@/hooks/queries";

type Score = LiveRoundMatch["score"];

// İlk veri, skor düzeltmesi ve birden fazla golle geri dönülen arka plan
// sekmesi için gol efekti gösterme. Aynı skor tekrar geldiğinde başlatma.
function GoalLight({ score }: { score: Score }) {
  const [last, setLast] = useState<{ score: Score; side?: "home" | "away" }>({ score });
  const h = score.home - last.score.home,
    a = score.away - last.score.away;
  if (h || a) {
    const side = h === 1 && !a ? "home" : a === 1 && !h ? "away" : undefined;
    setLast({ score, side });
  }
  if (!last.side) return null;
  return (
    <span
      aria-hidden
      key={score.home + "-" + score.away}
      className={`fixture-goal fixture-goal-${last.side}`}
    />
  );
}

export function MatchdayFace({ fixture, clubs }: { fixture: Fixture; clubs: Map<string, Club> }) {
  const live = fixture.status === "live";
  const round = useLiveRound(fixture.id, live);
  const match =
    live && !round.isError
      ? round.data?.matches.find(
          (m) =>
            m.fixtureId === fixture.id &&
            m.homeClubId === fixture.homeClubId &&
            m.awayClubId === fixture.awayClubId,
        )
      : undefined;
  const date = formatKickoff(fixture.scheduledAt).split(" ");
  const time = date.pop();
  const minute = match?.clock?.minute;
  const duration = minute && minute > 90 ? 120 : 90;
  const progress =
    match?.phase === "finished" ? 100 : Math.min(100, (100 * (minute ?? 0)) / duration);
  const label =
    match?.phase === "finished"
      ? "Maç sonu"
      : match?.clock
        ? formatMatchMinute(match.clock)
        : "Canlı";
  return (
    <>
      <Link
        to={`/matches/${fixture.id}`}
        className="fixture-teams grid min-h-20 flex-1 grid-cols-[1fr_auto_1fr] items-center gap-1 rounded-md text-center"
      >
        {[fixture.homeClubId, fixture.awayClubId].map((id) => {
          const team = clubs.get(id);
          return (
            <div key={id} className="flex min-w-0 flex-col items-center gap-1">
              {team && <MatchdayBadge club={team} size="lg" />}
              <span className="line-clamp-2 font-display text-xs font-bold break-words sm:text-sm">
                {team?.name ?? "?"}
              </span>
            </div>
          );
        })}
        <div
          className="col-start-2 row-start-1 min-w-20 tabular-nums"
          aria-live="polite"
          aria-atomic="true"
        >
          {match && match.phase !== "waiting" ? (
            <>
              <span className="block text-sm font-semibold text-success">{label}</span>
              <b className="block font-display text-3xl leading-tight sm:text-4xl">
                {match.score.home} – {match.score.away}
              </b>
            </>
          ) : live ? (
            <span className="text-xs text-muted">
              {match?.phase === "waiting"
                ? "Başlamak üzere"
                : round.isError
                  ? "Maça git"
                  : "Skor bekleniyor"}
            </span>
          ) : (
            <>
              <b className="font-display text-2xl sm:text-3xl">{time}</b>
              <p className="text-xs text-muted">{date.join(" ")}</p>
            </>
          )}
        </div>
      </Link>
      {match && match.phase === "live" && <GoalLight key={fixture.id} score={match.score} />}
      {live && (
        <div className="h-0.5 overflow-hidden rounded-full bg-white/15" aria-hidden>
          <div className="fixture-time h-full bg-success" style={{ width: progress + "%" }} />
        </div>
      )}
    </>
  );
}
