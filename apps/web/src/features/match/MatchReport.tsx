import { AttackBoard } from "./AttackBoard";
import {
  formatMatchMinute,
  matchClock,
  matchPeriods,
  type Club,
  type MatchCommentary,
  type MatchDetail,
  type MatchReplay,
  type NewsItem,
  type Side,
} from "@kagz/shared";
import {
  ArrowDown,
  ArrowUp,
  Box,
  CircleSlash,
  Crosshair,
  Gauge,
  Goal,
  HeartPulse,
  PlayCircle,
  Sparkles,
  Star,
  Swords,
} from "lucide-react";
import { useShotContacts } from "./use-shot-contacts";
import { useState, useMemo, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { SegmentedTabs } from "@/components/ui/tabs";
import { brawl3dLink } from "@/features/goal3d/brawl";
import { highlightMoments, highlights3dLink } from "@/features/goal3d/highlights";
import { cn } from "@/lib/utils";
import { MatchResultCard } from "./MatchResultCard";
import { PlayerOfTheMatch, RatingPitch, ReportHeader } from "./MatchStory";
import { PlayerHeatmap } from "./PlayerHeatmap";
import { RatingBadge } from "./RatingBadge";
import { ShootoutCard } from "./Shootout";
import { ShotMap } from "./ShotMap";
import { StatBar } from "./StatBar";
import {
  keyMoments,
  reportBrawl,
  reportGoals,
  reportShots,
  shotDistance,
  reportSubstitutions,
  xgSeries,
  type KeyMoment,
  type ReportBrawl,
  type ReportSubstitution,
  type XgPoint,
} from "./report";

interface Props {
  match: MatchDetail;
  homeClub?: Club;
  awayClub?: Club;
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
  /** Spikerin olay satırları: "Önemli anlar"da ilgili anın altında yazar. */
  commentary?: MatchCommentary;
  /** Spikerin bu maç için yazdığı maç raporu ("Maçın yorumu"); yoksa bölüm görünmez. */
  story?: NewsItem | null;
  /** "Tüm maçı izle" bağlantısı; verilmezse düğme görünmez. */
  fullMatchHref?: string;
  /** "Analiz" sekmesinde ısı haritasının altında gösterilecek bölümler (analist, adillik …). */
  analysis?: ReactNode;
  /** "Özet" sekmesinde istatistiğin altındaki bölüm (kendi maçında plan kartı). */
  plan?: ReactNode;
}

/**
 * Maç sonu raporu (GAME_DESIGN > Maç sonu raporu), "maç hikayesi" düzeninde (Burak onayladı,
 * 2026-12-20): büyük skor ve gollerin dakika çizgisi, 3D portreli maçın oyuncusu, izleme düğmeleri,
 * sonra dört sekme. Özet: kısa istatistik, önemli anlar, spikerin yorumu. Oyuncular: puanlar sahada,
 * değişiklikler, tam liste. İstatistik: tüm sayılar, xG çizgisi, şut haritası. Analiz: ısı haritası
 * ve sayfanın verdiği bölümler. Seçili sekme adreste (`?bolum=`) durur.
 * Oynanmış maçın sayfası bununla açılır (kullanıcı isteği, 2026-12-17).
 */
export function MatchReport({
  homeClub,
  awayClub,
  match,
  homeName,
  awayName,
  replay,
  replayLoading,
  ratingsFirst = false,
  commentary,
  story,
  fullMatchHref,
  analysis,
  plan,
}: Props) {
  const goals = useMemo(() => reportGoals(match), [match]);

  const subs = useMemo(() => reportSubstitutions(match), [match]);
  const brawl = useMemo(() => reportBrawl(match), [match]);
  const xg = useMemo(() => xgSeries(match.events), [match.events]);
  const moments = useMemo(() => highlightMoments(match.events, "extended").length, [match.events]);
  const timeline = useMemo(() => keyMoments(match), [match]);
  const score = match.fixture.score;
  const stats = match.stats;
  const [params, setParams] = useSearchParams();
  // Canlı maç az önce bittiyse rapor "Oyuncular" sekmesiyle açılır (GAME_DESIGN › Maç sonu raporu).
  const tab =
    REPORT_TABS.find((t) => t.key === params.get("bolum"))?.key ??
    (ratingsFirst ? "oyuncular" : "ozet");
  const [inspect, setInspect] = useState(false);
  const contacts = useShotContacts(match, replay, inspect || tab === "istatistik");
  const shots = useMemo(() => reportShots(match, contacts), [match, contacts]);
  const count3d = shots.filter((s) => s.contact).length;
  const source =
    count3d === shots.length
      ? "3D vuruş konumları"
      : count3d
        ? count3d + " şut 3D vuruş konumundan, diğerleri olay kaydından"
        : "Olay kaydındaki top konumları · yaklaşık";
  const setTab = (key: ReportTab) => {
    const next = new URLSearchParams(params);
    if (key === "ozet") next.delete("bolum");
    else next.set("bolum", key);
    setParams(next, { replace: true });
  };

  return (
    <section aria-labelledby="match-report-title" className="flex flex-col gap-3">
      <h2 id="match-report-title" className="sr-only">
        Maç raporu
      </h2>

      <ReportHeader
        match={match}
        homeClub={homeClub}
        awayClub={awayClub}
        homeName={homeName}
        awayName={awayName}
        goals={goals}
      />

      <ShootoutCard match={match} homeName={homeName} awayName={awayName} />
      {shots.length > 0 && (
        <details
          onToggle={(e) => setInspect(e.currentTarget.open)}
          className="rounded-xl border border-border bg-surface p-3"
        >
          <summary className="cursor-pointer text-sm font-semibold">
            Şut analizi · Kaleye uzaklık ve fırsatlar
          </summary>
          <p className="mt-2 text-xs text-muted">{source}</p>
          <div className="mt-3 grid grid-cols-2 gap-3">
            {(["home", "away"] as const).map((side) => {
              const team = shots.filter((s) => s.side === side);
              const distance = shotDistance;
              const best = team.reduce<(typeof shots)[number] | undefined>(
                (a, b) => (!a || a.xg < b.xg ? b : a),
                undefined,
              );
              return (
                <div key={side} className="min-w-0 space-y-2 text-xs">
                  <b>{side === "home" ? homeName : awayName}</b>
                  {[
                    [0, 6],
                    [6, 11],
                    [11, 16.5],
                    [16.5, Infinity],
                  ].map(([from = 0, to = 0]) => {
                    const count = team.filter(
                      (s) => (from === 0 || distance(s) > from) && distance(s) <= to,
                    ).length;
                    return (
                      <div key={from}>
                        <div className="flex justify-between">
                          <span>
                            {to === Infinity
                              ? "16,5 m üzeri"
                              : from + "–" + to.toLocaleString("tr-TR") + " m"}
                          </span>
                          <b>{count}</b>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2">
                          <div
                            className={side === "home" ? "h-full bg-home" : "h-full bg-away"}
                            style={{ width: (100 * count) / Math.max(1, team.length) + "%" }}
                          />
                        </div>
                      </div>
                    );
                  })}
                  {best && (
                    <p className="text-muted">
                      En yüksek xG · {best.minute}′ {best.name} ·{" "}
                      {best.xg.toFixed(2).replace(".", ",")}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-xs text-muted">
            Mesafe, vuruş noktasından kale merkezine ölçülür.
          </p>
        </details>
      )}

      <PlayerOfTheMatch match={match} homeClub={homeClub} awayClub={awayClub} goals={goals} />

      {(moments > 0 || fullMatchHref) && (
        <div className={cn("grid gap-2", moments > 0 && fullMatchHref && "grid-cols-2")}>
          {moments > 0 && (
            <Link to={highlights3dLink(match.fixture.id)} className={WATCH_PRIMARY}>
              <Box className="size-5 shrink-0" aria-hidden />
              <span className="flex flex-col leading-tight">
                Maç özetini izle
                <span className="text-xs font-normal opacity-80">3D ({moments} an)</span>
              </span>
            </Link>
          )}
          {fullMatchHref && (
            <Link to={fullMatchHref} className={WATCH_BUTTON}>
              <PlayCircle className="size-5 shrink-0" aria-hidden />
              <span className="flex flex-col leading-tight">
                Tüm maçı izle
                <span className="text-xs font-normal text-muted">3D · 2D</span>
              </span>
            </Link>
          )}
        </div>
      )}
      {score && match.fixture.status === "played" && (
        <MatchResultCard
          match={match}
          home={homeClub}
          away={awayClub}
          homeName={homeName}
          awayName={awayName}
        />
      )}

      <SegmentedTabs
        label="Rapor bölümleri"
        tabs={REPORT_TABS}
        value={tab}
        onChange={setTab}
        className="sticky top-14 z-10 md:top-2"
      />

      {tab === "ozet" && (
        <>
          {stats && (
            <div className="grid gap-3 rounded-lg border border-border bg-surface p-3 text-xs">
              <StatBar
                label="Topa sahip olma"
                home={stats.possession.home}
                away={stats.possession.away}
                suffix="%"
              />
              <StatBar label="Şut" home={stats.shots.home} away={stats.shots.away} />
              <StatBar label="xG" home={round2(stats.xg.home)} away={round2(stats.xg.away)} />
              <StatBar label="Korner" home={stats.corners.home} away={stats.corners.away} />
            </div>
          )}
          {plan}
          {timeline.length > 0 && (
            <KeyMoments
              moments={timeline}
              commentary={commentary}
              homeName={homeName}
              awayName={awayName}
            />
          )}
          {story && <MatchStory story={story} />}
          {brawl && (
            <BrawlCard
              brawl={brawl}
              fixtureId={match.fixture.id}
              homeName={homeName}
              awayName={awayName}
            />
          )}
        </>
      )}

      {tab === "oyuncular" && (
        <>
          <RatingPitch
            match={match}
            homeClub={homeClub}
            awayClub={awayClub}
            homeName={homeName}
            awayName={awayName}
          />
          {subs.length > 0 && <Substitutions subs={subs} homeName={homeName} awayName={awayName} />}
          <Ratings match={match} homeName={homeName} awayName={awayName} />
        </>
      )}

      {tab === "istatistik" && (
        <>
          {stats && (
            <div className="grid gap-3 rounded-lg border border-border bg-surface p-3 text-xs">
              <h3 className="text-sm font-semibold">İstatistikler</h3>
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
              <ShotMap
                source={source}
                href={fullMatchHref}
                shots={shots}
                homeName={homeName}
                awayName={awayName}
              />
            </div>
          )}
        </>
      )}

      {tab === "analiz" && (
        <>
          <AttackBoard
            replay={replay}
            events={match.events}
            href={fullMatchHref}
            home={homeName}
            away={awayName}
          />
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
          {analysis}
        </>
      )}
    </section>
  );
}

type ReportTab = "ozet" | "oyuncular" | "istatistik" | "analiz";
const REPORT_TABS: readonly { key: ReportTab; label: string }[] = [
  { key: "ozet", label: "Özet" },
  { key: "oyuncular", label: "Oyuncular" },
  { key: "istatistik", label: "İstatistik" },
  { key: "analiz", label: "Analiz" },
];

const WATCH_PRIMARY =
  "flex min-h-14 items-center justify-center gap-2 rounded-md bg-home px-2 text-sm font-semibold text-background hover:opacity-90";
const WATCH_BUTTON =
  "flex min-h-14 items-center justify-center gap-2 rounded-md border border-border px-2 text-sm font-semibold text-home hover:bg-surface-2";

/** Anın simgesi: gol, kart, sakatlık, fırsat, kaçan penaltı, kavga. */
function MomentIcon({ kind }: { kind: KeyMoment["kind"] }) {
  const icon = "size-4 shrink-0";
  switch (kind) {
    case "goal":
      return <Goal className={cn(icon, "text-success")} aria-label="Gol" role="img" />;
    case "yellowCard":
    case "redCard":
      return (
        <span
          role="img"
          aria-label={kind === "redCard" ? "Kırmızı kart" : "Sarı kart"}
          className={cn(
            "mx-0.5 inline-block h-4 w-3 shrink-0 rounded-[2px] align-top",
            kind === "redCard" ? "bg-danger" : "bg-warning",
          )}
        />
      );
    case "injury":
      return <HeartPulse className={cn(icon, "text-danger")} aria-label="Sakatlık" role="img" />;
    case "penaltyMiss":
      return (
        <CircleSlash className={cn(icon, "text-muted")} aria-label="Kaçan penaltı" role="img" />
      );
    case "chance":
      return <Crosshair className={cn(icon, "text-muted")} aria-label="Büyük fırsat" role="img" />;
    case "brawl":
      return <Swords className={cn(icon, "text-danger")} aria-label="Kavga" role="img" />;
    case "halfTime":
      return null;
  }
}

/**
 * Önemli anlar (kullanıcı isteği, 2026-12-17): maç saatine göre goller, kaçan penaltılar, büyük
 * fırsatlar, kartlar, sakatlıklar, kavga ve devre arası. Spikerin o ana bağlı satırı varsa altında
 * yazar (maç yorumları).
 */
function KeyMoments({
  moments,
  commentary,
  homeName,
  awayName,
}: {
  moments: KeyMoment[];
  commentary?: MatchCommentary;
  homeName: string;
  awayName: string;
}) {
  const lines = useMemo(
    () =>
      commentary?.status === "ready"
        ? new Map(commentary.lines.map((l) => [l.seq, l.text]))
        : new Map<number, string>(),
    [commentary],
  );
  const author = commentary?.author ?? "Spiker";
  return (
    <div className="rounded-lg border border-border bg-surface p-3">
      <h3 className="mb-2 text-sm font-semibold">Önemli anlar</h3>
      <ol aria-label="Önemli anlar" className="flex flex-col gap-1">
        {moments.map((m, i) => {
          if (m.kind === "halfTime") {
            return (
              <li
                key={i}
                className="my-1 flex items-center gap-2 text-xs font-semibold text-muted before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border"
              >
                Devre arası {m.score!.home} – {m.score!.away}
              </li>
            );
          }
          const line = m.seqs.map((q) => lines.get(q)).find((x) => x !== undefined);
          const team = m.side === "home" ? homeName : awayName;
          return (
            <li
              key={i}
              className={cn(
                "flex gap-2 border-l-2 py-1.5 pl-2 text-sm",
                m.side === "home" ? "border-home" : "border-away",
              )}
            >
              <span className="w-10 shrink-0 text-xs leading-5 tabular-nums text-muted">
                {formatMatchMinute(m)}
              </span>
              <span className="mt-0.5">
                <MomentIcon kind={m.kind} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-baseline gap-x-1.5">
                  <span className="font-medium">{m.title}</span>
                  {m.score && (
                    <span className="text-xs font-semibold tabular-nums">
                      {m.score.home} – {m.score.away}
                    </span>
                  )}
                  <span className={cn("text-xs", m.side === "home" ? "text-home" : "text-away")}>
                    {team}
                  </span>
                </span>
                {(m.detail || m.shot) && (
                  <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
                    {m.detail && <span>{m.detail}</span>}
                    {m.shot && (
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Gauge className="size-3.5" aria-hidden />
                        <span className="sr-only">Şut: </span>
                        {m.shot}
                      </span>
                    )}
                  </span>
                )}
                {line && (
                  <span className="mt-1 block text-xs text-muted italic">
                    <span className="font-medium not-italic">{author}:</span> {line}
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Spikerin bu maç için yazdığı maç raporu (GAME_DESIGN › Maç sonu raporu, maçın hikâyesi). */
function MatchStory({ story }: { story: NewsItem }) {
  return (
    <article
      aria-label="Maçın yorumu"
      className="flex flex-col gap-1.5 rounded-lg border border-border bg-surface p-3"
    >
      <h3 className="text-xs font-semibold text-muted">Maçın yorumu</h3>
      {story.fake && (
        <p
          role="note"
          className="-rotate-1 self-start rounded border-2 border-danger px-2 py-0.5 font-display text-sm font-bold tracking-wide text-danger uppercase"
        >
          Yalan haber{story.fake.authorName ? `, ${story.fake.authorName} yaptırdı` : " (anonim)"}
        </p>
      )}
      <p
        className={cn(
          "text-sm leading-snug font-semibold",
          story.fake && "line-through opacity-70",
        )}
      >
        {story.title}
      </p>
      <p className="text-sm whitespace-pre-line text-muted">{story.body}</p>
      <p className="inline-flex items-center gap-1 text-xs text-muted">
        {story.source === "ai" && <Sparkles className="size-3.5" aria-hidden />}
        {story.author}
        {story.source === "ai" && " · yapay zeka"}
      </p>
    </article>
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
      <div className="mt-0.5 flex justify-between text-[11px] text-muted tabular-nums">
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
  if (!ratings || !match.lineups) {
    return (
      <p className="rounded-lg border border-border bg-surface p-3 text-sm text-muted">
        Oyuncu puanları bu maç için henüz yok.
      </p>
    );
  }
  const motm = match.playerOfTheMatchId ?? null;

  return (
    <div className="flex flex-col gap-3">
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
