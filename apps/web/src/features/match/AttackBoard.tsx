import { thirdPasses, shotChain } from "./third-passes";
import { useMemo, useState, useEffect } from "react";
import { Link } from "react-router";
import {
  PITCH_LENGTH as L,
  PITCH_WIDTH as W,
  type MatchReplay,
  type MatchEvent,
} from "@kagz/shared";

import { interpolateFrame } from "./replay";
const labels = { goal: "Gol", shot: "Şut", offside: "Ofsayt", interception: "Pas arası" };
const delivery = (e: MatchEvent) => ["pass", "cross", "longBall"].includes(e.type);
// Sadece iki tamamlanmış pası etiketle. Pas arası ve ofsayt bir bağlantı sayılmaz.
function combinations(list: MatchEvent[]) {
  const tags = new Set<string>();
  for (let i = 2; i < list.length; i++) {
    const a = list[i - 2]!,
      b = list[i - 1]!,
      c = list[i]!;
    if (
      a.type !== "pass" ||
      b.type !== "pass" ||
      !a.playerId ||
      !b.playerId ||
      !c.playerId ||
      a.side !== b.side ||
      b.side !== c.side ||
      c.type === "offside" ||
      c.type === "interception" ||
      a.targetPlayerId !== b.playerId ||
      b.targetPlayerId !== c.playerId ||
      a.playerId === b.playerId ||
      b.playerId === c.playerId ||
      c.t - a.t > 10
    )
      continue;
    tags.add(
      a.playerId === c.playerId ? "A → B → A · Dönüş pası" : "A → B → C · Üç oyunculu bağlantı",
    );
  }
  return [...tags];
}
export function sequences(events: readonly MatchEvent[]) {
  return events.flatMap((end, i) => {
    const kind = end.type;
    if (kind !== "goal" && kind !== "shot" && kind !== "offside" && kind !== "interception")
      return [];
    if (!end.side || !end.snapshot) return [];
    if (kind === "shot" && events[i + 1]?.type === "goal") return [];
    const side = kind === "interception" ? (end.side === "home" ? "away" : "home") : end.side;
    const list = [end];
    for (let j = i - 1; j >= 0 && list.length < 8; j--) {
      const e = events[j]!;
      if (e.side !== side || !e.snapshot || end.t - e.t > 32) break;
      if (
        !delivery(e) &&
        e.type !== "dribble" &&
        !(kind === "goal" && j === i - 1 && e.type === "shot")
      )
        break;
      list.unshift(e);
    }
    if (list.length < 2) return [];
    const kick = list.at(-2)!;
    if ((kind === "offside" || kind === "interception") && !delivery(kick)) return [];
    const freeze = kick.snapshot!;
    const dir = side === "home" ? 1 : -1;
    const rivals = freeze[side === "home" ? "away" : "home"];
    const xs = rivals
      .filter((x, j) => j % 2 === 0 && x >= 0 && x <= L)
      .sort((a, b) => dir * (b - a));
    // Görsel ikinci savunmacı, top ve orta çizgi. Hakem kararı kayıttan gelir.
    const line =
      kind === "offside" && xs.length >= 2
        ? dir * Math.max(dir * xs[1]!, dir * freeze.ball[0], (dir * L) / 2)
        : null;
    const passes = list.filter(
      (e, j) =>
        delivery(e) &&
        e.targetPlayerId &&
        e.targetPlayerId === list[j + 1]?.playerId &&
        list[j + 1]?.side === side,
    );
    const change = passes.some(
      (e) => Math.abs(e.snapshot!.ball[1] - list[list.indexOf(e) + 1]!.snapshot!.ball[1]) > W / 2,
    );
    const start = list[0]!;
    const gain = Math.round((dir * (kick.snapshot!.ball[0] - start.snapshot!.ball[0])) / 10);
    return [
      {
        end,
        kind,
        side,
        start,
        kick,
        freeze,
        line,
        passes: passes.length,
        combinations: combinations(list),
        third: thirdPasses(list),
        chain:
          kind === "shot" || kind === "goal"
            ? shotChain(events, kind === "goal" ? i - 1 : i)
            : null,
        change,
        gain,
        points: list.map((e) => e.snapshot!.ball.join(",")).join(" "),
      },
    ];
  });
}
type Move = ReturnType<typeof sequences>[number];
function MapView({ move: m, replay }: { move: Move; replay?: MatchReplay }) {
  const [elapsed, seek] = useState(0);
  const [playing, play] = useState(false);
  const offside = m.kind === "offside";
  const originTime = offside ? m.kick.t : m.start.t;
  const duration = m.end.t - originTime;
  useEffect(() => {
    if (!playing) return;
    const origin = performance.now();
    const id = setInterval(() => {
      const time = Math.min(duration, (performance.now() - origin) / 2000);
      seek(time);
      if (time >= duration) play(false);
    }, 40);
    return () => clearInterval(id);
  }, [playing, duration]);
  const frame =
    replay && (elapsed > 0 || !offside)
      ? interpolateFrame(replay.frames, originTime + elapsed, replay.frameInterval)
      : m.freeze;
  const shown = frame ?? m.freeze;
  return (
    <div>
      <svg
        viewBox={`-16 -16 ${L + 32} ${W + 32}`}
        className="w-full rounded bg-emerald-950"
        role="img"
        aria-label={labels[m.kind] + " öncesindeki top rotası"}
      >
        <g fill="none" stroke="#82b8a5" strokeWidth="4">
          <rect width={L} height={W} />
          <path d="M525 0V680 M0 138H165V542H0 M1050 138H885V542H1050" />
          <circle cx="525" cy="340" r="91" />
        </g>
        {(["home", "away"] as const).map((s) =>
          shown[s].map((x, j, a) =>
            j % 2 || x < 0 || x > L ? null : (
              <circle
                key={s + j}
                cx={x}
                cy={a[j + 1]}
                r="13"
                fill={m.side === s ? "#59e7fc" : "#fb9275"}
              />
            ),
          ),
        )}
        {m.line !== null && (
          <line
            x1={m.line}
            x2={m.line}
            y2={W}
            stroke="#ff5858"
            strokeWidth="8"
            strokeDasharray="18 9"
          />
        )}
        <polyline
          points={m.points}
          stroke="white"
          strokeWidth="7"
          fill="none"
          strokeLinejoin="round"
        />
        <circle cx={m.start.snapshot!.ball[0]} cy={m.start.snapshot!.ball[1]} r="12" fill="white" />
        <circle
          cx={m.end.snapshot!.ball[0]}
          cy={m.end.snapshot!.ball[1]}
          r="18"
          stroke="#16202d"
          strokeWidth="4"
          fill="#ffdd56"
        />
        {replay && (
          <circle
            cx={shown.ball[0]}
            cy={shown.ball[1]}
            r="15"
            fill="white"
            stroke="black"
            strokeWidth="5"
          />
        )}
      </svg>
      {replay && duration > 0 && (
        <div className="mt-2 flex flex-wrap gap-3 text-sm">
          <button
            type="button"
            className="underline"
            onClick={() => {
              seek(0);
              play(!playing);
            }}
          >
            {playing
              ? offside
                ? "Pas anına dön"
                : "Başa dön"
              : offside
                ? "Ağır çekim · 0,5×"
                : "Atağı oynat · 0,5×"}
          </button>
          <input
            type="range"
            className="w-full"
            aria-label="Atak zamanı"
            min={0}
            max={duration}
            step={0.05}
            value={elapsed}
            onChange={(e) => {
              play(false);
              seek(Number(e.target.value));
            }}
          />
          {elapsed > 0 && !playing && (
            <button type="button" onClick={() => seek(0)}>
              {offside ? "Pas anına dön" : "Başa dön"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
export function GoalMap({ events, goalTime }: { events: readonly MatchEvent[]; goalTime: number }) {
  const m = useMemo(
    () =>
      sequences(events.filter((e) => e.t <= goalTime + 0.01)).find(
        (x) => x.kind === "goal" && Math.abs(x.end.t - goalTime) < 0.01,
      ),
    [events, goalTime],
  );
  return m ? (
    <div className="pointer-events-none absolute bottom-2 left-2 w-1/5 max-w-52 rounded bg-black/80 p-1 text-center text-xs text-white">
      <MapView move={m} />
      Gol yolu · {m.passes} pas
    </div>
  ) : null;
}
export function AttackBoard({
  events,
  href,
  home,
  away,
  replay,
}: {
  events: readonly MatchEvent[];
  href?: string;
  replay?: MatchReplay;
  home: string;
  away: string;
}) {
  const moves = useMemo(() => sequences(events), [events]);
  const [seq, select] = useState<number>();
  const m =
    moves.find((x) => x.end.seq === seq) ?? moves.find((x) => x.kind === "goal") ?? moves[0];
  if (!m) return null;
  const team = m.side === "home" ? home : away;
  const jump =
    href && href + (href.includes("?") ? "&" : "?") + "t=" + Math.max(0, Math.floor(m.start.t - 2));
  return (
    <section className="rounded-lg border border-border bg-surface p-3">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">Atağın gelişimi</h3>
        <select
          className="max-w-full rounded border border-border bg-surface p-2 text-sm"
          aria-label="Pozisyon seç"
          value={m.end.seq}
          onChange={(e) => select(Number(e.target.value))}
        >
          {moves.map((x) => (
            <option key={x.end.seq} value={x.end.seq}>
              {x.end.minute}′ · {labels[x.kind]} · {x.end.side === "home" ? home : away}
            </option>
          ))}
        </select>
      </div>
      <div className="grid items-center gap-3 sm:grid-cols-2">
        <MapView key={m.end.seq} move={m} replay={replay?.frames.length ? replay : undefined} />
        <div className="space-y-2 text-sm">
          <strong>
            {team} {m.side === "home" ? "→" : "←"} · {m.passes} başarılı pas
          </strong>
          <p>
            Bu kesitte pasla son bölgeye giriş {m.third.entries} · Bölge içi pas {m.third.inside}
          </p>
          {m.combinations.map((tag) => (
            <p key={tag} className="rounded-md bg-surface-2 px-3 py-2 font-semibold">
              {tag}
            </p>
          ))}
          {m.chain && (
            <p>
              Şuta gelen son bölge atağında {m.chain.total} iç pas · Şuttan hemen önce kesintisiz{" "}
              {m.chain.unbroken} pas
            </p>
          )}
          {m.gain > 0 && (
            <p>
              Son aksiyondan önce {m.gain} m ilerledi.{m.change ? " Oyun kanat değiştirdi." : ""}
            </p>
          )}
          <p>
            Maç kaydında mavi hücum, turuncu savunma. Beyaz çizgi topun olaylar arasındaki yolunu,
            sarı nokta bitişi gösterir.
          </p>
          {m.line !== null && (
            <p>Kırmızı çizgi pas anındaki yaklaşık ofsayt sınırıdır. Karar maç kaydından alınır.</p>
          )}
          {jump && (
            <Link className="inline-block font-semibold underline" to={jump}>
              Atağı baştan izle
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}
