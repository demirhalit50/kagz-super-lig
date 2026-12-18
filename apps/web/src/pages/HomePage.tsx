import { LastResult } from "@/features/home/LastResult";
import { usePreviousPositions } from "@/features/league/weekly-movement";
import type { Club, Fixture } from "@kagz/shared";
import { ChevronRight, Play, ShieldCheck, Shirt } from "lucide-react";
import { Link } from "react-router";
import { ClubBadge, MatchdayBadge } from "@/components/ClubBadge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MyCupCard } from "@/features/cup/CupMatchNotice";
import { GoalOfWeekPrompt } from "@/features/goal-of-week/GoalOfWeekPrompt";
import { AwardsPrompt } from "@/features/awards/AwardsPrompt";
import { DerbyBadge, useDerbyLookup } from "@/features/derby/Derby";
import {
  ClubHubCard,
  MiniStandings,
  NextMatchCard,
  nextFixtureOf,
  QuickLinks,
  useHomeStandings,
} from "@/features/home/HomeHub";
import { HomeTodos, pendingRoutes, useHomePending } from "@/features/home/HomeTodos";
import { FavoriteClubCard } from "@/features/guest/FavoriteClubCard";
import { InterimBanner } from "@/features/league/InterimBanner";
import { NewsCard } from "@/features/news/NewsCard";
import {
  PressConferenceRow,
  PressConferenceSheet,
  usePressSheet,
} from "@/features/press/PressConferenceCard";
import { TrainingReportCard } from "@/features/training/TrainingReport";
import { useClubs, useFixtures, useMe, useNews, usePressConference } from "@/hooks/queries";
import { formatKickoff } from "@/lib/format";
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
  const results = all
    .filter((f) => f.status === "played")
    .slice(-6)
    .reverse();
  const nextRound =
    all.find((f) => f.status === "live")?.round ??
    all.find((f) => f.status === "scheduled" || f.status === "locked")?.round;
  const upcoming = all.filter((f) => f.round === nextRound);
  const rows = standings.data?.rows ?? [];
  const myRow = myClub ? rows.find((r) => r.clubId === myClub.id) : undefined;
  const loading = fixtures.isLoading || clubs.isLoading;
  const loadError = fixtures.error ?? clubs.error;

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>
        {me.data?.user ? `Hoş geldin, ${me.data.user.displayName}` : "KAGZ Süper Lig"}
      </PageTitle>

      <InterimBanner />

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

      {myClub && (
        <div className="home-match-pair grid grid-cols-1 gap-4 md:grid-cols-2">
          <ClubHubCard club={myClub} row={myRow} />
          {loading ? (
            <LoadingList rows={2} />
          ) : loadError ? null : (
            <NextMatchCard club={myClub} fixture={nextFixtureOf(all, myClub.id)} clubs={byId} />
          )}
        </div>
      )}

      {myClub && <LastResult clubId={myClub.id} fixtures={all} clubs={byId} />}

      {/* Menajerden bekleyenler tek yerde; basın toplantısının soruları açılır pencerede. */}
      {me.data?.user && (
        <HomeTodos pending={pending} press={press.data} onOpenPress={pressSheet.show} />
      )}

      {myClub && press.data && pending.pressLeft === 0 && (
        <PressConferenceRow pc={press.data} onOpen={pressSheet.show} />
      )}
      {myClub && press.data && pressSheet.open && (
        <PressConferenceSheet
          clubId={myClub.id}
          pc={press.data}
          clubs={clubs.data}
          onClose={pressSheet.close}
        />
      )}

      {myClub && <TrainingReportCard clubId={myClub.id} />}

      {me.data?.user && (
        <QuickLinks
          key={me.data.user.id}
          userId={me.data.user.id}
          hasClub={!!myClub}
          pending={pendingRoutes(pending)}
        />
      )}

      {standings.data && (
        <MiniStandings
          previous={previous}
          rows={rows}
          clubs={byId}
          ownClubId={myClub?.id ?? null}
        />
      )}

      {loadError ? (
        <ErrorBox error={loadError} />
      ) : loading ? (
        <LoadingList rows={3} />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>{nextRound ? `${nextRound}. hafta` : "Sıradaki maçlar"}</CardTitle>
            </CardHeader>
            <CardContent className="@container flex flex-col gap-1 px-2 sm:px-4">
              {upcoming.length === 0 && <p className="text-sm text-muted">Planlanmış maç yok.</p>}
              {upcoming.map((f) => (
                <FixtureRow key={f.id} fixture={f} clubs={byId} />
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Son sonuçlar</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-1">
              {results.length === 0 && <p className="text-sm text-muted">Henüz maç oynanmadı.</p>}
              {results.map((f) => (
                <FixtureRow key={f.id} fixture={f} clubs={byId} />
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {myClub && <MyCupCard clubId={myClub.id} clubs={byId} />}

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

export function FixtureRow({ fixture, clubs }: { fixture: Fixture; clubs: Map<string, Club> }) {
  const home = clubs.get(fixture.homeClubId);
  const away = clubs.get(fixture.awayClubId);
  const derby = useDerbyLookup()(fixture.homeClubId, fixture.awayClubId);
  if (fixture.status === "live")
    return (
      <Link
        to={`/matches/${fixture.id}`}
        className="my-1 grid grid-cols-2 items-center gap-3 rounded-xl border border-success/30 bg-linear-to-r from-success/10 to-home/15 p-3 hover:border-home @2xl:grid-cols-[6.5rem_1fr_6.5rem]"
      >
        <span className="flex items-center gap-2 text-xs font-bold tracking-wider text-success">
          <span className="size-2 rounded-full bg-success ring-4 ring-success/15" />
          CANLI {derby && <DerbyBadge />}
        </span>
        <span className="col-span-2 row-start-1 flex min-w-0 items-center justify-center gap-2 text-center text-xs font-semibold sm:text-sm @2xl:col-span-1 @2xl:col-start-2">
          {[home, away].map((club, i) => (
            <span
              key={i}
              className={
                i
                  ? "flex min-w-0 flex-1 items-center gap-2 text-left"
                  : "flex min-w-0 flex-1 flex-row-reverse items-center gap-2 text-right after:order-first after:ml-1 after:text-muted after:content-['–']"
              }
            >
              {club && <MatchdayBadge club={club} size="md" />}
              <span className="line-clamp-2 min-w-0 wrap-anywhere">{club?.name ?? "?"}</span>
            </span>
          ))}
        </span>
        <span className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-home px-2 text-sm font-bold text-background">
          <Play className="size-4 fill-current" aria-hidden />
          {typeof WebGL2RenderingContext !== "undefined" ? "3D izle" : "Maçı izle"}
        </span>
      </Link>
    );
  return (
    <Link
      to={`/matches/${fixture.id}`}
      className="flex min-h-11 items-center gap-1.5 rounded-md px-1.5 py-1 text-sm hover:bg-surface-2 sm:gap-2 sm:px-2"
    >
      <span className="flex min-w-0 flex-1 items-center justify-end gap-1.5 text-right sm:gap-2">
        <span className="line-clamp-2 text-xs leading-tight break-words hyphens-auto sm:text-sm">
          {home?.name ?? "?"}
        </span>
        {home && <ClubBadge club={home} size="sm" />}
      </span>
      <span className="flex w-14 shrink-0 flex-col items-center gap-0.5 text-center font-display font-bold tabular-nums sm:w-16">
        {fixture.status === "cancelled" ? (
          <span className="text-[10px] font-bold text-muted">İPTAL</span>
        ) : fixture.score ? (
          <>
            {`${fixture.score.home} – ${fixture.score.away}`}
            {fixture.forfeit && <span className="text-[10px] font-bold text-muted">HÜKMEN</span>}
          </>
        ) : (
          <span className="text-xs font-normal text-muted">
            {formatKickoff(fixture.scheduledAt).split(" ").slice(-1)}
          </span>
        )}
        {derby && <DerbyBadge />}
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
        {away && <ClubBadge club={away} size="sm" />}
        <span className="line-clamp-2 text-xs leading-tight break-words hyphens-auto sm:text-sm">
          {away?.name ?? "?"}
        </span>
      </span>
    </Link>
  );
}
