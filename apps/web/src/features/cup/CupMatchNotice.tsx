import { CUP_ROUND_LABELS, type Club, type CupTie } from "@kagz/shared";
import { ChevronRight, Flame, Trophy } from "lucide-react";
import { Link } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useClubs, useCup } from "@/hooks/queries";
import { decidedText, TieCard, underdogText } from "./CupView";

/** Maç ekranında kupa maçının turu, sonucun nasıl geldiği ve kupa ateşi. */
export function CupMatchNotice({ fixtureId }: { fixtureId: string }) {
  const cup = useCup();
  const clubs = useClubs();
  const tie = cup.data?.rounds.flatMap((r) => r.ties).find((t) => t.fixtureId === fixtureId);
  if (!tie) return null;
  const extra = decidedText(tie);
  const underdog = clubs.data?.find((c) => c.id === tie.underdogClubId);
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-border bg-surface px-3 py-2 text-sm">
      <Trophy className="size-4 text-warning" aria-hidden />
      <span className="font-semibold">Kupa · {CUP_ROUND_LABELS[tie.round]}</span>
      {tie.score && (
        <span className="tabular-nums text-muted">
          Sonuç {tie.score.home}–{tie.score.away}
          {extra && ` (${extra})`}
        </span>
      )}
      {underdog && (
        <span className="inline-flex items-center gap-1 text-xs text-warning">
          <Flame className="size-3" aria-hidden /> {underdogText(tie, underdog.name)}
        </span>
      )}
    </p>
  );
}

/** Ana sayfada kulübün kupadaki durumu: sıradaki maçı, elendiyse ya da şampiyonsa o. */
export function MyCupCard({ clubId, clubs }: { clubId: string; clubs: Map<string, Club> }) {
  const cup = useCup();
  if (!cup.data) return null;
  const mine = (t: CupTie) => t.homeClubId === clubId || t.awayClubId === clubId;
  const ties = cup.data.rounds.flatMap((r) => r.ties).filter(mine);
  const next = ties.find((t) => t.status !== "played");
  const last = ties.at(-1);
  const drawnRounds = cup.data.rounds.filter((r) => r.drawn);
  const inLatestRound = drawnRounds.at(-1)?.ties.some(mine) ?? false;
  const champion = cup.data.championClubId === clubId;
  const out = !champion && !next && !inLatestRound;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Trophy className="size-5 text-muted" aria-hidden /> Kupa
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm">
        {champion && <p className="font-semibold text-success">Kupanın şampiyonusun!</p>}
        {next && (
          <>
            <p className="text-muted">{CUP_ROUND_LABELS[next.round]}</p>
            <TieCard tie={next} clubs={clubs} mine />
          </>
        )}
        {!next && !champion && !out && (
          <p className="text-muted">Bir sonraki turun kurasını bekliyorsun.</p>
        )}
        {out && last && (
          <p className="text-muted">Kupadan elendin ({CUP_ROUND_LABELS[last.round]}).</p>
        )}
        <Link
          to="/fixtures?view=cup"
          className="flex min-h-11 items-center justify-between rounded-md px-1 text-home"
        >
          Kupa tablosu <ChevronRight className="size-4" aria-hidden />
        </Link>
      </CardContent>
    </Card>
  );
}
