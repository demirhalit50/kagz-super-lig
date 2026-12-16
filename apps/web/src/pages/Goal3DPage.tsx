import { formatMatchMinute, type Club, type KitDesign } from "@kagz/shared";
import { ArrowLeft } from "lucide-react";
import { useMemo } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { brawlClip } from "@/features/goal3d/brawl";
import { goalClip } from "@/features/goal3d/clip";
import { Brawl3DViewer, Goal3DViewer } from "@/features/goal3d/Goal3DViewer";
import { Highlights3D } from "@/features/goal3d/Highlights3D";
import type { Kit } from "@/features/goal3d/players";
import { wornKits } from "@/features/match/worn-kits";
import { collarColorOf } from "@/components/Kit";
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
  const wornHome = worn?.home;
  const wornAway = worn?.away;
  const homeKit = useMemo(
    () => (wornHome ? fromDesign(wornHome) : kitOf(home, "#3b82f6")),
    [wornHome, home],
  );
  const awayKit = useMemo(
    () => (wornAway ? fromDesign(wornAway) : kitOf(away, "#f97316")),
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
    <div className="flex flex-col gap-3">
      <Link to={back} className="inline-flex min-h-11 items-center gap-1 text-sm text-muted">
        <ArrowLeft className="size-4" /> {highlights ? "Maç raporu" : "2D tekrar"}
      </Link>
      {match.isLoading || replay.isLoading ? (
        <LoadingList rows={3} />
      ) : match.error || replay.error ? (
        <ErrorBox error={match.error ?? replay.error} />
      ) : !data || !played || !replay.data ? (
        <p className="text-sm text-muted">Maç oynanınca 3D tekrar açılır.</p>
      ) : (
        <div className="landscape-stage">
          <Link
            to={back}
            aria-label={highlights ? "Maç raporuna dön" : "2D tekrara dön"}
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
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Kulübün forması: ana renk, ikinci renk ve forma tipi (GAME_DESIGN › Kulüp kurma). */
function kitOf(club: Club | undefined, fallback: string): Kit {
  return club
    ? { primary: club.primaryColor, secondary: club.secondaryColor, pattern: club.kitPattern }
    : { primary: fallback, secondary: "#ffffff" };
}

/** Giyilen forma (GAME_DESIGN › Forma tasarımı): desen, kol, yaka ve sırt numarası da görünür. */
function fromDesign(k: KitDesign): Kit {
  return {
    primary: k.base,
    secondary: k.patternColor,
    pattern: k.pattern,
    sleeve: k.sleeveColor,
    collar: k.collar,
    collarColor: collarColorOf(k),
    numberColor: k.numberColor,
  };
}
