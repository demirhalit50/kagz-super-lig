import type { PlayerPublic } from "@kagz/shared";
import { ArrowLeft, ClipboardList, Flag, SlidersHorizontal } from "lucide-react";
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { CupMatchNotice } from "@/features/cup/CupMatchNotice";
import { DerbyNotice, useDerbyLookup } from "@/features/derby/Derby";
import { LiveBetButton } from "@/features/betting/LiveBetting";
import { useFullTime } from "@/features/match/full-time";
import { LiveMatchViewer } from "@/features/match/LiveMatchViewer";
import { LiveSubBoard, LiveSubButton } from "@/features/match/LiveSubBoard";
import { LiveTacticButton, LiveTacticProvider } from "@/features/match/LiveTactic";
import { MatchPreview } from "@/features/match/MatchPreview";
import { MatchReport } from "@/features/match/MatchReport";
import { AnalystMatchReportSection } from "@/features/analyst/AnalystReports";
import { MatchVerificationPanel } from "@/features/match/MatchVerification";
import { MatchFixingClaimCard } from "@/features/match/MatchFixingClaim";
import { MatchViewer } from "@/features/match/MatchViewer";
import { MascotFaceOff } from "@/features/club/ClubIdentity";
import { KitColorsContext, StandMascotContext, WornKitsContext } from "@/features/match/Pitch";
import { wornKits } from "@/features/match/worn-kits";
import { useKitColors } from "@/features/trolls/effects";
import { MatchVoiceButton, VoiceStageMic } from "@/features/voice/VoiceUi";
import {
  useClub,
  useClubs,
  useMatch,
  useMe,
  useMatchCommentary,
  useMatchReplay,
  useRivalries,
  useSponsors,
} from "@/hooks/queries";
import { isFeatureReady } from "@/lib/features";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList } from "./common";
import { MatchSponsors } from "@/features/finance/MatchSponsors";

