import { formatMatchMinute, type LiveRoundMatch } from "@kagz/shared";
import { Bell, BellOff, Radio, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useClubs, useLiveRound } from "@/hooks/queries";

export function newGoals(previous: LiveRoundMatch[], matches: LiveRoundMatch[], watched: string) {
  return matches.filter((m) => {
    const before = previous.find((x) => x.fixtureId === m.fixtureId);
    return (
      m.fixtureId !== watched &&
      m.phase !== "waiting" &&
      before &&
      before.phase !== "finished" &&
      m.score.home + m.score.away > before.score.home + before.score.away
    );
  });
}

function minute(m: LiveRoundMatch) {
  return m.phase === "finished" ? "MS" : m.clock ? formatMatchMinute(m.clock) : "–";
}

export function RoundTicker({ fixtureId, hidden }: { fixtureId: string; hidden: boolean }) {
  const round = useLiveRound(fixtureId, true);
  const clubs = useClubs().data;
  const [open, setOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [queue, setQueue] = useState<LiveRoundMatch[]>([]);
  const previous = useRef<LiveRoundMatch[]>([]);
  const matches = round.data?.matches;
  const goal = queue[0];
  useEffect(() => {
    if (!matches) return;
    const added = newGoals(previous.current, matches, fixtureId);
    previous.current = matches;
    if (!muted && added.length)
      setQueue((q) => [
        ...q.filter((a) => !added.some((b) => a.fixtureId === b.fixtureId)),
        ...added,
      ]);
  }, [fixtureId, matches, muted]);
  useEffect(() => {
    if (!goal || hidden) return;
    const id = window.setTimeout(() => setQueue((q) => q.slice(1)), 6000);
    return () => window.clearTimeout(id);
  }, [goal, hidden]);
  const others = matches?.filter((m) => m.fixtureId !== fixtureId);
  if (hidden || !others?.length) return null;
  const club = (id: string) => clubs?.find((c) => c.id === id);
  const row = (m: LiveRoundMatch) => {
    const home = club(m.homeClubId),
      away = club(m.awayClubId);
    return (
      <div
        key={m.fixtureId}
        className="grid grid-cols-[2.25rem_1fr_auto_1fr] items-center gap-1.5 px-2 py-2 text-xs font-bold tabular-nums"
        title={home?.name + " – " + away?.name}
      >
        <span className="text-cyan-200">{minute(m)}</span>
        <span className="truncate text-right">{home?.shortName ?? "…"}</span>
        <b className="rounded bg-white px-2 py-0.5 text-sm text-slate-950">
          {m.phase === "waiting" ? "–" : m.score.home + " : " + m.score.away}
        </b>
        <span className="truncate">{away?.shortName ?? "…"}</span>
      </div>
    );
  };
  return (
    <div
      className="absolute top-12 left-2 z-10 flex max-h-[calc(100%-3.5rem)] max-w-[calc(100%-1rem)] flex-col items-start gap-1 overflow-y-auto overscroll-contain text-white"
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
    >
      <div className="flex shrink-0 items-center rounded-lg border border-white/20 bg-[#06172bee] shadow-md">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex min-h-9 items-center gap-2 px-3 text-xs font-semibold"
        >
          {open ? <X size={15} /> : <Radio size={15} className="text-cyan-300" />} Diğer maçlar{" "}
          <span className="text-cyan-200">{others.length}</span>
        </button>
        <button
          type="button"
          aria-label="Gol bildirimleri"
          aria-pressed={!muted}
          onClick={() => {
            setMuted(!muted);
            setQueue([]);
          }}
          className="grid size-9 place-items-center border-l border-white/15"
        >
          {muted ? <BellOff size={15} /> : <Bell size={15} className="text-emerald-300" />}
        </button>
      </div>
      <div
        role="status"
        aria-live="polite"
        className="w-56 max-w-full shrink-0 overflow-hidden rounded-lg bg-[#071829f5] shadow-lg empty:hidden"
      >
        {goal && (
          <>
            <div className="flex items-center gap-2 bg-emerald-300 px-2 py-1.5 text-xs font-black text-slate-950">
              <Radio size={15} /> GOL HABERİ
            </div>
            {row(goal)}
          </>
        )}
      </div>
      {open && (
        <div className="w-56 max-w-full shrink-0 divide-y divide-white/10 rounded-lg border border-white/20 bg-[#071829f5] shadow-lg">
          {others.map(row)}
        </div>
      )}
    </div>
  );
}
