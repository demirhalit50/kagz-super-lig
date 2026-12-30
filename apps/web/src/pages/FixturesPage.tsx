import { MatchBroadcastPreview } from "@/features/home/MatchBroadcastPreview";
import { usePreviousPositions } from "@/features/league/weekly-movement";
import { KAGZ_FULL_NAME } from "@/components/brand/Logo";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { CupView } from "@/features/cup/CupView";
import { DivisionTabs, PlayoffCard, useDivisionChoice, zoneFor } from "@/features/league/Divisions";
import { StandingsTable } from "@/features/league/StandingsTable";
import { liveScoreOf, useRoundLiveScores, useRoundLiveTable } from "@/features/league/live-scores";
import { useClubs, useFixtures, useMe, useStandings } from "@/hooks/queries";
import { formatKickoff } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList } from "./common";
import { LeadersCard } from "@/features/league/LeadersCard";
import { PlayerValues } from "@/features/league/PlayerValues";
import { RecentTransfers } from "@/features/league/RecentTransfers";
import { SquadValues } from "@/features/league/SquadValues";
import { isFeatureReady } from "@/lib/features";
import { LiveTable, MatchTile, OwnMatchPoster } from "@/features/fixtures/MatchTiles";

const ALL_VIEWS = [
  { key: "fixtures", label: "Fikstür" },
  { key: "table", label: "Puan tablosu" },
  { key: "cup", label: "Kupa" },
  { key: "values", label: "Değerler" },
] as const;
type View = (typeof ALL_VIEWS)[number]["key"];

/** "Değerler" sekmesinin alt listeleri; seçili olan adres çubuğunda (`&list=players|transfers`). */
const VALUE_LISTS = [
  { key: "squads", label: "Kadrolar", feature: "squadValues" },
  { key: "players", label: "Oyuncular", feature: "playerValues" },
  { key: "transfers", label: "Transferler", feature: "recentTransfers" },
] as const;
type ValueList = (typeof VALUE_LISTS)[number]["key"];

/**
 * Fikstür, puan tablosu, kupa ve değerler (kadro değerleri, oyuncu değer sıralaması, son
 * transferler). Seçili görünüm adres çubuğunda (`?view=table|cup|values`) tutulur.
 */
const TrialMatch = lazy(() => import("@/features/goal3d/TrialMatch"));

export function FixturesPage() {
  const [params, setParams] = useSearchParams();
  const VIEWS = ALL_VIEWS.filter((v) => v.key !== "values" || isFeatureReady("squadValues"));
  const raw = params.get("view");
  if (raw === "trial") {
    return (
      <div className="space-y-3">
        <Link className="inline-flex min-h-10 items-center gap-1 text-sm" to="/fixtures">
          <ChevronLeft className="size-4" aria-hidden /> Fikstüre dön
        </Link>
        <Suspense fallback={<p>3D maç yükleniyor…</p>}>
          <TrialMatch />
        </Suspense>
      </div>
    );
  }
  const view: View = VIEWS.find((v) => v.key !== "fixtures" && v.key === raw)?.key ?? "fixtures";

  return (
    <div>
      <h1 className="sr-only">
        {KAGZ_FULL_NAME}: {VIEWS.find((v) => v.key === view)!.label}
      </h1>
      <div
        role="tablist"
        aria-label="Lig"
        className={cn(
          "mb-4 grid gap-1 rounded-lg bg-surface p-1",
          VIEWS.length === 4 ? "grid-cols-4" : "grid-cols-3",
        )}
      >
        {VIEWS.map((v) => (
          <button
            key={v.key}
            type="button"
            role="tab"
            aria-selected={view === v.key}
            onClick={() =>
              setParams(v.key === "fixtures" ? {} : { view: v.key }, { replace: true })
            }
            className={cn(
              "min-h-11 rounded-md px-1 text-sm leading-tight font-medium",
              view === v.key ? "bg-surface-2 text-foreground" : "text-muted hover:text-foreground",
            )}
          >
            {v.label}
          </button>
        ))}
      </div>
      {view === "fixtures" && (
        <Link
          to="?view=trial"
          className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-teal-400/30 bg-teal-400/5 p-4"
        >
          <span>
            <strong className="block">Taslak maç</strong>
            <span className="text-sm text-muted">
              3D izle · 30 saniyelik FPS testi · Ligi etkilemez
            </span>
          </span>
          <ChevronRight className="size-5" aria-hidden />
        </Link>
      )}
      {view === "table" ? (
        <StandingsView />
      ) : view === "cup" ? (
        <CupView />
      ) : view === "values" ? (
        <ValuesView />
      ) : (
        <FixturesView />
      )}
      <Link
        to="/friendlies"
        className="mt-4 flex min-h-11 items-center justify-end gap-1 text-sm text-home"
      >
        Dostluk maçları
        <ChevronRight className="size-4" aria-hidden />
      </Link>
    </div>
  );
}

