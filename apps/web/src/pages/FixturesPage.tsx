import { MatchBroadcastPreview } from "@/features/home/MatchBroadcastPreview";
import { usePreviousPositions } from "@/features/league/weekly-movement";
import { KAGZ_FULL_NAME } from "@/components/brand/Logo";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ChevronRight } from "lucide-react";
import { Card } from "@/components/ui/card";
import { CupView } from "@/features/cup/CupView";
import { DivisionTabs, PlayoffCard, useDivisionChoice, zoneFor } from "@/features/league/Divisions";
import { StandingsTable } from "@/features/league/StandingsTable";
import { liveScoreOf, useRoundLiveScores } from "@/features/league/live-scores";
import { useClubs, useFixtures, useMe, useStandings } from "@/hooks/queries";
import { formatKickoff } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList, PageTitle } from "./common";
import { LeadersCard } from "@/features/league/LeadersCard";
import { PlayerValues } from "@/features/league/PlayerValues";
import { RecentTransfers } from "@/features/league/RecentTransfers";
import { SquadValues } from "@/features/league/SquadValues";
import { isFeatureReady } from "@/lib/features";
import { FixtureRow } from "./HomePage";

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
export function FixturesPage() {
  const [params, setParams] = useSearchParams();
  const VIEWS = ALL_VIEWS.filter((v) => v.key !== "values" || isFeatureReady("squadValues"));
  const raw = params.get("view");
  const view: View = VIEWS.find((v) => v.key !== "fixtures" && v.key === raw)?.key ?? "fixtures";

  return (
    <div>
      <p className="text-xs font-semibold tracking-wide text-muted uppercase">{KAGZ_FULL_NAME}</p>
      <PageTitle>{VIEWS.find((v) => v.key === view)!.label}</PageTitle>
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

  // Seçili hafta şeridin ortasına gelsin (uzun sezonda 20. hafta ekran dışında kalmasın).
  const selectedWeek = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    selectedWeek.current?.scrollIntoView?.({ block: "nearest", inline: "center" });
  }, [round]);

  const inRound = list.filter((f) => f.round === round);
  // Haftada canlı maç varsa tüm maçların anlık skoru (maça tıklamadan görünür).
  const liveScores = useRoundLiveScores(inRound);
  const weekState = (r: number) => {
    const fs = list.filter((f) => f.round === r);
    if (fs.some((f) => f.status === "live")) return "live" as const;
    if (fs.every((f) => f.status === "played" || f.status === "cancelled"))
      return "played" as const;
    return "upcoming" as const;
  };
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
      <div
        className="-mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4 pt-0.5 pb-1.5"
        role="tablist"
        aria-label="Hafta"
      >
        {rounds.map((r) => {
          const state = weekState(r);
          return (
            <button
              key={r}
              ref={r === round ? selectedWeek : undefined}
              role="tab"
              aria-selected={r === round}
              onClick={() => setRound(r)}
              className={cn(
                "relative flex min-h-11 min-w-11 shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg border px-2 font-display text-sm font-bold tabular-nums",
                r === round
                  ? "border-home bg-home/15 text-home"
                  : state === "played"
                    ? "border-border text-foreground/75"
                    : "border-border text-muted",
              )}
            >
              {r}
              <span
                aria-hidden
                className={cn(
                  "size-1.5 rounded-full",
                  state === "live"
                    ? "bg-success ring-2 ring-success/20"
                    : r === round
                      ? "bg-home"
                      : state === "played"
                        ? "bg-surface-3"
                        : "bg-transparent",
                )}
              />
              <span className="sr-only">
                {state === "live" ? ", canlı maç var" : state === "played" ? ", oynandı" : ""}
              </span>
            </button>
          );
        })}
      </div>
      <Card className="@container overflow-hidden">
        {inRound[0] && (
          <div className="flex items-baseline justify-between gap-3 border-b border-border px-3 py-2.5 sm:px-4">
            <h2 className="font-display text-base font-bold">{round}. hafta</h2>
            <p className="min-w-0 truncate text-xs text-muted">
              {formatKickoff(inRound[0].scheduledAt).split(" ").slice(0, -1).join(" ")}
              {progress && ` · ${progress}`}
            </p>
          </div>
        )}
        <div className="grid grid-cols-1 gap-2 p-2 @2xl:grid-cols-2 sm:p-3">
          {inRound.map((f) => (
            <FixtureRow
              key={f.id}
              fixture={f}
              clubs={byId}
              live={liveScoreOf(f, liveScores)}
              ownClubId={me.data?.user?.clubId ?? null}
            />
          ))}
        </div>
      </Card>
      <div className="mt-3">
        <MatchBroadcastPreview />
      </div>
    </>
  );
}
