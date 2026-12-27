import { LastResult } from "@/features/home/LastResult";
import { usePreviousPositions } from "@/features/league/weekly-movement";
import { Mail, ChevronRight, ShieldCheck, Shirt } from "lucide-react";
import { Link } from "react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MyCupCard } from "@/features/cup/CupMatchNotice";
import { GoalOfWeekPrompt } from "@/features/goal-of-week/GoalOfWeekPrompt";
import { AwardsPrompt } from "@/features/awards/AwardsPrompt";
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
  const place = rows.find((r) => r.clubId === myClub?.id);
  const loading = fixtures.isLoading || clubs.isLoading;
  const loadError = fixtures.error ?? clubs.error;

  return (
    <div className="flex flex-col gap-4">
      {me.data?.user ? (
        <h1 className={cn("text-sm font-normal text-muted", myClub && "sr-only")}>
          Hoş geldin, <b className="text-foreground">{me.data.user.displayName}</b>
        </h1>
      ) : (
        <PageTitle>KAGZ Süper Lig</PageTitle>
      )}

      {!myClub && <InterimBanner />}

      {myClub && (
        <section className="manager-head">
          <div>
            <small>YÖNETİM MERKEZİ</small>
            <h2>{myClub.name}</h2>
          </div>
          {place && (
            <Link to="/fixtures?view=table">
              <b>{place.position}.</b> sıra <b>{place.points}</b> puan
            </Link>
          )}
          <Link to="/inbox" className="manager-mail">
            <Mail size={17} />
            Mesajlar
          </Link>
        </section>
      )}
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
          {me.data?.user && <HomeTodos pending={pending} onOpenPress={pressSheet.show} />}
          {me.data?.user && <FeedHighlightCard clubs={byId} />}
          {myClub && <InterimBanner />}
          {me.data?.user && <PushPrompt />}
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
            <NewsCard item={n} />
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