function StandingsView() {
  const { two, division, setDivision, structure } = useDivisionChoice();
  const standings = useStandings(division);
  const previous = usePreviousPositions(standings.data, useFixtures().data);
  const clubs = useClubs();
  const me = useMe();
  const byId = useMemo(() => new Map((clubs.data ?? []).map((c) => [c.id, c])), [clubs.data]);

  if (standings.isLoading || clubs.isLoading) return <LoadingList rows={8} kind="table" />;
  if (standings.error) return <ErrorBox error={standings.error} />;
  if (!standings.data) return null;
  return (
    <>
      {two && division && <DivisionTabs division={division} onChange={setDivision} />}
      {two && structure && <PlayoffCard structure={structure} clubs={byId} />}
      <StandingsTable
        rows={standings.data.rows}
        previous={previous}
        clubs={byId}
        ownClubId={me.data?.user?.clubId ?? null}
        zoneOf={zoneFor(structure, division)}
      />
      <LeadersCard
        division={two ? (division ?? undefined) : undefined}
        clubs={byId}
        ownClubId={me.data?.user?.clubId ?? null}
      />
    </>
  );
}

function ValuesView() {
  const [params, setParams] = useSearchParams();
  const clubs = useClubs();
  const me = useMe();
  const byId = useMemo(() => new Map((clubs.data ?? []).map((c) => [c.id, c])), [clubs.data]);
  const lists = VALUE_LISTS.filter((l) => isFeatureReady(l.feature));
  const raw = params.get("list");
  const list: ValueList = lists.find((l) => l.key === raw)?.key ?? "squads";
  const ownClubId = me.data?.user?.clubId ?? null;

  return (
    <>
      {lists.length > 1 && (
        <div
          role="tablist"
          aria-label="Değerler"
          className={cn(
            "mb-3 grid gap-1 rounded-lg bg-surface p-1",
            lists.length === 3 ? "grid-cols-3" : "grid-cols-2",
          )}
        >
          {lists.map((l) => (
            <button
              key={l.key}
              type="button"
              role="tab"
              aria-selected={list === l.key}
              onClick={() =>
                setParams(
                  l.key === "squads" ? { view: "values" } : { view: "values", list: l.key },
                  { replace: true },
                )
              }
              className={cn(
                "min-h-11 rounded-md px-1 text-sm leading-tight font-medium",
                list === l.key
                  ? "bg-surface-2 text-foreground"
                  : "text-muted hover:text-foreground",
              )}
            >
              {l.label}
            </button>
          ))}
        </div>
      )}
      {clubs.isLoading ? (
        <LoadingList rows={8} kind="table" />
      ) : list === "players" ? (
        <PlayerValues clubs={byId} ownClubId={ownClubId} />
      ) : list === "transfers" ? (
        <RecentTransfers clubs={byId} ownClubId={ownClubId} />
      ) : (
        <SquadValues clubs={byId} ownClubId={ownClubId} />
      )}
    </>
  );
}

