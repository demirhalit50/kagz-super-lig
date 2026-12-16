import {
  formatMatchMinute,
  matchClock,
  matchPeriods,
  type MatchDetail,
  type MatchReplay,
  type Side,
} from "@kagz/shared";
import { ArrowDown, ArrowUp, Box, PlayCircle, Star, Swords } from "lucide-react";
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { brawl3dLink } from "@/features/goal3d/brawl";
import { highlightMoments, highlights3dLink } from "@/features/goal3d/highlights";
import { cn } from "@/lib/utils";
import { PlayerHeatmap } from "./PlayerHeatmap";
import { RatingBadge } from "./RatingBadge";
import { ShotMap } from "./ShotMap";
import { StatBar } from "./StatBar";
import {
  lineupNames,
  reportBrawl,
  reportGoals,
  reportShots,
  reportSubstitutions,
  xgSeries,
  type ReportBrawl,
  type ReportSubstitution,
  type XgPoint,
} from "./report";

interface Props {
  match: MatchDetail;
  homeName: string;
  awayName: string;
  /** Konum verisi (ısı haritası için); yoksa ısı haritası yerine bilgi yazar. */
  replay?: MatchReplay;
  replayLoading?: boolean;
  /**
   * Canlı maç az önce bittiyse puanlar ve maçın oyuncusu skorun hemen altında gösterilir
   * (GAME_DESIGN › Maç sonu raporu).
   */
  ratingsFirst?: boolean;
}

/**
 * Maç sonu raporu (GAME_DESIGN > Maç sonu raporu): skor ve goller, istatistikler, xG zaman
 * çizelgesi, şut haritası, oyuncu ısı haritası, oyuncu puanları ve maçın oyuncusu. Maçın hikâyesi
 * metni Faz 6'da (yapay zekâ).
 */
