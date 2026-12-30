import { LockerTalk, TALK_MS } from "./LockerTalk";
import { ArrivalScreen } from "./ArrivalScreen";
import { ARRIVAL_MS } from "./arrival-time";
import {
  FORMATION_LAYOUTS,
  POSITION_LABELS,
  type Club,
  type Fixture,
  type Formation,
  type KitDesign,
  type LineupEntry,
  type MatchLineups,
  type Position,
  type Side,
} from "@kagz/shared";
import { ChevronLeft, ChevronRight, MapPin, Pause, Play, SkipForward } from "lucide-react";
import { useState, useEffect, useRef, type CSSProperties } from "react";
import { MatchdayBadge } from "@/components/ClubBadge";
import { PlayerKit } from "@/components/Kit";
import { formatKickoff } from "@/lib/format";
import { withUploadedImages } from "./worn-kits";
import { formationOf } from "./formation-of";
import { soundEngine } from "@/lib/audio/engine";
import { useMatchSoundscape } from "../audio/hooks";
import { EXIT_SECONDS, WARMUP_SECONDS } from "../goal3d/entrance-motion";
import { useEntrance } from "./useEntrance";
import "./opening.css";

export interface OpeningData {
  fixture: Fixture;
  home: Club;
  away: Club;
  kits: Record<Side, KitDesign> | null;
  lineups: MatchLineups;
  probable?: Partial<Record<Side, boolean>>;
}
const fullStages = [
  "teams",
  "arrival",
  "home",
  "away",
  "warm",
  "homeRoom",
  "awayRoom",
  "entrance",
] as const;
export const INTRO_MS = [
  3000,
  ARRIVAL_MS,
  5000,
  5000,
  WARMUP_SECONDS * 1000,
  TALK_MS,
  TALK_MS,
  EXIT_SECONDS * 1000,
] as const;
const sideLabel = { home: "Ev sahibi", away: "Deplasman" };
const labels = {
  friendly: "Dostluk maçı",
  cup: "Kupa",
  playoff: "Play-off",
  tournament: "Salı Turnuvası",
  league: "Lig",
};

export function openingData(
  fixture: Fixture,
  home: Club | undefined,
  away: Club | undefined,
  kits: OpeningData["kits"],
  lineups: MatchLineups | null,
): OpeningData | null {
  if (
    !home ||
    !away ||
    fixture.forfeit ||
    !lineups ||
    home.id !== fixture.homeClubId ||
    away.id !== fixture.awayClubId
  )
    return null;
  for (const side of ["home", "away"] as const) {
    const group = lineups[side];
    if (
      group.length !== 11 ||
      new Set(group.map((p) => p.slot)).size !== 11 ||
      new Set(group.map((p) => p.playerId)).size !== 11
    )
      return null;
  }
  return { fixture, home, away, kits, lineups };
}

function Teams({ data }: { data: OpeningData }) {
  const { home, fixture } = data;
  return (
    <div className="bo-teams">
      <div className="bo-fixture">
        {labels[fixture.competition ?? "league"]}
        {(fixture.competition ?? "league") === "league" && " · " + fixture.round + ". hafta"}
      </div>
      <div className="bo-faceoff">
        {(["home", "away"] as const).map((side) => (
          <div key={side} className={"bo-club bo-" + side}>
            <div className="bo-crest">
              <MatchdayBadge club={data[side]} size="lg" />
            </div>
            <strong>{data[side].name}</strong>
            <small>{sideLabel[side]}</small>
          </div>
        ))}
        <div className="bo-versus" aria-hidden>
          VS
        </div>
      </div>
      <div className="bo-venue">
        {home.stadiumName && (
          <>
            <MapPin aria-hidden />
            {home.stadiumName}
            <span>·</span>
          </>
        )}
        {formatKickoff(fixture.scheduledAt)}
      </div>
    </div>
  );
}

