import { formatMatchMinute, type LiveRoundMatch } from "@kagz/shared";
import { Bell, BellOff, Radio, X, Star, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useClubs, useLiveRound } from "@/hooks/queries";
import "./round-ticker.css";

type Match = LiveRoundMatch;
type Notice = { match: Match; side: "home" | "away" | null };

export function newGoals(previous: Match[], matches: Match[], watched: string) {
  return matches.filter((m) => {
    const p = previous.find((x) => x.fixtureId === m.fixtureId);
    return (
      p &&
      m.fixtureId !== watched &&
      m.phase !== "waiting" &&
      p.phase !== "finished" &&
      m.score.home >= p.score.home &&
      m.score.away >= p.score.away &&
      (m.score.home > p.score.home || m.score.away > p.score.away)
    );
  });
}
function minute(m: Match) {
  return m.phase === "waiting"
    ? "–"
    : m.phase === "finished"
      ? "MS"
      : m.clock
        ? formatMatchMinute(m.clock)
        : "–";
}
function score(m: Match) {
  return m.phase === "waiting" ? "–" : m.score.home + " – " + m.score.away;
}
const live = (m: Match) => m.phase !== "waiting" && m.phase !== "finished";

export function RoundTicker({ fixtureId, hidden }: { fixtureId: string; hidden: boolean }) {
  const round = useLiveRound(fixtureId, true);
  const clubs = useClubs().data;
  const [open, setOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [pin, setPin] = useState<string>();
  const [queue, setQueue] = useState<Notice[]>([]);
  const previous = useRef<Match[]>([]);
  const matches = round.data?.matches;
  const goal = queue[0];
  useEffect(() => {
    if (!matches) return;
    const before = previous.current;
    previous.current = matches;
    const added = newGoals(before, matches, fixtureId).map((match): Notice => {
      const p = before.find((x) => x.fixtureId === match.fixtureId)!;
      const h = match.score.home > p.score.home,
        a = match.score.away > p.score.away;
      return { match, side: h === a ? null : h ? "home" : "away" };
    });
    setQueue((q) => {
      const keep = q.filter(({ match: m }) =>
        matches.some(
          (x) =>
            x.fixtureId === m.fixtureId &&
            x.score.home === m.score.home &&
            x.score.away === m.score.away,
        ),
      );
      if (muted) return q.length ? [] : q;
      return !added.length && keep.length === q.length ? q : [...keep, ...added];
    });
  }, [matches, fixtureId, muted]);
  useEffect(() => {
    if (!goal || hidden) return;
    const id = window.setTimeout(() => setQueue((q) => q.slice(1)), 6000);
    return () => window.clearTimeout(id);
  }, [goal, hidden]);
  const others = matches?.filter((m) => m.fixtureId !== fixtureId);
  if (hidden || !others?.length) return null;
  const picked = others.find((m) => m.fixtureId === pin);
  const ordered = [...others].sort(
    (a, b) => Number(b === picked) - Number(a === picked) || Number(live(b)) - Number(live(a)),
  );
  const club = (id: string) => clubs?.find((c) => c.id === id);
  const name = (id: string) => club(id)?.name ?? club(id)?.shortName ?? "…";
  const short = (id: string) => club(id)?.shortName ?? name(id);
  const row = (m: Match, compact: boolean) => {
    const active = goal?.match.fixtureId === m.fixtureId;
    const label = compact ? short : name;
    return (
      <span className="kr-line">
        <span className={live(m) ? "kr-time" : ""}>{minute(m)}</span>
        <span className={active && goal?.side === "home" ? "kr-hit" : ""}>
          {label(m.homeClubId)}
        </span>
        <b>{score(m)}</b>
        <span className={active && goal?.side === "away" ? "kr-hit" : ""}>
          {label(m.awayClubId)}
        </span>
      </span>
    );
  };
  return (
    <section
      aria-label="Diğer maçlar"
      className="kr-board"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <div className="kr-tools">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Radio size={16} />
          <span className="kr-full">Diğer maçlar</span>
          <span className="kr-mini">Skorlar</span>
          <b>
            {others.filter(live).length}
            <span className="kr-full"> canlı</span>
          </b>
          {open ? <X size={16} /> : <ChevronDown size={16} />}
        </button>
        <button
          type="button"
          aria-label="Gol bildirimleri"
          aria-pressed={!muted}
          onClick={() => {
            setMuted(!muted);
            setQueue([]);
          }}
        >
          {muted ? <BellOff size={16} /> : <Bell size={16} />}
        </button>
      </div>
      <div role="status" aria-live="polite" aria-atomic="true" className="kr-alert">
        {goal && (
          <div key={goal.match.fixtureId + score(goal.match)}>
            <div className="kr-flash">
              <Radio size={16} />
              <strong>GOL</strong>
              <span>
                {goal.side
                  ? name(goal.side === "home" ? goal.match.homeClubId : goal.match.awayClubId)
                  : "Skor güncellendi"}
              </span>
              {queue.length > 1 && <b>+{queue.length - 1}</b>}
              <button
                type="button"
                aria-label="Bildirimi kapat"
                onClick={() => setQueue((q) => q.slice(1))}
              >
                <X size={16} />
              </button>
            </div>
            {!open && row(goal.match, true)}
          </div>
        )}
      </div>
      {!open && picked && !goal && (
        <button
          className="kr-pin"
          type="button"
          aria-label="Sabitlenen maçı göster"
          onClick={() => setOpen(true)}
        >
          <Star size={14} fill="currentColor" />
          {row(picked, true)}
        </button>
      )}
      {open && (
        <div className="kr-list">
          {ordered.map((m) => (
            <button
              type="button"
              key={m.fixtureId}
              aria-pressed={picked === m}
              title={name(m.homeClubId) + " – " + name(m.awayClubId)}
              aria-label={
                name(m.homeClubId) +
                " " +
                score(m) +
                " " +
                name(m.awayClubId) +
                " • " +
                minute(m) +
                (picked === m ? " • Sabitlemeyi kaldır" : " • Sabitle")
              }
              className={m.fixtureId === goal?.match.fixtureId ? "kr-new" : ""}
              onClick={() => setPin(picked === m ? undefined : m.fixtureId)}
            >
              {row(m, false)}
              <Star size={15} fill={picked === m ? "currentColor" : "none"} />
            </button>
          ))}
          <small>Bir maçı sabitlemek için satıra dokun.</small>
        </div>
      )}
    </section>
  );
}
