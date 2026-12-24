import { LastResult } from "@/features/home/LastResult";
import { usePreviousPositions } from "@/features/league/weekly-movement";
import { formatMatchMinute, type Club, type Fixture, type LiveRoundMatch } from "@kagz/shared";
import { ChevronRight, Play, ShieldCheck, Shirt } from "lucide-react";
import { Link } from "react-router";
import { MatchdayBadge } from "@/components/ClubBadge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MyCupCard } from "@/features/cup/CupMatchNotice";
import { GoalOfWeekPrompt } from "@/features/goal-of-week/GoalOfWeekPrompt";
import { AwardsPrompt } from "@/features/awards/AwardsPrompt";
import { DerbyBadge, useDerbyLookup } from "@/features/derby/Derby";
import { nextFixtureOf, QuickLinks, useHomeStandings } from "@/features/home/HomeHub";
import { MatchdayHero, RoundStrip, StandingsAround } from "@/features/home/MatchdayCenter";
import { PushPrompt } from "@/features/account/PushPrompt";
import { HomeTodos, pendingRoutes, useHomePending } from "@/features/home/HomeTodos";
import { FavoriteClubCard } from "@/features/guest/FavoriteClubCard";
import { InterimBanner } from "@/features/league/InterimBanner";
import { FeedHighlightCard } from "@/features/feed/FeedHighlightCard";
import { NewsCard } from "@/features/news/NewsCard";
import {
  PressConferenceRow,
  PressConferenceSheet,
  usePressSheet,
} from "@/features/press/PressConferenceCard";
import { TrainingReportCard } from "@/features/training/TrainingReport";
import { useClubs, useFixtures, useMe, useNews, usePressConference } from "@/hooks/queries";
import { formatKickoff } from "@/lib/format";
import { cn } from "@/lib/utils";
import { liveScoreOf, useRoundLiveScores } from "@/features/league/live-scores";
import { ErrorBox, LoadingList, PageTitle } from "./common";