// Her hattı eşit aralıkla yay. Aynı hattaki oyuncuların sağ-sol sırası
// maçın gerçek yuvalarından gelir, ör. 4-3-3'te ön libero merkezde kalır.
export function pitchPlaces(formation: Formation) {
  const layout = FORMATION_LAYOUTS[formation];
  const rows = [1, ...formation.split("-").map(Number)];
  const places = new Map<number, { left: string; top: string }>();
  let start = 0;
  rows.forEach((size, row) => {
    const slots = layout
      .slice(start, start + size)
      .map((s, i) => ({ ...s, slot: start + i }))
      .sort((a, b) => a.y - b.y);
    const mean = slots.reduce((sum, s) => sum + s.x, 0) / size;
    slots.forEach((s, i) => {
      const x = 50 + (i - (size - 1) / 2) * Math.min(90 / size, 31);
      const y = 89 - (78 * row) / (rows.length - 1) - (s.x - mean) * 69;
      places.set(s.slot, { left: x + "%", top: y + "%" });
    });
    start += size;
  });
  return places;
}

function FormationField({
  players,
  formation,
  kit,
}: {
  players: LineupEntry[];
  formation: Formation;
  kit: KitDesign | null;
}) {
  const places = pitchPlaces(formation);
  return (
    <div className="bo-pitch" aria-hidden>
      <svg
        viewBox="0 0 600 440"
        preserveAspectRatio="none"
        className="bo-markings"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      >
        <path d="M16 12H584V428H16Z M16 220H584 M178 428V346H422V428 M244 428V400H356V428 M178 12V94H422V12 M244 12V40H356V12 M262 12V4H338V12 M262 428V436H338V428 M261 346Q300 310 339 346 M261 94Q300 130 339 94" />
        <circle cx="300" cy="220" r="50" />
        <circle cx="300" cy="220" r="3" fill="currentColor" />
      </svg>
      {players.map((p, i) => (
        <div
          key={p.slot}
          className="bo-slot"
          style={{ ...places.get(p.slot), animationDelay: 120 + i * 76 + "ms" }}
        >
          {kit ? (
            <PlayerKit kit={kit} number={p.shirtNumber ?? undefined} className="bo-shirt" />
          ) : (
            <b>{p.shirtNumber ?? "–"}</b>
          )}
          <span>{p.name.trim().split(/\s+/).at(-1)}</span>
        </div>
      ))}
    </div>
  );
}

function Eleven({ data, side }: { data: OpeningData; side: Side }) {
  const club = data[side],
    players = [...data.lineups[side]].sort((a, b) => a.slot - b.slot);
  const formation = formationOf(players);
  const kit = data.kits?.[side];
  return (
    <div className={"bo-eleven" + (formation ? "" : " bo-no-shape")}>
      <div className="bo-title">
        <MatchdayBadge club={club} size="lg" />
        <div>
          <small>
            {sideLabel[side]} · {data.probable?.[side] ? "Muhtemel 11" : "İlk 11"}
          </small>
          <strong>{club.name}</strong>
        </div>
        {formation && <b>{formation}</b>}
      </div>
      <ol className="bo-list" aria-label={club.name + " oyuncuları"}>
        {players.map((p, i) => (
          <li key={p.slot} style={{ animationDelay: i * 65 + "ms" }}>
            <b>{p.shirtNumber ?? "–"}</b>
            <span>{p.name}</span>
            <small>{POSITION_LABELS[p.position as Position] ?? p.position}</small>
          </li>
        ))}
      </ol>
      {formation && (
        <FormationField
          players={players}
          formation={formation}
          kit={kit ? withUploadedImages(kit, club) : null}
        />
      )}
    </div>
  );
}

