import {
  formatMatchMinute,
  POSITIONS,
  type Club,
  type MatchDetail,
  type Position,
  type Side,
} from "@kagz/shared";
import { Star } from "lucide-react";
import { useContext, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { MatchdayBadge } from "@/components/ClubBadge";
import { fromDesign, kitCrestOf } from "@/features/goal3d/kit";
import type { Kit } from "@/features/goal3d/players";
import { portraitKit, usePortrait } from "@/features/squad/SquadPortrait";
import { cn } from "@/lib/utils";
import { placeGoalLabels } from "./goal-lanes";
import { WornKitsContext } from "./Pitch";
import { lineupNames, type ReportGoal } from "./report";
import { ratingPitchSpots } from "./rating-pitch";

/**
 * Maç hikayesi (maç raporunun üst kısmı ve "Oyuncular" sekmesi; Burak onayladı, 2026-12-20):
 * büyük skor ve gollerin dakika çizgisi, 3D portreli maçın oyuncusu, puanların sahada gösterimi.
 */

/** Puanın rengi: 8+ koyu yeşil, 7+ açık yeşil, 6.5+ sarı, 6+ turuncu, altı kırmızı. */
export function ratingFill(rating: number): string {
  if (rating >= 8) return "bg-rating-5";
  if (rating >= 7) return "bg-rating-4";
  if (rating >= 6.5) return "bg-rating-3";
  if (rating >= 6) return "bg-rating-2";
  return "bg-rating-1";
}

const asPosition = (p: string): Position =>
  (POSITIONS as readonly string[]).includes(p) ? (p as Position) : "CM";

/** Maçta giyilen forma (deplasman ikinci formasıyla oynamış olabilir) ve göğüste kulübün arması. */
function useSideKit(side: Side, club: Club | undefined): Kit {
  const worn = useContext(WornKitsContext);
  if (!worn) return portraitKit(club);
  const kit = fromDesign(worn[side]);
  return club ? { ...kit, crest: kitCrestOf(club) } : kit;
}

/** Yuvarlak 3D portre; WebGL yoksa forma numarası ya da baş harfler. */
export function LineupFace({
  playerId,
  position,
  name,
  kit,
  className,
}: {
  playerId: string;
  position: string;
  name: string;
  kit: Kit;
  className?: string;
}) {
  const { ref, url } = usePortrait(playerId, asPosition(position), kit);
  const initials = name
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2);
  return (
    <span
      ref={ref}
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center overflow-hidden rounded-full bg-background text-xs font-semibold text-muted",
        className,
      )}
    >
      {url ? (
        <img alt="" src={url} className="size-full origin-top scale-125 object-cover object-top" />
      ) : (
        initials
      )}
    </span>
  );
}

export function ReportHeader({
  match,
  homeClub,
  awayClub,
  homeName,
  awayName,
  goals,
}: {
  match: MatchDetail;
  homeClub?: Club;
  awayClub?: Club;
  homeName: string;
  awayName: string;
  goals: ReportGoal[];
}) {
  const score = match.fixture.score;
  const team = (club: Club | undefined, name: string) => (
    <div className="flex min-w-0 flex-col items-center gap-1.5">
      {club && <MatchdayBadge club={club} size="card" />}
      <span className="line-clamp-2 text-sm leading-tight font-semibold">{name}</span>
    </div>
  );
  const label =
    match.fixture.competition === "cup"
      ? "Kupa"
      : match.fixture.competition === "playoff"
        ? "Play-off"
        : `${match.fixture.round}. hafta`;
  return (
    <div
      className="final-board relative overflow-hidden rounded-xl border border-border px-3 pt-4 pb-2"
      style={
        {
          background: `radial-gradient(90% 170% at 0% 0%, color-mix(in srgb, ${homeClub?.primaryColor ?? "var(--color-home)"} 48%, transparent), transparent 60%), radial-gradient(90% 170% at 100% 0%, color-mix(in srgb, ${awayClub?.primaryColor ?? "var(--color-away)"} 45%, transparent), transparent 60%), var(--color-surface)`,
        } as CSSProperties
      }
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-center">
        {team(homeClub, homeName)}
        <div className="flex flex-col items-center gap-1.5">
          <span
            className="font-display text-5xl leading-none font-bold tabular-nums"
            aria-label={`Skor ${score?.home ?? 0} – ${score?.away ?? 0}`}
          >
            {score?.home ?? 0}–{score?.away ?? 0}
          </span>
          <span className="rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-muted">
            {match.fixture.forfeit ? "Hükmen" : "Maç sonu"} · {label}
          </span>
        </div>
        {team(awayClub, awayName)}
      </div>
      <GoalTimeline goals={goals} />
    </div>
  );
}

/** Etiket sırasının yüksekliği (px). */
const LANE = 17;

/**
 * Gollerin dakika çizgisi: ev sahibi golleri çizginin üstünde, deplasman golleri altında.
 * Uzatma dakikaları 90'ın sağına sıkışır. Yakın dakikalardaki adlar üst üste binmesin diye ayrı
 * sıralara dağılır, ince çizgi adı kendi dakikasına bağlar (`goal-lanes.ts`).
 */