export function HomePage() {
  const me = useMe();
  const clubs = useClubs();
  const fixtures = useFixtures({}, true);
  const standings = useHomeStandings();
  const previous = usePreviousPositions(standings.data, fixtures.data);
  const byId = new Map((clubs.data ?? []).map((c) => [c.id, c]));
  const myClub = me.data?.user?.clubId ? byId.get(me.data.user.clubId) : undefined;
  const press = usePressConference(myClub?.id);
  const pressSheet = usePressSheet();
  const pending = useHomePending(myClub?.id, press.data);

  const all = fixtures.data ?? [];
  const nextRound =
    all.find((f) => f.status === "live")?.round ??
    all.find((f) => f.status === "scheduled" || f.status === "locked")?.round;
  const upcoming = all.filter((f) => f.round === nextRound);
  const liveScores = useRoundLiveScores(upcoming);
  const rows = standings.data?.rows ?? [];
  const loading = fixtures.isLoading || clubs.isLoading;
  const loadError = fixtures.error ?? clubs.error;

  return (
    <div className="flex flex-col gap-4">
      {me.data?.user ? (
        <h1 className="text-sm font-normal text-muted">
          Hoş geldin, <b className="text-foreground">{me.data.user.displayName}</b>
        </h1>
      ) : (
        <PageTitle>KAGZ Süper Lig</PageTitle>
      )}

      <InterimBanner />

      {me.data?.user && <PushPrompt />}

      <FavoriteClubCard />

      {me.data?.user?.role !== "guest" && me.data?.user && !me.data.user.clubId && (
        <Link to="/create-club">
          <Card className="flex items-center gap-3 border-home/50 p-4 transition-colors hover:bg-surface-2">
            <Shirt className="size-8 text-home" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Kulübünü kur</p>
              <p className="text-sm text-muted">
                Adını, renklerini ve formanı seç; kadron otomatik oluşur.
              </p>
            </div>
            <ChevronRight className="size-5 text-muted" aria-hidden />
          </Card>
        </Link>
      )}

      {/* Maç günü merkezi: solda tek büyük kart, sağda (telefonda altında) senden bekleyenler. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-start">
        <div className="flex flex-col gap-4 lg:col-start-1 lg:row-start-1">
          {myClub &&
            (loading ? (
              <LoadingList rows={3} />
            ) : loadError ? (
              <ErrorBox error={loadError} />
            ) : (
              <MatchdayHero
                club={myClub}
                fixture={nextFixtureOf(all, myClub.id)}
                clubs={byId}
                rows={rows}
              />
            ))}
        </div>
        <div className="flex flex-col gap-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          {me.data?.user && (
            <HomeTodos stacked pending={pending} press={press.data} onOpenPress={pressSheet.show} />
          )}
          {myClub && press.data && pending.pressLeft === 0 && (
            <PressConferenceRow pc={press.data} onOpen={pressSheet.show} />
          )}
          {myClub && <LastResult clubId={myClub.id} fixtures={all} clubs={byId} />}
          {standings.data && (
            <StandingsAround
              previous={previous}
              rows={rows}
              clubs={byId}
              ownClubId={myClub?.id ?? null}
            />
          )}
        </div>
        {!loading && !loadError && (
          <div className="min-w-0 lg:col-start-1 lg:row-start-2">
            <RoundStrip
              round={nextRound}
              fixtures={upcoming}
              clubs={byId}
              live={(f) => liveScoreOf(f, liveScores)}
              ownClubId={myClub?.id}
            />
          </div>
        )}
      </div>

      {myClub && press.data && pressSheet.open && (
        <PressConferenceSheet
          clubId={myClub.id}
          pc={press.data}
          clubs={clubs.data}
          onClose={pressSheet.close}
        />
      )}

      {myClub && <MyCupCard clubId={myClub.id} clubs={byId} />}

      {me.data?.user && <FeedHighlightCard clubs={byId} />}

      <h2 className="mt-2 font-display text-base font-semibold text-muted">Kulüp ve lig</h2>

      {myClub && <TrainingReportCard clubId={myClub.id} />}

      {me.data?.user && (
        <QuickLinks
          key={me.data.user.id}
          userId={me.data.user.id}
          hasClub={!!myClub}
          pending={pendingRoutes(pending)}
        />
      )}

      <AwardsPrompt infoOnly />
      <GoalOfWeekPrompt infoOnly />

      <LatestNews />

      <Link
        to="/log"
        className="flex min-h-11 items-center gap-2 self-start rounded-md px-1 text-sm text-muted hover:text-foreground"
      >
        <ShieldCheck className="size-4" aria-hidden /> İşlem kaydı: admin işlemleri herkese açık
      </Link>
    </div>
  );
}

/** Ana sayfada son 3 haber ve haber akışına bağlantı. */
function LatestNews() {
  const news = useNews();
  const items = news.data?.pages[0]?.items.slice(0, 3) ?? [];
  return (
    <Card>
      <CardHeader>
        <CardTitle>Son haberler</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {news.isLoading && <LoadingList rows={2} />}
        {news.error && <ErrorBox error={news.error} />}
        {news.isSuccess && items.length === 0 && (
          <p className="text-sm text-muted">Henüz haber yok.</p>
        )}
        {items.map((n) => (
          <Link key={n.id} to="/news" className="rounded-lg hover:opacity-90">
            <NewsCard item={n} compact />
          </Link>
        ))}
        <Link
          to="/news"
          className="flex min-h-11 items-center justify-between rounded-md px-1 text-sm text-home"
        >
          Tüm haberler <ChevronRight className="size-4" aria-hidden />
        </Link>
      </CardContent>
    </Card>
  );
}

/**
 * Fikstür satırı (fikstür sayfası ve ana sayfa). Ev sahibi, skor ya da saat, konuk aynı üç sütunda
 * hizalı; bitmiş maçta kazanan kalın, kaybeden soluk. `live` verilirse (aynı haftanın canlı
 * skorları, `useRoundLiveScores`) maç sürerken skor ve dakika satırda görünür, tıklamak gerekmez.
 * `ownClubId` verilirse kendi kulübün maçı vurgulanır.
 */
export function FixtureRow({
  fixture,
  clubs,
  live,
  ownClubId,
}: {
  fixture: Fixture;
  clubs: Map<string, Club>;
  live?: LiveRoundMatch;
  ownClubId?: string | null;
}) {
  const home = clubs.get(fixture.homeClubId);
  const away = clubs.get(fixture.awayClubId);
  const derby = useDerbyLookup()(fixture.homeClubId, fixture.awayClubId);
  const own = !!ownClubId && (fixture.homeClubId === ownClubId || fixture.awayClubId === ownClubId);
  const now =
    live && live.homeClubId === fixture.homeClubId && live.awayClubId === fixture.awayClubId
      ? live
      : undefined;

  if (fixture.status === "live")
    return <LiveFixtureCard fixture={fixture} home={home} away={away} now={now} derby={!!derby} />;

  const running = now?.phase === "live";
  const score = now && now.phase !== "waiting" ? now.score : (fixture.score ?? null);
  const final = !running && !!score && (fixture.status === "played" || now?.phase === "finished");
  const tone = (side: "home" | "away") => {
    if (!final || !score) return "font-medium";
    const mine = score[side];
    const theirs = score[side === "home" ? "away" : "home"];
    return mine > theirs ? "font-semibold" : mine < theirs ? "text-muted" : "font-medium";
  };
  const minute = running && now?.clock ? formatMatchMinute(now.clock) : null;

  return (
    <Link
      to={`/matches/${fixture.id}`}
      className={cn(
        "relative grid grid-cols-[minmax(0,1fr)_4rem_minmax(0,1fr)] items-center gap-2 rounded-xl border border-border/60 bg-surface-2/40 px-2 py-3 text-sm hover:bg-surface-2 sm:grid-cols-[minmax(0,1fr)_5rem_minmax(0,1fr)] sm:px-3",
        own && "border-home/50 bg-home/10 hover:bg-home/15",
      )}
      aria-current={own ? "true" : undefined}
    >
      <span className="flex min-w-0 flex-col items-center gap-1.5 text-center">
        {home && <MatchdayBadge club={home} size="card" />}
        <span
          className={cn(
            "line-clamp-2 text-xs leading-tight break-words hyphens-auto sm:text-sm",
            tone("home"),
          )}
        >
          {home?.name ?? "?"}
        </span>
      </span>
      <span className="flex flex-col items-center gap-1 text-center">
        {fixture.status === "cancelled" ? (
          <span className="flex h-8 w-full items-center justify-center rounded-md border border-dashed border-border text-[11px] font-bold tracking-wider text-muted">
            İPTAL
          </span>
        ) : score ? (
          <>
            <span
              className={cn(
                "flex h-8 w-full items-center justify-center gap-1 rounded-md font-display text-base font-bold tabular-nums sm:text-lg",
                running ? "bg-success/15 text-success ring-1 ring-success/30" : "bg-surface-3",
              )}
            >
              {score.home}
              <span className={cn("text-xs font-medium", !running && "text-muted")}> – </span>
              {score.away}
            </span>
            {minute && (
              <span className="flex items-center gap-1 text-[11px] leading-none font-bold text-success tabular-nums">
                <span aria-hidden className="size-1.5 rounded-full bg-success" />
                <span className="sr-only">Canlı, </span>
                {minute}
              </span>
            )}
            {!running && now?.phase === "finished" && fixture.status !== "played" && (
              <span className="text-[11px] leading-none font-bold tracking-wider text-muted">
                MS
              </span>
            )}
            {fixture.forfeit && (
              <span className="text-[11px] leading-none font-bold tracking-wider text-muted">
                HÜKMEN
              </span>
            )}
          </>
        ) : (
          <span className="flex h-8 w-full items-center justify-center rounded-md border border-border text-xs font-semibold text-foreground/80 tabular-nums">
            {formatKickoff(fixture.scheduledAt).split(" ").slice(-1)}
          </span>
        )}
        {derby && <DerbyBadge />}
      </span>
      <span className="flex min-w-0 flex-col items-center gap-1.5 text-center">
        {away && <MatchdayBadge club={away} size="card" />}
        <span
          className={cn(
            "line-clamp-2 text-xs leading-tight break-words hyphens-auto sm:text-sm",
            tone("away"),
          )}
        >
          {away?.name ?? "?"}
        </span>
      </span>
    </Link>
  );
}

/** Yayını süren maç: skor ve dakika ortada, "izle" düğmesi yanında. */
function LiveFixtureCard({
  fixture,
  home,
  away,
  now,
  derby,
}: {
  fixture: Fixture;
  home: Club | undefined;
  away: Club | undefined;
  now: LiveRoundMatch | undefined;
  derby: boolean;
}) {
  const score = now && now.phase !== "waiting" ? now.score : null;
  const minute = now?.phase === "live" && now.clock ? formatMatchMinute(now.clock) : null;
  return (
    <Link
      to={`/matches/${fixture.id}`}
      className="my-1 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 @2xl:col-span-2 gap-y-3 rounded-xl border border-success/30 bg-linear-to-r from-success/10 to-home/15 p-3 hover:border-home @2xl:grid-cols-[6.5rem_minmax(0,1fr)_7.5rem]"
    >
      <span className="flex items-center gap-2 text-xs font-bold tracking-wider text-success tabular-nums">
        <span className="size-2 shrink-0 rounded-full bg-success ring-4 ring-success/15" />
        CANLI{minute && <span> · {minute}</span>}
        {derby && <DerbyBadge />}
      </span>
      <span className="col-span-2 row-start-1 grid grid-cols-[minmax(0,1fr)_3.75rem_minmax(0,1fr)] items-center gap-2 text-xs font-semibold sm:text-sm @2xl:col-span-1 @2xl:col-start-2 @2xl:grid-cols-[minmax(0,1fr)_4.5rem_minmax(0,1fr)]">
        <span className="flex min-w-0 flex-col items-center gap-1.5 text-center">
          {home && <MatchdayBadge club={home} size="card" />}
          <span className="line-clamp-2 min-w-0 break-words hyphens-auto">{home?.name ?? "?"}</span>
        </span>
        <span className="flex h-9 items-center justify-center gap-1 rounded-md bg-background/60 font-display text-lg font-bold tabular-nums">
          {score ? (
            <>
              {score.home}
              <span className="text-xs font-medium text-muted"> – </span>
              {score.away}
            </>
          ) : (
            <span className="text-muted">–</span>
          )}
        </span>
        <span className="flex min-w-0 flex-col items-center gap-1.5 text-center">
          {away && <MatchdayBadge club={away} size="card" />}
          <span className="line-clamp-2 min-w-0 break-words hyphens-auto">{away?.name ?? "?"}</span>
        </span>
      </span>
      <span className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-home px-3 text-sm font-bold text-background">
        <Play className="size-4 fill-current" aria-hidden />
        {typeof WebGL2RenderingContext !== "undefined" ? "3D izle" : "Maçı izle"}
      </span>
    </Link>
  );
}