export function MatchReport({
  match,
  homeName,
  awayName,
  replay,
  replayLoading,
  ratingsFirst = false,
}: Props) {
  const goals = useMemo(() => reportGoals(match), [match]);
  const shots = useMemo(() => reportShots(match), [match]);
  const subs = useMemo(() => reportSubstitutions(match), [match]);
  const brawl = useMemo(() => reportBrawl(match), [match]);
  const xg = useMemo(() => xgSeries(match.events), [match.events]);
  const moments = useMemo(() => highlightMoments(match.events).length, [match.events]);
  const score = match.fixture.score;
  const stats = match.stats;

  return (
    <section aria-labelledby="match-report-title" className="flex flex-col gap-3">
      <h2 id="match-report-title" className="sr-only">
        Maç raporu
      </h2>

      <div className="rounded-lg border border-border bg-surface p-3">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-center">
          <span className="line-clamp-2 text-sm leading-tight font-semibold text-home">
            {homeName}
          </span>
          <span
            className="font-display text-3xl font-bold tabular-nums"
            aria-label={`Skor ${score?.home ?? 0} – ${score?.away ?? 0}`}
          >
            {score?.home ?? 0} – {score?.away ?? 0}
          </span>
          <span className="line-clamp-2 text-sm leading-tight font-semibold text-away">
            {awayName}
          </span>
        </div>
        {goals.length > 0 && (
          <ul aria-label="Goller" className="mt-3 grid grid-cols-2 gap-x-3 text-xs">
            {(["home", "away"] as const).map((side) => (
              <li key={side} className={cn("flex flex-col gap-1", side === "away" && "text-right")}>
                {goals
                  .filter((g) => g.side === side)
                  .map((g, i) => (
                    <span key={i} className="truncate">
                      <span className="tabular-nums text-muted">{formatMatchMinute(g)}</span>{" "}
                      {g.name}
                      {g.ownGoal && <span className="text-muted"> (k.k.)</span>}
                    </span>
                  ))}
              </li>
            ))}
          </ul>
        )}
        {moments > 0 && (
          <Link
            to={highlights3dLink(match.fixture.id)}
            className="mt-2 flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-border text-sm font-semibold text-home hover:bg-surface-2"
          >
            <Box className="size-4" aria-hidden /> Özeti 3D izle
            <span className="font-normal text-muted">({moments} an)</span>
          </Link>
        )}
      </div>

      {ratingsFirst && <Ratings match={match} homeName={homeName} awayName={awayName} />}

      {brawl && (
        <BrawlCard
          brawl={brawl}
          fixtureId={match.fixture.id}
          homeName={homeName}
          awayName={awayName}
        />
      )}

      {subs.length > 0 && <Substitutions subs={subs} homeName={homeName} awayName={awayName} />}

      {stats && (
        <div className="grid gap-3 rounded-lg border border-border bg-surface p-3 text-xs">
          <StatBar
            label="Topa sahip olma"
            home={stats.possession.home}
            away={stats.possession.away}
            suffix="%"
          />
          <StatBar label="Şut" home={stats.shots.home} away={stats.shots.away} />
          <StatBar
            label="İsabetli şut"
            home={stats.shotsOnTarget.home}
            away={stats.shotsOnTarget.away}
          />
          <StatBar label="xG" home={round2(stats.xg.home)} away={round2(stats.xg.away)} />
          <StatBar label="Korner" home={stats.corners.home} away={stats.corners.away} />
          <StatBar label="Faul" home={stats.fouls.home} away={stats.fouls.away} />
          {/* Eski maçlarda ofsayt sayısı yok. */}
          {stats.offsides && (
            <StatBar label="Ofsayt" home={stats.offsides.home} away={stats.offsides.away} />
          )}
        </div>
      )}

      <div className="rounded-lg border border-border bg-surface p-3">
        <XgChart points={xg} goals={goals} events={match.events} />
      </div>

      {shots.length > 0 && (
        <div className="rounded-lg border border-border bg-surface p-3">
          <ShotMap shots={shots} homeName={homeName} awayName={awayName} />
        </div>
      )}

      {match.lineups && (
        <div className="rounded-lg border border-border bg-surface p-3">
          <PlayerHeatmap
            match={match}
            replay={replay}
            replayLoading={replayLoading}
            homeName={homeName}
            awayName={awayName}
          />
        </div>
      )}

      {!ratingsFirst && <Ratings match={match} homeName={homeName} awayName={awayName} />}
    </section>
  );
}