const shortStages = ["teams", "home", "away", "entrance"] as const;
const shortTimes = [3000, 5000, 5000, EXIT_SECONDS * 1000] as const;
export function MatchOpening({
  data,
  onFinish,
  inline = false,
  extended = inline,
}: {
  data: OpeningData;
  onFinish: () => void;
  inline?: boolean;
  extended?: boolean;
}) {
  const stages = extended ? fullStages : shortStages;
  const timing = extended ? INTRO_MS : shortTimes;
  const [step, setStep] = useState(0);
  const [paused, setPaused] = useState(false);
  const current = stages[step]!;
  const warming = current === "warm";
  const field = warming || current === "entrance";
  const { canvas, ready } = useEntrance(data, field, paused, warming);
  const count = ready ? stages.length : stages.length - 1;
  const end = step >= count - 1;
  useMatchSoundscape(!paused);
  const [seek, setSeek] = useState<{ index: number } | null>(null);
  const position = useRef(0);
  useEffect(() => {
    if (seek !== null) position.current = timing.slice(0, seek.index).reduce((a, b) => a + b, 0);
  }, [seek, timing]);
  useEffect(() => {
    if (paused) return;
    const start = performance.now();
    const stop = soundEngine().startOpening(
      position.current / 1000,
      timing.slice(0, -1).reduce((a, b) => a + b, 0) / 1000,
      timing.reduce((a, b) => a + b, 0) / 1000,
    );
    return () => {
      position.current += performance.now() - start;
      stop();
    };
  }, [paused, seek, timing]);
  const complete = useRef(onFinish);
  const remaining = useRef<number>(timing[0]);
  useEffect(() => {
    remaining.current = timing[step]!;
  }, [step, timing]);
  const finished = useRef(false);
  useEffect(() => {
    complete.current = onFinish;
  }, [onFinish]);
  function finish() {
    if (finished.current) return;
    finished.current = true;
    complete.current();
  }
  function jump(index: number) {
    if (index >= count) {
      finish();
      return;
    }

    setSeek({ index });
    setStep(index);
  }
  useEffect(() => {
    if (step >= count) {
      finish();
      return;
    }
    if (paused) return;
    const start = performance.now();
    const id = window.setTimeout(() => {
      if (end) finish();
      else setStep(step + 1);
    }, remaining.current);
    return () => {
      window.clearTimeout(id);
      if (remaining.current > 0)
        remaining.current = Math.max(0, remaining.current - (performance.now() - start));
    };
  }, [step, paused, count, end]);
  const theme = {
    "--bo-home": data.home.primaryColor,
    "--bo-away": data.away.primaryColor,
    "--bo-tone": current === "away" ? data.away.primaryColor : data.home.primaryColor,
  } as CSSProperties;
  return (
    <section
      className={"bo-screen" + (inline ? " bo-inline" : "")}
      aria-label="Takım tanıtımı"
      style={theme}
      onKeyDown={(e) => {
        if (e.key === "Escape") finish();
      }}
    >
      <div className="bo-shell">
        <header className="bo-header">
          <span className="bo-brand">
            KAGZ <b>TV</b>
          </span>
          <span className="bo-caption">
            {warming
              ? "Sahada ısınma"
              : current === "entrance"
                ? "Sahaya çıkış"
                : current === "arrival"
                  ? "Stadyuma geliş"
                  : current === "homeRoom" || current === "awayRoom"
                    ? "Soyunma odası"
                    : "Maç önü"}
          </span>
          <div className="bo-steps" aria-hidden>
            {stages.slice(0, count).map((name, i) => (
              <i key={name} className={i <= step ? "bo-on" : ""} />
            ))}
          </div>
        </header>
        <div className="bo-body" data-scene={current}>
          <canvas
            className="bo-entrance"
            aria-label={warming ? "Takımlar ısınıyor" : "Takımlar sahaya çıkıyor"}
            style={{ visibility: field && ready ? "visible" : "hidden" }}
            ref={canvas}
            aria-hidden={!field || !ready}
          />
          {warming ? (
            ready ? null : (
              <Teams data={data} />
            )
          ) : current === "homeRoom" || current === "awayRoom" ? (
            <LockerTalk
              key={current}
              layout={pitchPlaces}
              side={current === "homeRoom" ? "home" : "away"}
              data={data}
              paused={paused}
            />
          ) : current === "arrival" ? (
            <ArrivalScreen data={data} paused={paused} skip={() => jump(step + 1)} />
          ) : current === "teams" ? (
            <Teams data={data} />
          ) : current !== "entrance" ? (
            <Eleven key={current} data={data} side={current} />
          ) : null}
        </div>
        <footer className="bo-footer">
          <button
            type="button"
            aria-label="Önceki ekran"
            disabled={!step}
            onClick={() => jump(step - 1)}
          >
            <ChevronLeft />
          </button>
          <button
            type="button"
            aria-label={paused ? "Tanıtıma devam et" : "Tanıtımı beklet"}
            onClick={() => setPaused((v) => !v)}
          >
            {paused ? <Play /> : <Pause />}
          </button>
          <button
            type="button"
            aria-label={end ? "Tanıtımı bitir" : "Sonraki ekran"}
            onClick={() => jump(step + 1)}
          >
            <ChevronRight />
          </button>
          <span aria-live="polite" className="bo-index">
            {step + 1} / {count}
          </span>
          <button className="bo-skip" type="button" onClick={finish}>
            Atla <SkipForward />
          </button>
        </footer>
      </div>
    </section>
  );
}