export function MatchPage() {
  const { fixtureId } = useParams();
  const match = useMatch(fixtureId);
  // İzle | Rapor. Telefonda sahne tam ekran olduğu için rapor ayrı görünümde açılır.
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "report" ? "report" : "watch";
  // Haftanın golü gibi bağlantılar tekrarı belli bir saniyeden açar (`?t=`).
  const startAtParam = Number(params.get("t"));
  const startAt = Number.isFinite(startAtParam) && startAtParam > 0 ? startAtParam : 0;
  const played = match.data?.fixture.status === "played";
  // Canlı izlenen maç bitince rapor açılır, puanlar ve maçın oyuncusu en üstte durur (bir kez).
  const fullTime = useFullTime(fixtureId, match.data?.fixture.status);
  const shownFullTime = useRef<string | null>(null);
  useEffect(() => {
    if (!fullTime || !fixtureId || shownFullTime.current === fixtureId) return;
    shownFullTime.current = fixtureId;
    setParams({ view: "report" }, { replace: true });
  }, [fullTime, fixtureId, setParams]);
  const replay = useMatchReplay(fixtureId, played);
  const commentary = useMatchCommentary(fixtureId, played);
  const clubs = useClubs();
  const byId = new Map((clubs.data ?? []).map((c) => [c.id, c]));

  const home = match.data ? byId.get(match.data.fixture.homeClubId) : undefined;
  const away = match.data ? byId.get(match.data.fixture.awayClubId) : undefined;
  const sponsors = useSponsors();
  const rules = useRivalries().data?.rules;
  const kits = useKitColors(match.data?.fixture.homeClubId, match.data?.fixture.awayClubId);
  // Canlı taktik: yalnızca maçın menajerine (kendi kadrosunun adları için kulübü okunur).
  const myClubId = useMe().data?.user?.clubId ?? undefined;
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

  return (
    <KitColorsContext.Provider value={kits}>
      <WornKitsContext.Provider value={worn}>
        <StandMascotContext.Provider
          value={
            isFeatureReady("mascot") && home?.mascot ? { mascot: home.mascot, club: home } : null
          }
        >
          <div className="flex flex-col gap-3">
            <Link
              to="/fixtures"
              className="inline-flex min-h-11 items-center gap-1 text-sm text-muted"
            >
              <ArrowLeft className="size-4" /> Fikstür
            </Link>
            {match.data?.fixture.competition === "cup" && (
              <CupMatchNotice fixtureId={match.data.fixture.id} />
            )}
            {derby && rules && <DerbyNotice rivalry={derby} rules={rules} />}
            <MatchSponsors
              home={{ shortName: home?.shortName ?? "?", sponsor: sponsors.get(home?.id ?? "") }}
              away={{ shortName: away?.shortName ?? "?", sponsor: sponsors.get(away?.id ?? "") }}
            />
            {fixtureId && !played && <MatchVoiceButton fixtureId={fixtureId} />}
            {match.isLoading ? (
              <LoadingList rows={3} />
            ) : match.error ? (
              <ErrorBox error={match.error} />
            ) : match.data?.fixture.status === "live" ? (
              // Canlı: ortak saatle, telefonda yatay tam ekran. Rapor ve tekrar maç bitince açılır.
              <LiveTacticScope
                fixtureId={match.data.fixture.id}
                players={manager ? myClub.data?.players : undefined}
              >
                <div className="flex items-start gap-3">
                  {/* Geniş ekranda sahnenin solunda: sahadakiler ve yedekler (oyuncu değişikliği). */}
                  {manager && myClub.data && (
                    <aside
                      aria-label="Oyuncu değişikliği"
                      className="landscape-stage-wide max-h-[min(80dvh,760px)] w-72 shrink-0 flex-col overflow-y-auto lg:w-80"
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
                    <LiveMatchViewer
                      fixtureId={match.data.fixture.id}
                      lineups={match.data.lineups}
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
                            <LiveTacticButton
                              fixtureId={match.data.fixture.id}
                              players={myClub.data.players}
                              layout="bar"
                            />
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
                    <SlidersHorizontal className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
                    <span>
                      Maç başlayınca buradan taktik değiştirebilirsin: <strong>Taktik</strong>{" "}
                      düğmesi telefonda sahnenin yanında, geniş ekranda sahnenin altında çıkar.
                    </span>
                  </p>
                )}
                <MatchPreview fixture={match.data.fixture} home={home} away={away} kits={worn} />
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
                      <strong>Maç bitti.</strong> Oyuncu puanları ve maçın oyuncusu raporun başında.
                    </span>
                  </p>
                )}
                <div
                  role="tablist"
                  aria-label="Maç"
                  className="grid grid-cols-2 gap-1 rounded-lg bg-surface p-1"
                >
                  {(
                    [
                      ["watch", "İzle"],
                      ["report", "Rapor"],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={view === key}
                      onClick={() =>
                        setParams(key === "report" ? { view: "report" } : {}, { replace: true })
                      }
                      className={cn(
                        "min-h-11 rounded-md text-sm font-medium",
                        view === key
                          ? "bg-surface-2 text-foreground"
                          : "text-muted hover:text-foreground",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {view === "watch" ? (
                  <>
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
                      <MatchViewer
                        match={match.data}
                        replay={replay.data}
                        replayLoading={replay.isLoading}
                        commentary={commentary.data}
                        homeName={home?.name ?? "Ev sahibi"}
                        awayName={away?.name ?? "Deplasman"}
                        startAt={startAt}
                      />
                    </div>
                  </>
                ) : (
                  <MatchReport
                    match={match.data}
                    homeName={home?.name ?? "Ev sahibi"}
                    awayName={away?.name ?? "Deplasman"}
                    replay={replay.data}
                    replayLoading={replay.isLoading}
                    ratingsFirst={fullTime}
                  />
                )}
                {played &&
                  myClubId &&
                  (match.data.fixture.homeClubId === myClubId ||
                    match.data.fixture.awayClubId === myClubId) && (
                    <AnalystMatchReportSection
                      clubId={myClubId}
                      fixtureId={match.data.fixture.id}
                    />
                  )}
                {played && <MatchVerificationPanel fixture={match.data.fixture} />}
                {played && (
                  <MatchFixingClaimCard fixture={match.data.fixture} hasClub={!!myClubId} />
                )}
              </>
            ) : null}
          </div>
        </StandMascotContext.Provider>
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
