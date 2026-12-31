import { formatMatchMinute, type Club } from "@kagz/shared";
import { ArrowLeft } from "lucide-react";
import { useMemo } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { brawlClip } from "@/features/goal3d/brawl";
import { goalClip } from "@/features/goal3d/clip";
import { Brawl3DViewer, Goal3DViewer } from "@/features/goal3d/Goal3DViewer";
import { Highlights3D } from "@/features/goal3d/Highlights3D";
import { MatchAtmosphereContext, resolveAtmosphere } from "@/features/goal3d/match-weather";
import { MatchMascotsContext, mascotsOf } from "@/features/goal3d/mascot-context";
import type { Kit } from "@/features/goal3d/players";
import { wornKits } from "@/features/match/worn-kits";
import { fromDesign, kitCrestOf } from "@/features/goal3d/kit";
import { useClubs, useMatch, useMatchReplay } from "@/hooks/queries";
import { ErrorBox, LoadingList } from "./common";

/**
 * 3D tekrar sayfası: `/matches/:fixtureId/3d?t=<golün maç saati>`; `&kind=brawl` ile o andaki
 * kavga (GAME_DESIGN › Derbiler › Kavga); `?kind=highlights` ile maçın 3D özeti (goller, kavga ve
 * büyük fırsatlar sırayla).
 */
export function Goal3DPage() {
  const { fixtureId } = useParams();
  const [params] = useSearchParams();
  const t = Number(params.get("t"));
  const brawl = params.get("kind") === "brawl";
  const highlights = params.get("kind") === "highlights";
  const match = useMatch(fixtureId);
  const scheduledAt = match.data?.fixture.scheduledAt;
  const atmosphere = useMemo(
    () => resolveAtmosphere(fixtureId, scheduledAt),
    [fixtureId, scheduledAt],
  );
  const played = match.data?.fixture.status === "played";
  const replay = useMatchReplay(fixtureId, played);
  const clubs = useClubs();
  const byId = new Map((clubs.data ?? []).map((c) => [c.id, c]));
  const back = highlights
    ? `/matches/${fixtureId}?view=report`
    : `/matches/${fixtureId}${Number.isFinite(t) ? `?t=${Math.max(0, Math.floor(t) - 12)}` : ""}`;

  const data = match.data;
  const home = data ? byId.get(data.fixture.homeClubId) : undefined;
  const away = data ? byId.get(data.fixture.awayClubId) : undefined;
  const worn = useMemo(() => wornKits(data, home, away), [data, home, away]);
  const mascots = useMemo(() => mascotsOf(home, away), [home, away]);
  const wornHome = worn?.home;
  const wornAway = worn?.away;
  const homeKit = useMemo(
    () => ({
      ...(wornHome ? fromDesign(wornHome) : kitOf(home, "#3b82f6")),
      crest: kitCrestOf(home),
    }),
    [wornHome, home],
  );
  const awayKit = useMemo(
    () => ({
      ...(wornAway ? fromDesign(wornAway) : kitOf(away, "#f97316")),
      crest: kitCrestOf(away),
    }),
    [wornAway, away],
  );
  const clip =
    data && Number.isFinite(t) && !brawl && !highlights ? goalClip(data.events, t) : null;
  const fight = data && Number.isFinite(t) && brawl ? brawlClip(data.events, t) : null;
  const scorer =
    clip &&
    [
      ...(data?.lineups?.home ?? []),
      ...(data?.lineups?.away ?? []),
      ...(data?.lineups?.bench?.home ?? []),
      ...(data?.lineups?.bench?.away ?? []),
    ].find((p) => p.playerId === clip.goal.playerId);

  return (
    <MatchAtmosphereContext.Provider value={atmosphere}>
      <div className="flex flex-col gap-3">
        <Link to={back} className="inline-flex min-h-11 items-center gap-1 text-sm text-muted">
          <ArrowLeft className="size-4" /> {highlights ? "Maç raporu" : "Tam maç"}
        </Link>
        {match.isLoading || replay.isLoading ? (
          <LoadingList rows={3} />
        ) : match.error || replay.error ? (
          <ErrorBox error={match.error ?? replay.error} />
        ) : !data || !played || !replay.data ? (
          <p className="text-sm text-muted">Maç oynanınca 3D tekrar açılır.</p>
        ) : replay.data.fixtureId !== fixtureId || data.fixture.id !== fixtureId ? (
          <p role="alert">Kayıt bu maça ait değil. Sayfayı yeniden yükle.</p>
        ) : (
          <div key={fixtureId} className="landscape-stage">
            <Link
              to={back}
              aria-label={highlights ? "Maç raporuna dön" : "Tam maça dön"}
              className="landscape-stage-back size-11 items-center justify-center rounded-md border border-border bg-surface"
            >
              <ArrowLeft className="size-5" />
            </Link>
            <div className="flex min-h-0 flex-col gap-2">
              <h1 className="truncate font-display text-base font-bold md:text-lg">
                {highlights
                  ? "Maç özeti"
                  : brawl
                    ? `Kavga${fight ? `, ${formatMatchMinute(fight.brawl)}` : ""}`
                    : scorer
                      ? `${scorer.name}, ${formatMatchMinute(clip!.goal)}`
                      : "Gol"}
                <span className="font-normal text-muted">
                  {" "}
                  · {home?.shortName ?? "?"} – {away?.shortName ?? "?"}
                </span>
              </h1>
              <div className="min-h-0 flex-1">
                <MatchMascotsContext.Provider value={mascots}>
                  {highlights ? (
                    <Highlights3D
                      events={data.events}
                      frames={replay.data.frames}
                      frameInterval={replay.data.frameInterval}
                      lineups={data.lineups}
                      home={homeKit}
                      away={awayKit}
                      homeClubId={data.fixture.homeClubId}
                      awayClubId={data.fixture.awayClubId}
                    />
                  ) : brawl ? (
                    <Brawl3DViewer
                      events={data.events}
                      frames={replay.data.frames}
                      frameInterval={replay.data.frameInterval}
                      lineups={data.lineups}
                      brawlT={t}
                      home={homeKit}
                      away={awayKit}
                      homeClubId={data.fixture.homeClubId}
                      awayClubId={data.fixture.awayClubId}
                    />
                  ) : (
                    <Goal3DViewer
                      events={data.events}
                      frames={replay.data.frames}
                      frameInterval={replay.data.frameInterval}
                      lineups={data.lineups}
                      goalT={t}
                      home={homeKit}
                      away={awayKit}
                      homeClubId={data.fixture.homeClubId}
                      awayClubId={data.fixture.awayClubId}
                    />
                  )}
                </MatchMascotsContext.Provider>
              </div>
            </div>
          </div>
        )}
      </div>
    </MatchAtmosphereContext.Provider>
  );
}

/** Kulübün forması: ana renk, ikinci renk ve forma tipi (GAME_DESIGN › Kulüp kurma). */
function kitOf(club: Club | undefined, fallback: string): Kit {
  return club
    ? { primary: club.primaryColor, secondary: club.secondaryColor, pattern: club.kitPattern }
    : { primary: fallback, secondary: "#ffffff" };
}