function GoalTimeline({ goals }: { goals: ReportGoal[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => el.clientWidth && setWidth(el.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const last = Math.max(90, ...goals.map((g) => g.minute + (g.added ?? 0)));
  const rows = (["home", "away"] as const).map((side) => {
    const mine = goals
      .filter((g) => g.side === side)
      .map((g) => ({
        at: Math.min(1, (g.minute + (g.added ?? 0)) / last),
        text: `${g.name.split(" ").pop()}${g.ownGoal ? " (k.k.)" : ""} ${formatMatchMinute(g)}`,
      }));
    const placed = placeGoalLabels(mine, width);
    return {
      side,
      goals: mine.map((g, i) => ({ ...g, ...placed[i]! })),
      lanes: Math.max(1, ...placed.map((p) => p.lane + 1)),
    };
  });
  const line = rows[0]!.lanes * LANE + 12;
  const bottom = line + 12 + rows[1]!.lanes * LANE;
  return (
    <div
      ref={box}
      className="relative mx-1 mt-4"
      style={{ height: bottom + 18 }}
      role="list"
      aria-label="Goller"
    >
      <span
        aria-hidden
        className="absolute inset-x-0 h-0.5 rounded bg-white/20"
        style={{ top: line - 1 }}
      />
      <span
        aria-hidden
        className="absolute left-1/2 h-5 w-px bg-white/30"
        style={{ top: line - 10 }}
      />
      {rows.flatMap(({ side, goals: mine, lanes }) =>
        mine.map((g, i) => {
          const home = side === "home";
          const top = home ? line - 12 - (g.lane + 1) * LANE : line + 12 + g.lane * LANE;
          return (
            <span key={side + i} role="listitem">
              {g.lane > 0 && (
                <i
                  aria-hidden
                  className="absolute w-px bg-white/25"
                  style={{
                    left: g.at * width,
                    top: home ? top + LANE : line,
                    height: home ? line - top - LANE : top - line,
                  }}
                />
              )}
              <i
                aria-hidden
                className={cn(
                  "absolute size-3 -translate-1/2 rounded-full border-2 border-surface",
                  home ? "bg-home" : "bg-away",
                )}
                style={{ left: g.at * width, top: line }}
              />
              <span
                className={cn(
                  "absolute z-10 -translate-x-1/2 px-0.5 text-[11px] leading-[17px] font-semibold whitespace-nowrap",
                  // Üst sıraya giden çizgi adın içinden geçmesin.
                  g.lane < lanes - 1 && "rounded bg-surface",
                )}
                style={{ left: g.x, top }}
              >
                {g.text}
              </span>
            </span>
          );
        }),
      )}
      <span className="absolute bottom-0 left-0 text-[11px] text-muted">0'</span>
      <span className="absolute bottom-0 left-1/2 -translate-x-1/2 text-[11px] text-muted">İY</span>
      <span className="absolute right-0 bottom-0 text-[11px] text-muted">90'</span>
    </div>
  );
}

/** Maçın oyuncusu: büyük 3D portre, puan ve attığı gol sayısı. */
export function PlayerOfTheMatch({
  match,
  homeClub,
  awayClub,
  goals,
}: {
  match: MatchDetail;
  homeClub?: Club;
  awayClub?: Club;
  goals: ReportGoal[];
}) {
  const motm = match.playerOfTheMatchId ?? null;
  const side: Side | null = motm
    ? match.lineups?.home.some((p) => p.playerId === motm) ||
      match.lineups?.bench?.home.some((p) => p.playerId === motm)
      ? "home"
      : "away"
    : null;
  const kit = useSideKit(side ?? "home", side === "away" ? awayClub : homeClub);
  if (!motm || !side || !match.lineups || !match.ratings) return null;
  const entry =
    match.lineups[side].find((p) => p.playerId === motm) ??
    match.lineups.bench?.[side].find((p) => p.playerId === motm);
  const rating = match.ratings[side].find((r) => r.playerId === motm)?.rating;
  if (!entry) return null;
  const scored = goals.filter((g) => g.playerId === motm && !g.ownGoal).length;
  return (
    <div
      aria-label="Maçın oyuncusu"
      role="group"
      className="relative flex min-h-36 overflow-hidden rounded-xl border border-home/40 bg-linear-to-r from-home/25 to-surface"
    >
      <div className="relative z-10 flex flex-col justify-center gap-1 p-4">
        <span className="flex items-center gap-1 text-[11px] font-semibold text-muted uppercase">
          <Star className="size-3.5 fill-current text-home" aria-hidden /> Maçın oyuncusu
        </span>
        <span className="font-display text-xl font-bold">{entry.name}</span>
        <span className="flex items-baseline gap-2">
          {rating !== undefined && (
            <b className="font-display text-4xl text-success tabular-nums">{rating.toFixed(1)}</b>
          )}
          <span className="text-sm text-muted">
            {entry.position}
            {scored > 0 && ` · ${scored} gol`}
          </span>
        </span>
      </div>
      <LineupFace
        playerId={entry.playerId}
        position={entry.position}
        name={entry.name}
        kit={kit}
        className="absolute -right-2 bottom-0 size-40 rounded-none bg-transparent text-4xl"
      />
    </div>
  );
}

/** Oyuncular sekmesi: iki takımın ilk 11'i sahada, yüzleri ve puanlarıyla. */
export function RatingPitch({
  match,
  homeClub,
  awayClub,
  homeName,
  awayName,
}: {
  match: MatchDetail;
  homeClub?: Club;
  awayClub?: Club;
  homeName: string;
  awayName: string;
}) {
  const homeKit = useSideKit("home", homeClub);
  const awayKit = useSideKit("away", awayClub);
  const names = useMemo(() => lineupNames(match.lineups), [match.lineups]);
  const { lineups, ratings } = match;
  if (!lineups || !ratings) {
    return (
      <p className="rounded-lg border border-border bg-surface p-3 text-sm text-muted">
        Oyuncu puanları bu maç için henüz yok.
      </p>
    );
  }
  const motm = match.playerOfTheMatchId ?? null;
  const average = (side: Side) => {
    const list = ratings[side].filter((r) => lineups[side].some((p) => p.playerId === r.playerId));
    return list.length ? list.reduce((s, r) => s + r.rating, 0) / list.length : null;
  };
  const sides = [
    { side: "away" as const, name: awayName, kit: awayKit, color: "bg-away" },
    { side: "home" as const, name: homeName, kit: homeKit, color: "bg-home" },
  ];
  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-between gap-3 text-xs">
        {sides.map(({ side, name, color }) => {
          const avg = average(side);
          return (
            <span key={side} className="flex min-w-0 items-center gap-1.5">
              <i aria-hidden className={cn("size-2 shrink-0 rounded-full", color)} />
              <span className="truncate">{name}</span>
              {avg !== null && (
                <span className="shrink-0 text-muted">
                  ort. <b className="text-foreground tabular-nums">{avg.toFixed(1)}</b>
                </span>
              )}
            </span>
          );
        })}
      </div>
      <div
        className="relative aspect-[3/4.9] w-full overflow-hidden rounded-xl border border-pitch bg-[repeating-linear-gradient(0deg,var(--color-pitch)_0_9%,var(--color-pitch-dark)_9%_18%)] sm:mx-auto sm:max-w-md"
        role="list"
        aria-label="Oyuncu puanları sahada"
      >
        <span aria-hidden className="absolute inset-x-0 top-1/2 h-0.5 bg-white/25" />
        <span
          aria-hidden
          className="absolute top-1/2 left-1/2 size-20 -translate-1/2 rounded-full border-2 border-white/25"
        />
        <span
          aria-hidden
          className="absolute inset-x-1/4 top-0 h-[11%] border-2 border-t-0 border-white/25"
        />
        <span
          aria-hidden
          className="absolute inset-x-1/4 bottom-0 h-[11%] border-2 border-b-0 border-white/25"
        />
        {sides.map(({ side, kit }) => {
          const spots = ratingPitchSpots(lineups[side], side);
          return lineups[side].map((p) => {
            const spot = spots.get(p.slot);
            if (!spot) return null;
            const rating = ratings[side].find((r) => r.playerId === p.playerId)?.rating;
            const surname = (names.get(p.playerId) ?? p.name).split(" ").pop();
            return (
              <span
                key={p.playerId}
                role="listitem"
                aria-label={`${p.name}${rating !== undefined ? `, ${rating.toFixed(1)}` : ""}${p.playerId === motm ? ", maçın oyuncusu" : ""}`}
                className="absolute flex w-[22%] -translate-1/2 flex-col items-center"
                style={{ left: `${spot.x}%`, top: `${spot.y}%` }}
              >
                <span className="relative">
                  <LineupFace
                    playerId={p.playerId}
                    position={p.position}
                    name={p.name}
                    kit={kit}
                    className={cn(
                      "size-10 border-2 sm:size-12",
                      side === "home" ? "border-home" : "border-away",
                    )}
                  />
                  {rating !== undefined && (
                    <b
                      className={cn(
                        "absolute -top-1.5 -right-5 rounded-md px-1 font-display text-xs text-background tabular-nums",
                        ratingFill(rating),
                      )}
                    >
                      {rating.toFixed(1)}
                    </b>
                  )}
                  {p.playerId === motm && (
                    <Star
                      aria-hidden
                      className="absolute -top-1.5 -left-3 size-4 fill-warning text-warning"
                    />
                  )}
                </span>
                <span className="mt-0.5 max-w-full truncate rounded bg-black/45 px-1 text-[11px] font-semibold">
                  {surname}
                </span>
              </span>
            );
          });
        })}
      </div>
    </div>
  );
}