function FixturesView() {
  const { two, division, setDivision } = useDivisionChoice();
  const fixtures = useFixtures({}, true);
  const clubs = useClubs();
  const me = useMe();
  const byId = useMemo(() => new Map((clubs.data ?? []).map((c) => [c.id, c])), [clubs.data]);
  // İki lig varken yalnızca seçili ligin maçları.
  const list = useMemo(
    () => (fixtures.data ?? []).filter((f) => !two || f.division === division),
    [fixtures.data, two, division],
  );
  const rounds = useMemo(
    () => [...new Set(list.map((f) => f.round))].sort((a, b) => a - b),
    [list],
  );
  const [round, setRound] = useState<number | null>(null);

  // Varsayılan: oynanmamış ilk hafta.
  useEffect(() => {
    if (round === null && list.length) {
      setRound(
        list.find((f) => f.status === "live")?.round ??
          list.find((f) => f.status === "scheduled" || f.status === "locked")?.round ??
          rounds.at(-1) ??
          1,
      );
    }
  }, [list, round, rounds]);

  const inRound = list.filter((f) => f.round === round);
  // Haftada canlı maç varsa tüm maçların anlık skoru (maça tıklamadan görünür).
  const liveScores = useRoundLiveScores(inRound);
  const liveRows = useRoundLiveTable(inRound);
  const at = rounds.indexOf(round ?? -1);
  const ownClubId = me.data?.user?.clubId ?? null;
  const own = inRound.find((f) => f.homeClubId === ownClubId || f.awayClubId === ownClubId);
  const finished = inRound.filter(
    (f) => f.status === "played" || liveScoreOf(f, liveScores)?.phase === "finished",
  ).length;
  const playable = inRound.filter((f) => f.status !== "cancelled" && f.status !== "postponed");
  const progress =
    finished === playable.length && playable.length
      ? "Tamamlandı"
      : finished > 0 || inRound.some((f) => f.status === "live")
        ? `${finished}/${playable.length} maç bitti`
        : null;

  if (fixtures.error) return <ErrorBox error={fixtures.error} />;
  if (fixtures.isLoading) return <LoadingList kind="fixture" />;
  return (
    <>
      {two && division && <DivisionTabs division={division} onChange={setDivision} />}
      <div className="manager-round mb-3 flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <small>MAÇ MERKEZİ · {playable.length} MAÇ</small>
          <h2 className="flex items-center gap-1 font-display text-2xl font-bold">
            {round}. hafta <ChevronDown className="size-5 text-muted" aria-hidden />
          </h2>
          <p className="truncate text-xs text-muted">
            {inRound[0] && formatKickoff(inRound[0].scheduledAt).split(" ").slice(0, -1).join(" ")}
            {progress && ` · ${progress}`}
          </p>
          {/* Başlığa dokununca bütün haftalar telefonun kendi listesinde açılır. */}
          <select
            aria-label="Hafta seç"
            value={round ?? ""}
            onChange={(e) => setRound(Number(e.target.value))}
            className="absolute inset-0 size-full cursor-pointer opacity-0 focus-visible:opacity-100"
          >
            {rounds.map((r) => (
              <option key={r} value={r}>
                {r}. hafta
              </option>
            ))}
          </select>
        </div>
        {(
          [
            ["Önceki hafta", ChevronLeft, rounds[at - 1]],
            ["Sonraki hafta", ChevronRight, rounds[at + 1]],
          ] as const
        ).map(([label, Icon, target]) => (
          <button
            key={label}
            type="button"
            aria-label={label}
            disabled={target === undefined}
            onClick={() => target !== undefined && setRound(target)}
            className="flex size-12 items-center justify-center rounded-xl bg-surface-2 hover:bg-surface-3 disabled:opacity-35"
          >
            <Icon className="size-5" aria-hidden />
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:items-start">
        <div className="flex flex-col gap-4">
          {own && <OwnMatchPoster fixture={own} clubs={byId} live={liveScoreOf(own, liveScores)} />}
          <div className="grid grid-cols-2 gap-2.5" role="group" aria-label="Haftanın maçları">
            {inRound
              .filter((f) => f !== own)
              .map((f) => (
                <MatchTile key={f.id} fixture={f} clubs={byId} live={liveScoreOf(f, liveScores)} />
              ))}
          </div>
        </div>
        {liveRows && <LiveTable rows={liveRows} clubs={byId} ownClubId={ownClubId} />}
      </div>
      <div className="mt-3">
        <MatchBroadcastPreview />
      </div>
    </>
  );
}