/** Birikimli xG basamak grafiği; goller çizgi üzerinde nokta. */
function XgChart({
  points,
  goals,
  events,
}: {
  points: XgPoint[];
  goals: { t: number; side: Side }[];
  events: MatchDetail["events"];
}) {
  const W = 300;
  const H = 120;
  const pad = 6;
  // Yatay eksen geçen süredir (eklenen süre dahil): eklenen süredeki şutlar üst üste binmez.
  const end = points.at(-1)?.t ?? 90 * 60;
  const periods = matchPeriods(events);
  const half = periods.firstHalfEnd ?? 45 * 60;
  const endLabel = formatMatchMinute(matchClock(end, periods));
  const top = Math.max(1, ...points.map((p) => Math.max(p.home, p.away)));
  const x = (m: number) => pad + ((W - 2 * pad) * m) / end;
  const y = (v: number) => H - pad - ((H - 2 * pad) * v) / top;
  const path = (side: Side) =>
    points
      .map((p, i) => (i === 0 ? `M${x(p.t)},${y(p[side])}` : `H${x(p.t)}V${y(p[side])}`))
      .join("");
  const at = (side: Side, t: number) => [...points].reverse().find((p) => p.t <= t)?.[side] ?? 0;
  const last = points.at(-1);

  return (
    <figure className="m-0">
      <figcaption className="mb-1 flex justify-between text-xs text-muted">
        <span>xG zaman çizelgesi</span>
        <span>birikimli</span>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block h-32 w-full"
        role="img"
        aria-label={`Birikimli xG: ev sahibi ${last?.home.toFixed(2)}, deplasman ${last?.away.toFixed(2)}`}
      >
        <line
          x1={x(half)}
          y1={pad}
          x2={x(half)}
          y2={H - pad}
          stroke="var(--color-border)"
          strokeDasharray="3 3"
        />
        <line x1={pad} y1={H - pad} x2={W - pad} y2={H - pad} stroke="var(--color-border)" />
        <path d={path("home")} fill="none" stroke="var(--color-home)" strokeWidth={2} />
        <path d={path("away")} fill="none" stroke="var(--color-away)" strokeWidth={2} />
        {goals.map((g, i) => (
          <circle
            key={i}
            cx={x(g.t)}
            cy={y(at(g.side, g.t))}
            r={4}
            fill={g.side === "home" ? "var(--color-home)" : "var(--color-away)"}
            stroke="var(--color-surface)"
            strokeWidth={1.5}
          />
        ))}
      </svg>
      <div className="mt-0.5 flex justify-between text-[10px] text-muted tabular-nums">
        <span>0'</span>
        <span>45'</span>
        <span>{endLabel}</span>
      </div>
    </figure>
  );
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Maçta kavga çıktıysa (GAME_DESIGN › Derbiler › Kavga): kim kiminle, kartlar, 2D ve 3D izle. */
function BrawlCard({
  brawl,
  fixtureId,
  homeName,
  awayName,
}: {
  brawl: ReportBrawl;
  fixtureId: string;
  homeName: string;
  awayName: string;
}) {
  const team = (side: Side) => (side === "home" ? homeName : awayName);
  const rival = brawl.side === "home" ? "away" : "home";
  const link =
    "inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-sm text-home hover:bg-surface-2";
  return (
    <div className="rounded-lg border border-danger/40 bg-surface p-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Swords className="size-4 text-danger" aria-hidden />
        Kavga{" "}
        <span className="font-normal tabular-nums text-muted">{formatMatchMinute(brawl)}</span>
      </h3>
      <p className="mt-1 text-xs text-muted">
        <span className={brawl.side === "home" ? "text-home" : "text-away"}>{brawl.name}</span> (
        {team(brawl.side)}) ile{" "}
        <span className={rival === "home" ? "text-home" : "text-away"}>{brawl.targetName}</span> (
        {team(rival)}) birbirine girdi; iki takımın oyuncuları itişti.
      </p>
      {brawl.cards.length > 0 && (
        <ul aria-label="Kavganın kartları" className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
          {brawl.cards.map((c, i) => (
            <li key={i} className="flex items-center gap-1.5">
              <span
                className={cn(
                  "h-3.5 w-2.5 shrink-0 rounded-[2px]",
                  c.red ? "bg-danger" : "bg-warning",
                )}
                aria-label={c.red ? "Kırmızı kart" : "Sarı kart"}
                role="img"
              />
              <span className={c.side === "home" ? "text-home" : "text-away"}>{c.name}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-1 flex flex-wrap gap-1">
        <Link
          to={`/matches/${fixtureId}?t=${Math.max(0, Math.floor(brawl.t) - 5)}`}
          className={link}
        >
          <PlayCircle className="size-4" aria-hidden /> Kavgayı izle
        </Link>
        <Link to={brawl3dLink(fixtureId, brawl.t)} className={link}>
          <Box className="size-4" aria-hidden /> Kavgayı 3D izle
        </Link>
      </div>
    </div>
  );
}

function Substitutions({
  subs,
  homeName,
  awayName,
}: {
  subs: ReportSubstitution[];
  homeName: string;
  awayName: string;
}) {
  return (
    <div className="rounded-lg border border-border bg-surface p-3">
      <h3 className="mb-2 text-sm font-semibold">Oyuncu değişiklikleri</h3>
      <div className="grid gap-3 text-xs sm:grid-cols-2">
        {(["home", "away"] as const).map((side) => {
          const list = subs.filter((x) => x.side === side);
          const name = side === "home" ? homeName : awayName;
          return (
            <ul
              key={side}
              aria-label={`${name} oyuncu değişiklikleri`}
              className="flex flex-col gap-1.5"
            >
              <li className={cn("font-semibold", side === "home" ? "text-home" : "text-away")}>
                {name}
              </li>
              {list.length === 0 && <li className="text-muted">Değişiklik yok</li>}
              {list.map((x, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="w-10 shrink-0 tabular-nums text-muted">
                    {formatMatchMinute(x)}
                  </span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-1">
                      <ArrowUp className="size-3 shrink-0 text-success" aria-label="Giren" />
                      <span className="truncate">{x.inName}</span>
                    </span>
                    <span className="flex items-center gap-1 text-muted">
                      <ArrowDown className="size-3 shrink-0 text-danger" aria-label="Çıkan" />
                      <span className="truncate">{x.outName}</span>
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          );
        })}
      </div>
    </div>
  );
}

function Ratings({ match, homeName, awayName }: Props) {
  const ratings = match.ratings;
  const names = useMemo(() => lineupNames(match.lineups), [match.lineups]);
  if (!ratings || !match.lineups) {
    return (
      <p className="rounded-lg border border-border bg-surface p-3 text-sm text-muted">
        Oyuncu puanları bu maç için henüz yok.
      </p>
    );
  }
  const motm = match.playerOfTheMatchId ?? null;
  const motmName = motm ? names.get(motm) : undefined;
  const motmRating = motm
    ? [...ratings.home, ...ratings.away].find((r) => r.playerId === motm)?.rating
    : undefined;

  return (
    <div className="flex flex-col gap-3">
      {motmName && (
        <div className="flex items-center gap-3 rounded-lg border border-home/40 bg-home/10 p-3">
          <Star className="size-5 shrink-0 fill-current text-home" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted">Maçın oyuncusu</p>
            <p className="truncate font-semibold">{motmName}</p>
          </div>
          {motmRating !== undefined && (
            <span className="font-display text-xl font-bold tabular-nums">
              {motmRating.toFixed(1)}
            </span>
          )}
        </div>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        {(["home", "away"] as const).map((side) => {
          const bySlot = new Map(ratings[side].map((r) => [r.playerId, r.rating]));
          const enteredAt = new Map(
            match.events
              .filter((e) => e.type === "substitution" && e.side === side && e.playerId)
              .map((e) => [e.playerId!, e.minute]),
          );
          const players = [
            ...match.lineups![side],
            ...(match.lineups!.bench?.[side] ?? []).filter((p) => enteredAt.has(p.playerId)),
          ];
          return (
            <div key={side} className="rounded-lg border border-border bg-surface">
              <h3
                className={cn(
                  "border-b border-border px-3 py-2 text-sm font-semibold",
                  side === "home" ? "text-home" : "text-away",
                )}
              >
                {side === "home" ? homeName : awayName}
              </h3>
              <ul aria-label={`${side === "home" ? homeName : awayName} oyuncu puanları`}>
                {players.map((p) => {
                  const rating = bySlot.get(p.playerId);
                  return (
                    <li
                      key={p.playerId}
                      className="flex min-h-11 items-center gap-2 border-b border-border/50 px-3 text-sm last:border-0"
                    >
                      <span className="w-8 shrink-0 text-xs text-muted">{p.position}</span>
                      <span className="min-w-0 flex-1 truncate">
                        {p.name}
                        {enteredAt.has(p.playerId) && (
                          <span className="ml-1 text-xs text-muted">
                            (↑{enteredAt.get(p.playerId)}')
                          </span>
                        )}
                        {p.playerId === motm && (
                          <Star
                            className="ml-1 inline size-3.5 fill-current text-home"
                            aria-label="Maçın oyuncusu"
                          />
                        )}
                      </span>
                      {rating !== undefined && <RatingBadge rating={rating} />}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}
