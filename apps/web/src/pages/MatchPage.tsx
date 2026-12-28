import type { PlayerPublic } from "@kagz/shared";
import { ArrowLeft, ArrowLeftRight, ClipboardList, Flag, SlidersHorizontal } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { CupMatchNotice } from "@/features/cup/CupMatchNotice";
import { DerbyNotice, useDerbyLookup } from "@/features/derby/Derby";
import { LiveBetButton } from "@/features/betting/LiveBetting";
import { skipFinale, useFinalePlaying } from "@/features/match/finale";
import { useFullTime } from "@/features/match/full-time";
import { LiveMatchViewer } from "@/features/match/LiveMatchViewer";
import { LiveSubBoard, LiveSubButton } from "@/features/match/LiveSubBoard";
import { LiveTacticButton, LiveTacticProvider } from "@/features/match/LiveTactic";
import { openingData } from "@/features/match/MatchOpening";
import { MatchPreview } from "@/features/match/MatchPreview";
import { MatchReport } from "@/features/match/MatchReport";
import { AnalystMatchReportSection } from "@/features/analyst/AnalystReports";
import { PlanReviewSection } from "@/features/analyst/PlanReview";
import { MatchVerificationPanel } from "@/features/match/MatchVerification";
import { MatchFixingClaimCard } from "@/features/match/MatchFixingClaim";
import { MatchViewer } from "@/features/match/MatchViewer";
import { MascotFaceOff } from "@/features/club/ClubIdentity";
import {
  KitColorsContext,
  KitCrestsContext,
  StandMascotContext,
  WornKitsContext,
} from "@/features/match/Pitch";
import { kitCrestOf } from "@/features/goal3d/kit";
import { wornKits } from "@/features/match/worn-kits";
import { useKitColors } from "@/features/trolls/effects";
import { MatchVoiceButton, VoiceStageMic } from "@/features/voice/VoiceUi";
import {
  useClub,
  useClubs,
  useMatch,
  useMatchDecor,
  useMe,
  useMatchCommentary,
  useMatchReplay,
  useMatchStory,
  useRivalries,
  useSponsors,
} from "@/hooks/queries";
import { isFeatureReady } from "@/lib/features";
import { ErrorBox, LoadingList } from "./common";
import { MatchSponsors } from "@/features/finance/MatchSponsors";
import { AdminMatchDecor } from "@/features/stadium-decor/AdminMatchDecor";
import { MatchDecorContext } from "@/features/stadium-decor/context";
import { MatchAtmosphereContext, resolveAtmosphere } from "@/features/goal3d/match-weather";
import { MatchMascotsContext, mascotsOf } from "@/features/goal3d/mascot-context";

