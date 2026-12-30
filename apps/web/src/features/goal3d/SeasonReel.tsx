import { useEffect, useMemo, useRef, useState } from "react";
import type { Club, GoalOfWeekWinner } from "@kagz/shared";
import { useMatch, useMatchReplay } from "@/hooks/queries";
import { wornKits } from "@/features/match/worn-kits";
import { fromDesign, kitCrestOf } from "./kit";
import { Goal3DViewer } from "./Goal3DViewer";
import { seasonPicks, seasonRecorder } from "./season-reel";

type Clubs = Map<string, Club>;
function Replay({
  winner,
  clubs,
  next,
  pause,
  frame,
}: {
  winner: GoalOfWeekWinner;
  clubs: Clubs;
  next: (skipped?: boolean) => void;
  pause: () => void;
  frame: (canvas: HTMLCanvasElement) => void;
}) {
  const g = winner.candidate;
  const match = useMatch(g.fixtureId);
  const data = match.data;
  const ready = data?.fixture.status === "played";
  const replay = useMatchReplay(g.fixtureId, ready);
  const home = data && clubs.get(data.fixture.homeClubId),
    away = data && clubs.get(data.fixture.awayClubId);
  const kits = useMemo(() => {
    const worn = wornKits(data, home, away);
    return (["home", "away"] as const).map((side) => {
      const club = side === "home" ? home : away;
      const design = worn?.[side];
      return {
        ...(design
          ? fromDesign(design)
          : {
              primary: club?.primaryColor ?? (side === "home" ? "#2667ca" : "#ef7720"),
              secondary: club?.secondaryColor ?? "#ffffff",
              pattern: club?.kitPattern,
            }),
        crest: kitCrestOf(club),
      };
    });
  }, [data, home, away]);
  const invalid = !!(
    match.error ||
    replay.error ||
    (data &&
      (!ready ||
        !data.events.some(
          (e) => e.type === "goal" && Math.abs(e.t - g.t) < 0.01 && e.playerId === g.playerId,
        ))) ||
    (replay.data &&
      (!replay.data.frames.length ||
        (replay.data.frames.length - 1) * replay.data.frameInterval < g.t - 0.5))
  );
  useEffect(() => {
    if (invalid) next(true);
  }, [invalid, next]);
  if (invalid || !data || !replay.data) return <p>Gol görüntüsü hazırlanıyor…</p>;
  return (
    <Goal3DViewer
      goalT={g.t}
      events={data.events}
      lineups={data.lineups}
      frames={replay.data.frames}
      frameInterval={replay.data.frameInterval}
      home={kits[0]!}
      away={kits[1]!}
      homeClubId={data.fixture.homeClubId}
      awayClubId={data.fixture.awayClubId}
      onEnd={() => next()}
      onReplayPause={pause}
      onReplayFrame={frame}
      onUnavailable={() => next(true)}
    />
  );
}

export function SeasonReel({
  winners,
  clubs,
  weekly = false,
}: {
  weekly?: boolean;
  winners: GoalOfWeekWinner[];
  clubs: Clubs;
}) {
  const [list, setList] = useState<GoalOfWeekWinner[]>([]);
  const [index, setIndex] = useState(0);
  const [ext, setExt] = useState("");
  const [url, setUrl] = useState("");
  const [message, setMessage] = useState("");
  const recording = useRef<ReturnType<typeof seasonRecorder>>(undefined);
  const current = list[index];
  const run = useRef(0);
  const cursor = useRef(-1);
  const skipped = useRef(0);
  useEffect(
    () => () => {
      run.current++;
      recording.current?.stop(true);
    },
    [],
  );
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  if (!winners.length && !list.length) return null;
  function start() {
    const session = ++run.current;
    const picks = weekly ? winners : seasonPicks(winners);
    setList(picks);
    setIndex(0);
    cursor.current = 0;
    skipped.current = 0;
    setUrl("");
    setMessage("");
    const unavailable = () => {
      if (session !== run.current) return;
      setMessage("Bu tarayıcıda kayıt oluşturulamadı.");
      recording.current = undefined;
    };
    try {
      recording.current = seasonRecorder(
        (url, extension) => {
          if (session === run.current) {
            setExt(extension);
            setUrl(url);
          } else URL.revokeObjectURL(url);
        },
        unavailable,
        weekly,
      );
    } catch {
      unavailable();
    }
    if (!recording.current) setMessage("Video kaydı desteklenmiyor. Goller sırayla oynatılacak.");
  }
  function next(skip = false) {
    if (cursor.current !== index) return;
    cursor.current++;
    if (skip) skipped.current++;
    recording.current?.pause();
    if (index + 1 === list.length) {
      const empty = skipped.current === list.length;
      recording.current?.stop(empty);
      recording.current = undefined;
      if (empty) setMessage("Bu seçkide izlenebilir kayıt bulunamadı.");
      else if (skipped.current) setMessage(skipped.current + " görüntü atlandı.");
    }
    setIndex(index + 1);
  }
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">
          {weekly
            ? winners.length === 1
              ? "Tek gol"
              : winners.length + " gollük özet"
            : "Sezonun en güzel golleri"}
        </h2>
        {!current ? (
          <button
            type="button"
            disabled={!winners.length}
            onClick={start}
            className="rounded-lg bg-teal-300 px-3 py-2 font-bold text-slate-950"
          >
            Özeti oynat
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              cursor.current = -1;
              run.current++;
              recording.current?.stop(true);
              recording.current = undefined;
              setList([]);
              setMessage("");
            }}
          >
            Kapat
          </button>
        )}
      </div>
      <p className="text-sm text-muted">
        {weekly
          ? "Tamamlanan lig maçlarından otomatik seçki."
          : "Haftanın golü kazananlarından zorluk puanı en yüksek beş gol."}{" "}
        Oynatma bitince sessiz video hazır olur. Tarayıcı MP4 desteklemiyorsa WebM kullanılır.
      </p>
      {current && (
        <>
          <div className="my-2 flex justify-between">
            <b>
              #{weekly ? index + 1 : list.length - index} · {current.candidate.playerName} ·{" "}
              {current.week}. hafta
            </b>
            <button type="button" onClick={() => next(true)}>
              Atla
            </button>
          </div>
          <div className="aspect-video min-h-64">
            <Replay
              key={current.candidate.id}
              winner={current}
              clubs={clubs}
              next={next}
              pause={() => recording.current?.pause()}
              frame={(canvas) => {
                if (cursor.current !== index) return;
                try {
                  recording.current?.frame(
                    canvas,
                    current,
                    weekly ? index + 1 : list.length - index,
                  );
                } catch {
                  run.current++;
                  recording.current?.stop(true);
                  recording.current = undefined;
                  setMessage("Kayıt kesildi. Gösterim sürüyor.");
                }
              }}
            />
          </div>
        </>
      )}
      {message && <p role="status">{message}</p>}
      {url && (
        <a
          className="font-bold text-teal-400"
          href={url}
          download={`KAGZ-${weekly ? "Hafta-" + list[0]?.week : "Sezon"}-${list.length === 1 ? list[0]?.candidate.minute + "dk" : "Goller"}.${ext}`}
        >
          {ext.toUpperCase()} indir
        </a>
      )}
    </section>
  );
}
