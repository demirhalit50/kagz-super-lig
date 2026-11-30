import { ArrowLeft } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { MatchViewer } from "@/features/match/MatchViewer";
import { useClubs, useMatch, useMatchReplay } from "@/hooks/queries";
import { formatKickoff } from "@/lib/format";
import { ErrorBox, LoadingList, Placeholder } from "./common";

export function MatchPage() {
  const { fixtureId } = useParams();
  const match = useMatch(fixtureId);
  const played = match.data?.fixture.status === "played";
  const replay = useMatchReplay(fixtureId, played);
  const clubs = useClubs();
  const byId = new Map((clubs.data ?? []).map((c) => [c.id, c]));

  const home = match.data ? byId.get(match.data.fixture.homeClubId) : undefined;
  const away = match.data ? byId.get(match.data.fixture.awayClubId) : undefined;

  return (
    <div className="flex flex-col gap-3">
      <Link to="/fixtures" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted">
        <ArrowLeft className="size-4" /> Fikstür
      </Link>
      {match.isLoading ? (
        <LoadingList rows={3} />
      ) : match.error ? (
        <ErrorBox error={match.error} />
      ) : match.data && !played ? (
        <Placeholder phase={`${home?.name ?? "?"} – ${away?.name ?? "?"}`}>
          <p>Maç henüz oynanmadı: {formatKickoff(match.data.fixture.scheduledAt)}</p>
          <p className="mt-2 break-all text-xs">
            Seed hash (commit): <code>{match.data.fixture.seedHash}</code>
          </p>
        </Placeholder>
      ) : match.data ? (
        <>
          {/* Telefonda yatay, tam ekran sahne (GAME_DESIGN > Maç izleme kuralları). */}
          <div className="landscape-stage">
            <Link
              to="/fixtures"
              aria-label="Fikstüre dön"
              className="landscape-stage-back size-11 items-center justify-center rounded-md border border-border bg-surface"
            >
              <ArrowLeft className="size-5" />
            </Link>
            <MatchViewer
              match={match.data}
              replay={replay.data}
              replayLoading={replay.isLoading}
              homeName={home?.name ?? "Ev sahibi"}
              awayName={away?.name ?? "Deplasman"}
            />
          </div>
          {match.data.seed && (
            <p className="break-all text-xs text-muted">
              Seed (reveal): <code>{match.data.seed}</code>
            </p>
          )}
        </>
      ) : null}
    </div>
  );
}