export function MatchPage() {
  const { fixtureId } = useParams();
  const [benchOpen, setBenchOpen] = useState(false);
  const match = useMatch(fixtureId, true);
  // 3D havası: akşam maçı gece, maçların %20'si yağmurlu (goal3d/match-weather.ts).
  const scheduledAt = match.data?.fixture.scheduledAt;
  const atmosphere = useMemo(
    () => resolveAtmosphere(fixtureId, scheduledAt),
    [fixtureId, scheduledAt],
  );
  // Oynanmış maç raporla açılır (kullanıcı isteği, 2026-12-17); "Tüm maçı izle" tam maçı
  // (`?view=watch`) açar. Haftanın golü gibi bağlantılar tekrarı belli bir saniyeden açar (`?t=`).
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "watch" || params.has("t") ? "watch" : "report";
  const startAtParam = Number(params.get("t"));
  const startAt = Number.isFinite(startAtParam) && startAtParam > 0 ? startAtParam : 0;
  const played = match.data?.fixture.status === "played";
  // Canlı izlenen maç bitince rapor açılır, puanlar ve maçın oyuncusu en üstte durur (bir kez).
  const fullTime = useFullTime(fixtureId, match.data?.fixture.status);
  // 3D izleyende maç sonu sahnesi (kutlama, tokalaşma) bitene kadar canlı ekran açık kalır.
  const finale = useFinalePlaying();
  const wasLive = useRef<string | null>(null);
  if (match.data?.fixture.status === "live") wasLive.current = fixtureId ?? null;
  const closing = played && finale && !!fixtureId && wasLive.current === fixtureId;
  const shownFullTime = useRef<string | null>(null);
  useEffect(() => {
    if (!fullTime || closing || !fixtureId || shownFullTime.current === fixtureId) return;
    shownFullTime.current = fixtureId;
    setParams({ view: "report" }, { replace: true });
  }, [fullTime, closing, fixtureId, setParams]);
  const replay = useMatchReplay(fixtureId, played);
  const commentary = useMatchCommentary(fixtureId, played);
  const story = useMatchStory(fixtureId, played);
  const clubs = useClubs();
  const byId = new Map((clubs.data ?? []).map((c) => [c.id, c]));

  const home = match.data ? byId.get(match.data.fixture.homeClubId) : undefined;
  const away = match.data ? byId.get(match.data.fixture.awayClubId) : undefined;
  const sponsors = useSponsors();
  const rules = useRivalries().data?.rules;
  const kits = useKitColors(match.data?.fixture.homeClubId, match.data?.fixture.awayClubId);
  // Canlı taktik: yalnızca maçın menajerine (kendi kadrosunun adları için kulübü okunur).
  const meUser = useMe().data?.user;
  const myClubId = meUser?.clubId ?? undefined;
  const isAdmin = meUser?.role === "admin";
  const decor = useMatchDecor(fixtureId);
  const myFixture =
    !!myClubId &&
    (match.data?.fixture.homeClubId === myClubId || match.data?.fixture.awayClubId === myClubId);
  const manager = myFixture && match.data?.fixture.status === "live";
  const myClub = useClub(manager && isFeatureReady("liveTactics") ? myClubId : undefined);
  const derby = useDerbyLookup()(
    match.data?.fixture.homeClubId ?? "",
    match.data?.fixture.awayClubId ?? "",
  );

  const worn = useMemo(() => wornKits(match.data, home, away), [match.data, home, away]);
  const crests = useMemo(() => ({ home: kitCrestOf(home), away: kitCrestOf(away) }), [home, away]);
  const mascots = useMemo(() => mascotsOf(home, away), [home, away]);

  const opening = match.data
    ? openingData(match.data.fixture, home, away, worn, match.data.lineups)
    : null;
  // Analist raporu, maç doğrulama ve şike bildirimi: raporda "Analiz" sekmesinde, izlerken altta.
  const analysisSections =
    played && match.data ? (
      <>
        {myClubId &&
          (match.data.fixture.homeClubId === myClubId ||
            match.data.fixture.awayClubId === myClubId) && (
            <AnalystMatchReportSection clubId={myClubId} fixtureId={match.data.fixture.id} />
          )}
        <MatchVerificationPanel fixture={match.data.fixture} />
        <MatchFixingClaimCard fixture={match.data.fixture} myClubId={myClubId ?? null} />
      </>
    ) : null;

  return (
    <KitColorsContext.Provider value={kits}>
      <WornKitsContext.Provider value={worn}>
        <KitCrestsContext.Provider value={crests}>
          <MatchDecorContext.Provider value={decor.data ?? null}>
            <StandMascotContext.Provider
              value={
                isFeatureReady("mascot") && home?.mascot
                  ? { mascot: home.mascot, club: home }
                  : null
              }
            >
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <Link
                    to="/fixtures"
                    className="inline-flex min-h-11 items-center gap-1 text-sm text-muted"
                  >
                    <ArrowLeft className="size-4" /> Fikstür
                  </Link>
                  {manager && myClub.data && (
                    <button
                      type="button"
                      className="landscape-stage-wide min-h-11 items-center gap-2 rounded-lg border border-border bg-surface px-3 text-sm font-semibold hover:border-home aria-expanded:border-home"
                      aria-expanded={benchOpen}
                      aria-controls="live-bench"
                      onClick={() => setBenchOpen((open) => !open)}
                    >
                      <ArrowLeftRight aria-hidden className="size-4 text-home" />
                      {benchOpen ? "Kulübeyi kapat" : "Yedek kulübesi"}
                    </button>
                  )}
                </div>
                {match.data?.fixture.competition === "cup" && (
                  <CupMatchNotice fixtureId={match.data.fixture.id} />
                )}
                {derby && rules && <DerbyNotice rivalry={derby} rules={rules} />}
                <MatchSponsors
                  home={{
                    shortName: home?.shortName ?? "?",
                    sponsor: sponsors.get(home?.id ?? ""),
                  }}
                  away={{
                    shortName: away?.shortName ?? "?",
                    sponsor: sponsors.get(away?.id ?? ""),
                  }}
                />
                {fixtureId && !played && <MatchVoiceButton fixtureId={fixtureId} />}
                {match.isLoading ? (
                  <LoadingList rows={3} />
                ) : match.error ? (
                  <ErrorBox error={match.error} />
                ) : match.data && (match.data.fixture.status === "live" || closing) ? (
                  // Canlı: ortak saatle, telefonda yatay tam ekran. Rapor ve tekrar maç bitince açılır.
                  <LiveTacticScope
                    fixtureId={match.data.fixture.id}
                    players={manager ? myClub.data?.players : undefined}
                  >
                    <div className="flex items-start gap-3">
                      {/* Geniş ekranda sahnenin solunda: sahadakiler ve yedekler (oyuncu değişikliği). */}
                      {manager && myClub.data && (
                        <aside
                          id="live-bench"
                          hidden={!benchOpen}
                          aria-label="Oyuncu değişikliği"
                          className={
                            benchOpen
                              ? "landscape-stage-wide max-h-[min(80dvh,760px)] w-72 shrink-0 flex-col overflow-y-auto lg:w-80"
                              : "hidden"
                          }
                        >
                          <LiveSubBoard arrangement="column" />
                        </aside>
                      )}
                      <div className="landscape-stage min-w-0 flex-1">
                        {/* Telefonda sahne tam ekran: ses şeridi görünmez, düğmeler bu sütunda durur. */}
                        <div className="landscape-stage-back flex-col items-center gap-2">
                          <Link
                            to="/fixtures"
                            aria-label="Fikstüre dön"
                            className="flex size-11 items-center justify-center rounded-md border border-border bg-surface"
                          >
                            <ArrowLeft className="size-5" />
                          </Link>
                          <VoiceStageMic fixtureId={match.data.fixture.id} />
                          {isFeatureReady("liveBetting") && (
                            <LiveBetButton fixtureId={match.data.fixture.id} />
                          )}
                          {manager && myClub.data && (
                            <>
                              <LiveSubButton />
                              <LiveTacticButton
                                fixtureId={match.data.fixture.id}
                                players={myClub.data.players}
                              />
                            </>
                          )}
                        </div>
                        {closing && (
                          <button
                            type="button"
                            onClick={skipFinale}
                            className="absolute top-2 right-2 z-20 min-h-11 rounded-lg border border-border bg-surface px-3 text-sm font-semibold"
                          >
                            Maç raporuna geç
                          </button>
                        )}
                        <LiveMatchViewer
                          key={match.data.fixture.id}
                          opening={opening}
                          fixtureId={match.data.fixture.id}
                          lineups={match.data.lineups}
                          shotPowers={match.data.shotPowers}
                          homeName={home?.name ?? "Ev sahibi"}
                          awayName={away?.name ?? "Deplasman"}
                          homeClubId={match.data.fixture.homeClubId}
                          awayClubId={match.data.fixture.awayClubId}
                          actions={
                            <>
                              <VoiceStageMic fixtureId={match.data.fixture.id} />
                              {isFeatureReady("liveBetting") && (
                                <LiveBetButton fixtureId={match.data.fixture.id} layout="bar" />
                              )}
                              {manager && myClub.data && (
                                <>
                                  <LiveSubButton layout="bar" />
                                  <LiveTacticButton
                                    fixtureId={match.data.fixture.id}
                                    players={myClub.data.players}
                                    layout="bar"
                                  />
                                </>
                              )}
                            </>
                          }
                        />
                      </div>
                    </div>
                  </LiveTacticScope>
                ) : match.data && !played ? (
                  <>
                    {myFixture && isFeatureReady("liveTactics") && (
                      <p
                        role="note"
                        className="flex items-start gap-2 rounded-lg border border-border bg-surface p-3 text-sm"
                      >
                        <SlidersHorizontal
                          className="mt-0.5 size-4 shrink-0 text-muted"
                          aria-hidden
                        />
                        <span>
                          Maç başlayınca buradan taktik değiştirebilirsin: <strong>Taktik</strong>{" "}
                          düğmesi telefonda sahnenin yanında, geniş ekranda sahnenin altında çıkar.
                        </span>
                      </p>
                    )}
                    <MatchPreview
                      key={match.data.fixture.id}
                      fixture={match.data.fixture}
                      home={home}
                      away={away}
                      kits={worn}
                    />
                    <MascotFaceOff home={home} away={away} />
                    <p className="break-all text-xs text-muted">
                      Seed hash (commit): <code>{match.data.fixture.seedHash}</code>
                    </p>
                  </>
                ) : match.data ? (
                  <>
                    {fullTime && (
                      <p
                        role="status"
                        className="flex items-center gap-2 rounded-lg border border-home/40 bg-home/10 p-3 text-sm"
                      >
                        <Flag className="size-4 shrink-0 text-home" aria-hidden />
                        <span>
                          <strong>Maç bitti.</strong> Oyuncu puanları ve maçın oyuncusu raporun
                          başında.
                        </span>
                      </p>
                    )}
                    {view === "watch" ? (
                      <>
                        <Link
                          to="?view=report"
                          replace
                          className="inline-flex min-h-11 items-center gap-1.5 self-start rounded-md border border-border bg-surface px-3 text-sm font-medium"
                        >
                          <ClipboardList className="size-4" aria-hidden /> Maç raporuna dön
                        </Link>
                        {/* Telefonda yatay, tam ekran sahne (GAME_DESIGN > Maç izleme kuralları). */}
                        <div className="landscape-stage">
                          <Link
                            to="?view=report"
                            replace
                            aria-label="Maç raporu"
                            className="landscape-stage-back size-11 items-center justify-center rounded-md border border-border bg-surface"
                          >
                            <ClipboardList className="size-5" />
                          </Link>
                          <MatchAtmosphereContext.Provider value={atmosphere}>
                            <MatchMascotsContext.Provider value={mascots}>
                              <MatchViewer
                                key={match.data.fixture.id}
                                opening={params.has("t") ? null : opening}
                                match={match.data}
                                replay={replay.data}
                                replayLoading={replay.isLoading}
                                commentary={commentary.data}
                                homeName={home?.name ?? "Ev sahibi"}
                                awayName={away?.name ?? "Deplasman"}
                                startAt={startAt}
                              />
                            </MatchMascotsContext.Provider>
                          </MatchAtmosphereContext.Provider>
                        </div>
                      </>
                    ) : (
                      <MatchAtmosphereContext.Provider value={atmosphere}>
                        <MatchMascotsContext.Provider value={mascots}>
                          <MatchReport
                            homeClub={home}
                            awayClub={away}
                            match={match.data}
                            homeName={home?.name ?? "Ev sahibi"}
                            awayName={away?.name ?? "Deplasman"}
                            replay={replay.data}
                            replayLoading={replay.isLoading}
                            ratingsFirst={fullTime}
                            commentary={commentary.data}
                            story={story.data}
                            fullMatchHref="?view=watch"
                            analysis={analysisSections}
                            plan={
                              myClubId && myFixture ? (
                                <PlanReviewSection
                                  clubId={myClubId}
                                  fixtureId={match.data.fixture.id}
                                />
                              ) : null
                            }
                          />
                        </MatchMascotsContext.Provider>
                      </MatchAtmosphereContext.Provider>
                    )}
                    {view === "watch" && analysisSections}
                    {isAdmin && (
                      <AdminMatchDecor
                        fixtureId={match.data.fixture.id}
                        names={{ home: home?.name ?? "Ev sahibi", away: away?.name ?? "Deplasman" }}
                      />
                    )}
                  </>
                ) : null}
              </div>
            </StandMascotContext.Provider>
          </MatchDecorContext.Provider>
        </KitCrestsContext.Provider>
      </WornKitsContext.Provider>
    </KitColorsContext.Provider>
  );
}

/** Maçın menajeriyse canlı taktik taslağını sol panel ve "Taktik" penceresi için paylaştırır. */
function LiveTacticScope({
  fixtureId,
  players,
  children,
}: {
  fixtureId: string;
  players: PlayerPublic[] | undefined;
  children: ReactNode;
}) {
  if (!players) return <>{children}</>;
  return (
    <LiveTacticProvider fixtureId={fixtureId} players={players}>
      {children}
    </LiveTacticProvider>
  );
}
